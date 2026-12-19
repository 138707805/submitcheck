/**
 * 서밋체커 — Cloudflare Workers AI 호출 공통 로직 (서버 Pages Function · 브라우저 · 테스트 공용)
 *
 * - 요청 검증(크기 제한)·프롬프트 생성·응답 파싱·오류 분류를 한곳에 둔다.
 * - Workers AI에는 문서 전체가 아니라 진단에 필요한 발췌 텍스트(최대 6,000자)와 규칙 엔진 요약만 보낸다.
 * - AI 응답은 참고 의견이며, 최종 판단·수정·제출·발송은 사람이 한다(HITL).
 */

export type AiMode = 'diagnose' | 'fix' | 'notice';

export interface AiCounts {
  pass: number;
  warn: number;
  danger: number;
  total: number;
}

export interface AiItemInput {
  key: string;
  title: string;
  verdict: 'pass' | 'warn' | 'danger' | 'info';
  page?: number | null;
  summary: string;
  missingPoints: string[];
  quote?: string | null;
  kind?: string;
}

export interface AiDiagnoseRequest {
  mode: 'diagnose';
  stageLabel: string;
  fileName: string;
  pageCount: number;
  counts: AiCounts;
  items: AiItemInput[];
  excerpt: string;
}

export interface AiFixRequest {
  mode: 'fix';
  stageLabel: string;
  fileName: string;
  pageCount: number;
  target: AiItemInput;
  excerpt: string;
}

export interface AiNoticeRequest {
  mode: 'notice';
  submission: {
    id: string;
    stage: string;
    status: string;
    issueType: string;
    summary: string;
    evidence: { page?: number; quote?: string; url?: string }[];
  };
}

export type AiRequest = AiDiagnoseRequest | AiFixRequest | AiNoticeRequest;

export interface AiDiagnoseItemFeedback {
  key: string;
  comment: string;
  suggestion: string;
}

export interface AiDiagnoseData {
  overall: string;
  strengths: string[];
  risks: string[];
  items: AiDiagnoseItemFeedback[];
}

export interface AiFixData {
  comment: string;
  suggestion: string;
}

export interface AiNoticeData {
  notice: string;
}

export const MAX_EXCERPT_CHARS = 6000;
export const MAX_ITEMS = 12;
export const MAX_ITEM_TEXT = 600;

export interface AiModelCandidate {
  id: string;
  label: string;
  extra?: Record<string, unknown>;
}

/**
 * 무료 한도 내에서 동작하는 Workers AI 텍스트 모델 후보.
 * 앞의 모델부터 시도하고, 계정에서 사용할 수 없거나 오류가 나면 다음 후보로 넘어간다.
 * (성공한 모델은 Functions 인스턴스 메모리에 기억해 다음 호출에서 먼저 사용한다.)
 */
export const AI_MODELS: AiModelCandidate[] = [
  {
    id: '@cf/google/gemma-4-26b-a4b-it',
    label: 'Gemma 4 26B A4B · Workers AI 무료',
    extra: { chat_template_kwargs: { enable_thinking: false } },
  },
  { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Llama 3.3 70B · Workers AI 무료' },
  { id: '@cf/openai/gpt-oss-20b', label: 'GPT-OSS 20B · Workers AI 무료' },
  { id: '@cf/qwen/qwen3.8-27b', label: 'Qwen 3.8 27B · Workers AI 무료' },
  { id: '@cf/mistralai/mistral-small-3.1-24b-instruct', label: 'Mistral Small 3.1 24B · Workers AI 무료' },
  { id: '@cf/meta/llama-3.1-8b-instruct', label: 'Llama 3.1 8B · Workers AI 무료' },
];

export function aiModelLabel(modelId: string | undefined | null): string {
  if (!modelId) return 'Workers AI 무료 모델';
  const hit = AI_MODELS.find((m) => m.id === modelId);
  return hit ? hit.label : modelId;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export function clipText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const cleaned = v.replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').trim();
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function toStrArray(v: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(v)) {
    if (typeof v === 'string' && v.trim()) return [clipText(v, maxLen)];
    return [];
  }
  return v
    .map((x) => (typeof x === 'string' ? clipText(x, maxLen) : isRecord(x) && typeof x.text === 'string' ? clipText(x.text, maxLen) : ''))
    .filter((x) => x.length > 0)
    .slice(0, maxItems);
}

function normalizeVerdict(v: unknown): AiItemInput['verdict'] {
  return v === 'pass' || v === 'warn' || v === 'danger' || v === 'info' ? v : 'warn';
}

function validateItem(raw: unknown): AiItemInput | null {
  if (!isRecord(raw)) return null;
  const key = clipText(raw.key, 60);
  const title = clipText(raw.title, 120);
  if (!key || !title) return null;
  const missingPoints = Array.isArray(raw.missingPoints)
    ? raw.missingPoints.map((m) => clipText(m, 120)).filter(Boolean).slice(0, 8)
    : [];
  const pageRaw = typeof raw.page === 'number' && Number.isFinite(raw.page) ? Math.round(raw.page) : null;
  return {
    key,
    title,
    verdict: normalizeVerdict(raw.verdict),
    page: pageRaw,
    summary: clipText(raw.summary, MAX_ITEM_TEXT),
    missingPoints,
    quote: raw.quote ? clipText(raw.quote, MAX_ITEM_TEXT) : null,
    kind: typeof raw.kind === 'string' ? clipText(raw.kind, 24) : undefined,
  };
}

export type ValidateResult = { ok: true; value: AiRequest } | { ok: false; error: string };

/** 요청 본문을 검증하고 크기를 제한한다. */
export function validateAiRequest(input: unknown): ValidateResult {
  if (!isRecord(input)) return { ok: false, error: '요청 본문이 올바르지 않습니다.' };
  const mode = input.mode;
  if (mode === 'diagnose') {
    const itemsRaw = Array.isArray(input.items) ? input.items : [];
    const items = itemsRaw.map(validateItem).filter((x): x is AiItemInput => !!x).slice(0, MAX_ITEMS);
    if (items.length === 0) return { ok: false, error: '진단 항목이 비어 있습니다.' };
    const countsRaw = isRecord(input.counts) ? input.counts : {};
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
    return {
      ok: true,
      value: {
        mode: 'diagnose',
        stageLabel: clipText(input.stageLabel, 80) || '1차 기획서',
        fileName: clipText(input.fileName, 160) || '문서.pdf',
        pageCount: num(input.pageCount),
        counts: {
          pass: num(countsRaw.pass),
          warn: num(countsRaw.warn),
          danger: num(countsRaw.danger),
          total: num(countsRaw.total),
        },
        items,
        excerpt: clipText(input.excerpt, MAX_EXCERPT_CHARS),
      },
    };
  }
  if (mode === 'fix') {
    const target = validateItem(input.target);
    if (!target) return { ok: false, error: '보완할 항목 정보가 올바르지 않습니다.' };
    return {
      ok: true,
      value: {
        mode: 'fix',
        stageLabel: clipText(input.stageLabel, 80) || '1차 기획서',
        fileName: clipText(input.fileName, 160) || '문서.pdf',
        pageCount: typeof input.pageCount === 'number' ? Math.max(0, Math.round(input.pageCount)) : 0,
        target,
        excerpt: clipText(input.excerpt, MAX_EXCERPT_CHARS),
      },
    };
  }
  if (mode === 'notice') {
    const sub = isRecord(input.submission) ? input.submission : null;
    if (!sub) return { ok: false, error: '제출물 정보가 올바르지 않습니다.' };
    const id = clipText(sub.id, 80);
    const summary = clipText(sub.summary, MAX_ITEM_TEXT);
    if (!id || !summary) return { ok: false, error: '제출물 요약이 비어 있습니다.' };
    const evidence = (Array.isArray(sub.evidence) ? sub.evidence : [])
      .filter(isRecord)
      .slice(0, 6)
      .map((ev) => ({
        page: typeof ev.page === 'number' && Number.isFinite(ev.page) ? Math.round(ev.page) : undefined,
        quote: ev.quote ? clipText(ev.quote, 400) : undefined,
        url: ev.url ? clipText(ev.url, 300) : undefined,
      }));
    return {
      ok: true,
      value: {
        mode: 'notice',
        submission: {
          id,
          stage: clipText(sub.stage, 80) || '1차 기획서',
          status: clipText(sub.status, 40) || '확인 필요',
          issueType: clipText(sub.issueType, 80),
          summary,
          evidence,
        },
      },
    };
  }
  return { ok: false, error: '지원하지 않는 AI 요청 mode입니다.' };
}

const SYSTEM_PROMPT = [
  "당신은 대회 제출물 사전 점검 서비스 '서밋체커'의 AI 검토 보조입니다.",
  '지켜야 할 규칙:',
  '- 반드시 한국어로 정중하고 간결하게 작성합니다.',
  '- 문서에 없는 사실을 지어내지 않습니다.',
  '- 점수·순위를 매기거나 심사위원·평가자에게 지시하는 문구를 쓰지 않습니다.',
  '- 당신의 의견은 참고용이며 최종 판단과 제출은 사람이 합니다.',
  '- 요청한 JSON 객체 하나만 출력하고, JSON 바깥에 설명이나 코드 펜스를 쓰지 않습니다.',
].join('\n');

function itemLine(it: AiItemInput): string {
  const parts = [`- key: ${it.key}`, `제목: ${it.title}`, `규칙 판정: ${it.verdict}`];
  if (it.page) parts.push(`쪽: ${it.page}`);
  if (it.summary) parts.push(`요약: ${clipText(it.summary, 260)}`);
  if (it.missingPoints.length > 0) parts.push(`빠진 요구: ${it.missingPoints.join(', ')}`);
  if (it.quote) parts.push(`원문 인용: "${clipText(it.quote, 220)}"`);
  return parts.join(' | ');
}

export interface BuiltAiPrompt {
  messages: { role: 'system' | 'user'; content: string }[];
  max_tokens: number;
  temperature: number;
}

/** 요청에서 Workers AI용 메시지를 만든다. */
export function buildAiPrompt(req: AiRequest): BuiltAiPrompt {
  const system = SYSTEM_PROMPT;
  if (req.mode === 'diagnose') {
    const issues = req.items.filter((i) => i.verdict === 'danger' || i.verdict === 'warn');
    const passes = req.items.filter((i) => i.verdict === 'pass');
    const problemBlock = issues.length > 0 ? issues.slice(0, 8).map(itemLine).join('\n') : '- 없음 (규칙 엔진 기준으로는 모든 항목이 통과했습니다)';
    const passBlock = passes.length > 0 ? passes.slice(0, 10).map((p) => `- ${p.key}: ${p.title}`).join('\n') : '- 없음';
    const user = [
      `[대회 단계] ${req.stageLabel}`,
      `[파일] ${req.fileName} · ${req.pageCount}쪽`,
      `[규칙 엔진 판정] 위험 ${req.counts.danger} · 주의 ${req.counts.warn} · 통과 ${req.counts.pass}`,
      '[규칙 엔진이 찾은 문제 항목]',
      problemBlock,
      '[규칙 엔진 통과 항목]',
      passBlock,
      '[문서 발췌 (앞부분부터 최대 6,000자)]',
      '"""',
      req.excerpt || '(발췌 텍스트 없음)',
      '"""',
      '',
      '[요청]',
      '1) 문서 전체의 의미·논리·설득력을 2~3문장으로 총평해 overall에 작성합니다.',
      '2) 문서의 강점 1~3개를 strengths 배열에, 규칙 엔진이 놓치기 쉬운 의미상 약점이나 보완점 1~3개를 risks 배열에 작성합니다.',
      '3) 위의 문제 항목 각각에 대해 comment(규칙 판정을 의미적으로 보완하는 피드백 1~2문장)와 suggestion(해당 절 끝에 바로 붙여넣을 수 있는 맞춤 보완 문장 2~4문장)을 작성합니다. suggestion에는 빠진 요구의 핵심 단어를 자연스럽게 포함하세요.',
      '4) items에는 위 문제 항목의 key만 포함하고(최대 8개), 문제 항목이 없으면 빈 배열로 둡니다.',
      '',
      '[출력 JSON 형식]',
      '{"overall":"...","strengths":["..."],"risks":["..."],"items":[{"key":"s7","comment":"...","suggestion":"..."}]}',
    ].join('\n');
    return { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 1100, temperature: 0.2 };
  }
  if (req.mode === 'fix') {
    const t = req.target;
    const user = [
      `[대회 단계] ${req.stageLabel}`,
      `[파일] ${req.fileName} · ${req.pageCount}쪽`,
      `[보완할 항목] ${t.title} (규칙 판정: ${t.verdict}${t.page ? `, ${t.page}쪽` : ''})`,
      `[규칙 엔진 요약] ${clipText(t.summary, 400)}`,
      `[빠진 요구] ${t.missingPoints.length > 0 ? t.missingPoints.join(', ') : '(규칙 엔진에서 특정되지 않음 — 의미 보강 제안)'}`,
      `[원문 인용] ${t.quote ? `"${clipText(t.quote, 400)}"` : '(없음)'}`,
      '[문서 발췌]',
      '"""',
      req.excerpt || '(발췌 텍스트 없음)',
      '"""',
      '',
      '[요청]',
      '이 항목 하나에 집중해, 참가자가 해당 절 끝에 바로 붙여넣을 수 있는 맞춤 보완 문단을 작성하세요.',
      '- suggestion: 3~5문장의 자연스러운 한국어 문단. 빠진 요구의 핵심 단어를 포함하되, 문서에 없는 구체적 수치·사실은 지어내지 말고 채워야 할 내용을 안내하는 문장으로 씁니다.',
      '- comment: 왜 보완이 필요한지 1문장.',
      '[출력 JSON 형식]',
      '{"comment":"...","suggestion":"..."}',
    ].join('\n');
    return { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 600, temperature: 0.3 };
  }
  const s = req.submission;
  const evLines = s.evidence.length
    ? s.evidence
        .map((ev, i) => `- 근거 ${i + 1}: ${ev.page ? `${ev.page}쪽 ` : ''}${ev.url ? `[${ev.url}] ` : ''}${ev.quote ? `"${ev.quote}"` : ''}`.trim())
        .join('\n')
    : '- 근거 없음';
  const user = [
    '[제출물]',
    `- 번호: ${s.id}`,
    `- 단계: ${s.stage}`,
    `- 규칙 엔진 상태: ${s.status}`,
    `- 사유: ${s.issueType || '형식 확인'}`,
    `- 요약: ${s.summary}`,
    '[근거]',
    evLines,
    '',
    '[요청]',
    '운영진이 승인한 제출물 참가자에게 보낼 보완 안내 문안 초안을 정중한 한국어 4~6문장으로 작성해 notice에 넣으세요.',
    '- 인사 → 확인된 항목과 위치/근거 → 마감 전 보완 요청 → 문의 안내 순서로 자연스럽게 씁니다.',
    '- 제목 줄이나 따옴표 없이 본문만 씁니다. 점수·평가 언급이나 자동 발송 문구는 넣지 않습니다.',
    '- 이 문안은 운영진이 검토·수정한 뒤 직접 발송합니다.',
    '[출력 JSON 형식]',
    '{"notice":"..."}',
  ].join('\n');
  return { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: 600, temperature: 0.3 };
}

/** Workers AI 응답(여러 형식)에서 생성 텍스트만 꺼낸다. */
export function extractModelText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    return raw
      .map((x) => extractModelText(x))
      .filter(Boolean)
      .join('\n')
      .trim();
  }
  if (!isRecord(raw)) return '';
  if (typeof raw.response === 'string') return raw.response;
  if (Array.isArray(raw.choices) && raw.choices.length > 0) {
    const first = raw.choices[0];
    if (isRecord(first)) {
      const msg = first.message;
      if (isRecord(msg) && typeof msg.content === 'string') return msg.content;
      if (typeof first.text === 'string') return first.text;
      if (isRecord(first.delta) && typeof first.delta.content === 'string') return first.delta.content;
    }
  }
  if (typeof raw.content === 'string') return raw.content;
  if (typeof raw.text === 'string') return raw.text;
  if (isRecord(raw.result)) return extractModelText(raw.result);
  if (Array.isArray(raw.output)) return extractModelText(raw.output);
  if (isRecord(raw.output)) return extractModelText(raw.output);
  return '';
}

/** 모델 출력에서 JSON 객체를 추출한다(코드 펜스·앞뒤 설명을 허용). */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/^\uFEFF/, '').trim();
  const candidates: string[] = [];
  candidates.push(cleaned);
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fence) candidates.push(fence[1].trim());
  const first = cleaned.indexOf('{');
  if (first >= 0) {
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = first; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          candidates.push(cleaned.slice(first, i + 1));
          break;
        }
      }
    }
  }
  for (const c of candidates) {
    for (const attempt of [c, c.replace(/,\s*([}\]])/g, '$1')]) {
      try {
        const parsed = JSON.parse(attempt);
        if (isRecord(parsed)) return parsed;
      } catch {
        /* 다음 후보 시도 */
      }
    }
  }
  return null;
}

export function sanitizeModelText(v: unknown, max = 900): string {
  if (typeof v !== 'string') return '';
  const cleaned = v
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1).trimEnd()}…` : cleaned;
}

export interface NormalizedAiOutput<T> {
  data: T;
  /** 모델 출력이 JSON 형식이었는지 여부(아니면 생성 텍스트를 그대로 사용) */
  parsedJson: boolean;
}

/** 모드별 정규화된 AI 결과를 만든다. 해석할 텍스트가 없으면 null. */
export function normalizeAiOutput(
  mode: AiMode,
  rawText: string,
  allowedItemKeys: string[] = [],
): NormalizedAiOutput<AiDiagnoseData | AiFixData | AiNoticeData> | null {
  const text = sanitizeModelText(rawText, 4000);
  if (!text) return null;
  const obj = parseJsonObject(text);

  if (mode === 'diagnose') {
    const allowed = new Set(allowedItemKeys);
    if (obj) {
      const overall = sanitizeModelText(obj.overall ?? obj.summary ?? obj.comment, 1200);
      const strengths = toStrArray(obj.strengths, 3, 300).map((s) => sanitizeModelText(s, 300)).filter(Boolean);
      const risks = toStrArray(obj.risks, 3, 300).map((s) => sanitizeModelText(s, 300)).filter(Boolean);
      const itemsRaw = Array.isArray(obj.items) ? obj.items : [];
      const seen = new Set<string>();
      const items: AiDiagnoseItemFeedback[] = [];
      for (const it of itemsRaw) {
        if (!isRecord(it)) continue;
        const key = clipText(it.key, 60);
        if (!key || seen.has(key)) continue;
        if (allowed.size > 0 && !allowed.has(key)) continue;
        const comment = sanitizeModelText(it.comment ?? it.feedback, 500);
        const suggestion = sanitizeModelText(it.suggestion ?? it.fix ?? it.text, 1500);
        if (!comment && !suggestion) continue;
        seen.add(key);
        items.push({ key, comment, suggestion });
        if (items.length >= 8) break;
      }
      if (overall || strengths.length || risks.length || items.length) {
        return {
          data: {
            overall: overall || 'AI 총평을 만들지 못했습니다. 아래 항목별 피드백을 확인하세요.',
            strengths,
            risks,
            items,
          },
          parsedJson: true,
        };
      }
    }
    return { data: { overall: text.slice(0, 1200), strengths: [], risks: [], items: [] }, parsedJson: false };
  }

  if (mode === 'fix') {
    if (obj) {
      const suggestion = sanitizeModelText(obj.suggestion ?? obj.text ?? obj.paragraph ?? obj.content, 1800);
      const comment = sanitizeModelText(obj.comment ?? obj.reason, 600);
      if (suggestion) return { data: { comment, suggestion }, parsedJson: true };
    }
    return { data: { comment: '', suggestion: text.slice(0, 1800) }, parsedJson: false };
  }

  // notice
  if (obj) {
    const notice = sanitizeModelText(obj.notice ?? obj.draft ?? obj.text ?? obj.content, 1800);
    if (notice) return { data: { notice }, parsedJson: true };
  }
  return { data: { notice: text.slice(0, 1800) }, parsedJson: false };
}

export type AiErrorCode = 'AI_NOT_BOUND' | 'AI_QUOTA' | 'AI_TIMEOUT' | 'AI_ERROR';

export interface AiErrorInfo {
  code: AiErrorCode;
  quota: boolean;
  message: string;
}

const QUOTA_RE = /(quota|neuron|daily|limit|exceed|too many|429|rate.?limit|allocation|한도|초과)/i;

/** Workers AI 오류 메시지를 사용자에게 보여 줄 한국어 안내로 바꾼다. */
export function describeAiError(message: string): AiErrorInfo {
  if (message === 'AI_TIMEOUT' || /timeout|timed out|시간 초과/i.test(message)) {
    return { code: 'AI_TIMEOUT', quota: false, message: 'Workers AI 응답이 시간 안에 오지 않았습니다. 규칙 엔진 결과로 계속 진행합니다.' };
  }
  if (QUOTA_RE.test(message)) {
    return {
      code: 'AI_QUOTA',
      quota: true,
      message: 'Workers AI 무료 한도를 초과했거나 일시적으로 제한되었습니다. 규칙 엔진 결과로 계속 진행합니다.',
    };
  }
  return { code: 'AI_ERROR', quota: false, message: 'Workers AI 호출에 실패했습니다. 규칙 엔진 결과로 계속 진행합니다.' };
}

export interface AiResponseBody {
  ok: boolean;
  source?: 'workers-ai' | 'fallback';
  mode?: AiMode;
  model?: string;
  modelLabel?: string;
  latencyMs?: number;
  data?: AiDiagnoseData | AiFixData | AiNoticeData;
  code?: AiErrorCode;
  error?: string;
  attempts?: { model: string; error: string }[];
}
