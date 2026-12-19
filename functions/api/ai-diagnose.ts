/**
 * 서밋체커 — Cloudflare Workers AI 실제 호출  POST/GET /api/ai-diagnose
 *
 * - Cloudflare Pages Functions의 `AI` 바인딩(env.AI)으로 Workers AI 무료 모델을 호출한다.
 * - 로그인·개인 API 키 입력 없이 무료 한도 안에서 동작한다.
 * - mode:
 *     diagnose — 문서 의미 총평 + 항목별 AI 피드백·맞춤 보완 문장(문서 닥터)
 *     fix      — 문제 항목 하나에 대한 맞춤 보완 문단(픽스 & 큐 · 참가자)
 *     notice   — 운영진이 승인한 건의 보완 안내 문안 초안(픽스 & 큐 · 운영진)
 * - 실패·무료 한도 초과·타임아웃 시 429/503 + { ok:false, source:'fallback' }을 돌려주고,
 *   화면은 기존 규칙 엔진 판정으로 매끄럽게 계속 동작한다. (자동 발송·자동 수정 없음)
 */

import {
  AI_MODELS,
  buildAiPrompt,
  describeAiError,
  extractModelText,
  normalizeAiOutput,
  validateAiRequest,
  type AiMode,
  type AiRequest,
  type AiResponseBody,
  type AiModelCandidate,
} from '../../shared/aiLogic';

interface AiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

interface PagesEnv {
  AI?: AiBinding;
  AI_MODEL?: string;
}

interface PagesContext {
  request: Request;
  env?: PagesEnv;
}

/** 전체 호출 예산과 후보 모델 1회당 제한 시간(첫 호출 실측 9초대를 넉넉히 수용) */
const OVERALL_DEADLINE_MS = 34000;
const ATTEMPT_TIMEOUT_MS = 16000;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('AI_TIMEOUT')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function errorMessageOf(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  if (err && typeof err === 'object' && 'message' in err) return String((err as { message?: unknown }).message ?? '');
  return String(err ?? '');
}

/** 계정에서 실제로 응답한 모델을 기억해 다음 호출에서 먼저 시도한다. */
let cachedModelId: string | null = null;

export function resetCachedModelForTest(): void {
  cachedModelId = null;
}

function candidateOrder(env: PagesEnv | undefined): AiModelCandidate[] {
  const override = env?.AI_MODEL?.trim();
  const base = override ? [{ id: override, label: `${override} · Workers AI` }, ...AI_MODELS] : [...AI_MODELS];
  if (!cachedModelId) return base;
  const hit = base.find((m) => m.id === cachedModelId);
  if (!hit) return base;
  return [hit, ...base.filter((m) => m.id !== cachedModelId)];
}

function normalizeForMode(req: AiRequest, text: string) {
  if (req.mode === 'diagnose') {
    const keys = req.items.filter((i) => i.verdict === 'danger' || i.verdict === 'warn').map((i) => i.key);
    const res = normalizeAiOutput('diagnose', text, keys);
    return res && res.data ? res.data : null;
  }
  if (req.mode === 'fix') {
    const res = normalizeAiOutput('fix', text);
    return res && res.data ? res.data : null;
  }
  const res = normalizeAiOutput('notice', text);
  return res && res.data ? res.data : null;
}

/** Workers AI 호출 · 후보 모델 폴백 · 응답 정규화까지 수행한다. */
export async function diagnoseWithWorkersAi(
  req: AiRequest,
  env: PagesEnv | undefined,
): Promise<{ status: number; body: AiResponseBody }> {
  const ai = env?.AI;
  if (!ai || typeof ai.run !== 'function') {
    return {
      status: 503,
      body: {
        ok: false,
        source: 'fallback',
        mode: req.mode,
        code: 'AI_NOT_BOUND',
        error: 'Workers AI 바인딩(AI)이 연결되지 않아 규칙 엔진 결과로 계속 진행합니다.',
      },
    };
  }

  const prompt = buildAiPrompt(req);
  const startedAt = Date.now();
  const attempts: { model: string; error: string }[] = [];
  let quotaHit = false;
  let timeoutHit = false;

  for (const candidate of candidateOrder(env)) {
    const elapsed = Date.now() - startedAt;
    if (elapsed >= OVERALL_DEADLINE_MS) {
      attempts.push({ model: candidate.id, error: '전체 호출 시간 초과' });
      timeoutHit = true;
      break;
    }
    const budget = Math.max(1500, Math.min(ATTEMPT_TIMEOUT_MS, OVERALL_DEADLINE_MS - elapsed));
    const baseInput = {
      messages: prompt.messages,
      max_tokens: prompt.max_tokens,
      temperature: prompt.temperature,
    };
    try {
      let raw: unknown;
      try {
        raw = await withTimeout(ai.run(candidate.id, { ...baseInput, ...(candidate.extra ?? {}) }), budget);
      } catch (firstErr) {
        const msg = errorMessageOf(firstErr);
        // 모델이 chat_template_kwargs 등 부가 옵션을 모르면 옵션 없이 한 번 더 시도한다.
        if (candidate.extra && msg !== 'AI_TIMEOUT' && /(option|argument|unknown|unexpected|invalid|schema|chat_template)/i.test(msg)) {
          raw = await withTimeout(ai.run(candidate.id, baseInput), budget);
        } else {
          throw firstErr;
        }
      }
      const text = extractModelText(raw);
      if (!text || !text.trim()) {
        attempts.push({ model: candidate.id, error: '빈 응답' });
        continue;
      }
      const data = normalizeForMode(req, text);
      if (!data) {
        attempts.push({ model: candidate.id, error: '응답 해석 실패' });
        continue;
      }
      cachedModelId = candidate.id;
      return {
        status: 200,
        body: {
          ok: true,
          source: 'workers-ai',
          mode: req.mode as AiMode,
          model: candidate.id,
          modelLabel: candidate.label,
          latencyMs: Date.now() - startedAt,
          data,
        },
      };
    } catch (err) {
      const msg = errorMessageOf(err);
      const info = describeAiError(msg);
      if (info.code === 'AI_TIMEOUT') {
        timeoutHit = true;
        attempts.push({ model: candidate.id, error: '응답 시간 초과' });
      } else {
        attempts.push({ model: candidate.id, error: msg.slice(0, 180) || info.code });
      }
      if (info.code === 'AI_QUOTA') {
        quotaHit = true;
        break; // 무료 한도 초과는 계정 전체에 걸리므로 다른 모델을 더 두드리지 않는다.
      }
      // 사용할 수 없는 모델이면 다음 후보로 넘어간다.
    }
  }

  const code = quotaHit ? 'AI_QUOTA' : timeoutHit ? 'AI_TIMEOUT' : 'AI_ERROR';
  const error =
    code === 'AI_QUOTA'
      ? 'Workers AI 무료 한도를 초과했거나 일시적으로 제한되었습니다. 규칙 엔진 결과로 계속 진행합니다.'
      : code === 'AI_TIMEOUT'
        ? 'Workers AI 응답이 시간 안에 오지 않았습니다. 규칙 엔진 결과로 계속 진행합니다.'
        : 'Workers AI 호출에 실패했습니다. 규칙 엔진 결과로 계속 진행합니다.';
  return {
    status: code === 'AI_QUOTA' ? 429 : 503,
    body: {
      ok: false,
      source: 'fallback',
      mode: req.mode,
      code,
      error,
      latencyMs: Date.now() - startedAt,
      attempts,
    },
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  return json({
    ok: true,
    service: 'submitcheck-workers-ai',
    binding: !!(context.env?.AI && typeof context.env.AI.run === 'function'),
    modes: ['diagnose', 'fix', 'notice'],
    models: AI_MODELS.map((m) => m.id),
    note: 'Cloudflare Workers AI 무료 모델을 실제 호출합니다. 실패·한도 초과 시 규칙 엔진으로 폴백합니다.',
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await context.request.json();
  } catch {
    return json({ ok: false, source: 'fallback', code: 'AI_ERROR', error: '요청 본문이 올바르지 않습니다.' }, 400);
  }
  const validated = validateAiRequest(rawBody);
  if (!validated.ok) {
    return json({ ok: false, source: 'fallback', code: 'AI_ERROR', error: validated.error }, 400);
  }
  try {
    const result = await diagnoseWithWorkersAi(validated.value, context.env);
    return json(result.body, result.status);
  } catch {
    return json(
      {
        ok: false,
        source: 'fallback',
        mode: validated.value.mode,
        code: 'AI_ERROR',
        error: 'Workers AI 호출에 실패했습니다. 규칙 엔진 결과로 계속 진행합니다.',
      },
      503,
    );
  }
}
