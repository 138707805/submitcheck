import {
  MAX_EXCERPT_CHARS,
  type AiDiagnoseData,
  type AiDiagnoseRequest,
  type AiFixData,
  type AiFixRequest,
  type AiNoticeData,
  type AiNoticeRequest,
  type AiResponseBody,
} from '../../shared/aiLogic';
import type { QueueSubmission } from './admin';
import type { DiagnosisReport, FixAction, ReportItem, Suggestion } from './types';

/**
 * 서밋체커 — Workers AI 실호출 클라이언트
 *
 * - `/api/ai-diagnose`(Cloudflare Pages Function)를 호출한다.
 * - 실패·무료 한도 초과·타임아웃이면 예외를 던지지 않고 `{ ok:false, source:'fallback' }`을 돌려주어
 *   화면이 기존 규칙 엔진 결과로 매끄럽게 계속 동작하게 한다.
 */

export type { AiDiagnoseData, AiFixData, AiNoticeData, AiResponseBody };

export const AI_ENDPOINT = '/api/ai-diagnose';
export const AI_TIMEOUT_MS = 45000;

/** PDF 전체가 아니라 진단에 필요한 발췌 텍스트만 최대 6,000자까지 만든다. */
export function buildDocumentExcerpt(report: DiagnosisReport, maxChars = MAX_EXCERPT_CHARS): string {
  const doc = report.doc;
  if (!doc || !Array.isArray(doc.pages) || doc.pages.length === 0) return '';
  const parts: string[] = [];
  let total = 0;
  for (const page of doc.pages) {
    const body = page.lines.join(' ').replace(/\s+/g, ' ').trim();
    if (!body) continue;
    const piece = `[${page.pageNumber}쪽] ${body}`;
    if (total + piece.length > maxChars) {
      const remain = maxChars - total;
      if (remain > 40) parts.push(`${piece.slice(0, remain - 1)}…`);
      break;
    }
    parts.push(piece);
    total += piece.length + 1;
  }
  return parts.join('\n').slice(0, maxChars);
}

function aiItemOf(item: ReportItem) {
  return {
    key: item.key,
    title: item.title,
    verdict: item.verdict,
    page: item.page,
    summary: item.summary,
    missingPoints: item.missingPoints,
    quote: item.quote?.text ?? null,
    kind: item.kind,
  };
}

export function buildDiagnoseAiRequest(report: DiagnosisReport): AiDiagnoseRequest {
  const meaningful = report.items.filter((i) => i.kind === 'section' || i.kind === 'forbidden');
  const picked = (meaningful.length > 0 ? meaningful : report.items).slice(0, 12);
  return {
    mode: 'diagnose',
    stageLabel: report.stageLabel,
    fileName: report.fileName,
    pageCount: report.pageCount,
    counts: report.counts,
    items: picked.map(aiItemOf),
    excerpt: buildDocumentExcerpt(report),
  };
}

export function buildFixAiRequest(report: DiagnosisReport, item: ReportItem): AiFixRequest {
  return {
    mode: 'fix',
    stageLabel: report.stageLabel,
    fileName: report.fileName,
    pageCount: report.pageCount,
    target: aiItemOf(item),
    excerpt: buildDocumentExcerpt(report),
  };
}

export function buildNoticeAiRequest(sub: QueueSubmission): AiNoticeRequest {
  return {
    mode: 'notice',
    submission: {
      id: sub.id,
      stage: sub.stage,
      status: sub.status,
      issueType: sub.issueType,
      summary: sub.summary,
      evidence: sub.evidence.map((ev) => ({ page: ev.page, quote: ev.quote, url: ev.url })),
    },
  };
}

/** Workers AI 엔드포인트 호출 — 실패해도 규칙 엔진 폴백 정보를 담은 객체를 돌려준다. */
export async function postAi(body: unknown, timeoutMs = AI_TIMEOUT_MS): Promise<AiResponseBody> {
  if (typeof fetch !== 'function') {
    return {
      ok: false,
      source: 'fallback',
      code: 'AI_ERROR',
      error: '이 환경에서는 Workers AI 함수를 호출할 수 없습니다. 규칙 엔진 결과로 계속 진행합니다.',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(AI_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    let parsed: AiResponseBody | null = null;
    try {
      parsed = (await res.json()) as AiResponseBody;
    } catch {
      parsed = null;
    }
    if (res.ok && parsed && parsed.ok) return parsed;
    if (parsed && typeof parsed === 'object' && parsed.error) {
      return {
        ...parsed,
        ok: false,
        source: 'fallback',
        code: parsed.code ?? (res.status === 429 ? 'AI_QUOTA' : 'AI_ERROR'),
      };
    }
    return {
      ok: false,
      source: 'fallback',
      code: res.status === 429 ? 'AI_QUOTA' : 'AI_ERROR',
      error:
        res.status === 404
          ? 'Workers AI 함수가 아직 배포되지 않았습니다(로컬 미리보기). 규칙 엔진 결과로 계속 진행합니다.'
          : 'Workers AI 응답을 읽지 못했습니다. 규칙 엔진 결과로 계속 진행합니다.',
    };
  } catch (e) {
    const aborted = e instanceof Error && e.name === 'AbortError';
    return {
      ok: false,
      source: 'fallback',
      code: aborted ? 'AI_TIMEOUT' : 'AI_ERROR',
      error: aborted
        ? 'Workers AI 응답이 시간 안에 오지 않았습니다. 규칙 엔진 결과로 계속 진행합니다.'
        : 'Workers AI에 연결하지 못했습니다(네트워크 오류 또는 로컬 미리보기). 규칙 엔진 결과로 계속 진행합니다.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function runAiDiagnose(report: DiagnosisReport): Promise<AiResponseBody> {
  return postAi(buildDiagnoseAiRequest(report));
}

export function runAiFix(report: DiagnosisReport, item: ReportItem): Promise<AiResponseBody> {
  return postAi(buildFixAiRequest(report, item));
}

export function runAiNotice(sub: QueueSubmission): Promise<AiResponseBody> {
  return postAi(buildNoticeAiRequest(sub));
}

export function aiSuggestionApply(item: ReportItem, text: string): FixAction | undefined {
  if (!text.trim()) return undefined;
  if (item.kind === 'forbidden' && item.quote?.text) {
    return { type: 'replace-sentence', sentence: item.quote.text, replacement: text };
  }
  if (item.kind === 'section') {
    if (item.missing && item.headingLine) {
      return { type: 'append-section', headingLine: item.headingLine, text: `${item.headingLine}\n${text}` };
    }
    if (item.itemId) return { type: 'append-to-section', itemId: item.itemId, text };
  }
  return undefined;
}

/** Workers AI가 만든 맞춤 문장을 HITL 보완안으로 감싼다(참가자가 [반영]을 눌러야만 적용). */
export function buildAiSuggestion(item: ReportItem, text: string, modelLabel?: string): Suggestion {
  return {
    id: 'AI',
    label: 'Workers AI 맞춤 보완안',
    description: `${modelLabel ?? 'Workers AI 무료 모델'}이(가) 이 항목만 보고 만든 맞춤 문장입니다. [반영]을 눌러야 수정본에 적용됩니다.`,
    text,
    apply: aiSuggestionApply(item, text),
  };
}
