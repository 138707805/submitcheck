import { buildDiff, buildSections, diagnoseDocument, findHeadings, normalizeText, type DiffResult } from './engine';
import { getStage } from './templates';
import type {
  DiagnosisReport,
  DocLine,
  DocModel,
  FixAction,
  ReportItem,
  StageTemplate,
  Suggestion,
} from './types';

/**
 * Human-in-the-Loop 상태 — 보완안 선택([반영]/[보류]/[직접 수정])과 재검증(diff)
 *
 * AI는 문서를 자동 수정하거나 대신 제출하지 않는다. 참가자가 누른 선택만 가상 수정본에 반영되어
 * 같은 규칙 엔진으로 다시 진단되고, 이전 대비 해소·잔여 항목 diff를 만든다.
 */

export type DecisionStatus = 'applied' | 'held' | 'manual';

export interface Decision {
  itemKey: string;
  status: DecisionStatus;
  suggestionId: 'A' | 'B' | 'C';
  text: string;
  apply: FixAction | null;
  updatedAt: string;
}

export type DecisionMap = Record<string, Decision>;

export const DECISIONS_STORAGE_KEY = 'submitcheck.decisions.v1';

export function buildDecisionApply(item: ReportItem, suggestion: Suggestion, manualText: string): FixAction | null {
  const manual = manualText.trim();
  if (suggestion.id === 'C') {
    if (!manual) return null;
    if (item.kind === 'forbidden' && item.quote) {
      return { type: 'replace-sentence', sentence: item.quote.text, replacement: manual };
    }
    if (item.kind === 'section') {
      if (item.missing && item.headingLine) {
        const text = `${item.headingLine}\n${manual}`;
        return { type: 'append-section', headingLine: item.headingLine, text };
      }
      if (item.itemId) return { type: 'append-to-section', itemId: item.itemId, text: manual };
    }
    return null;
  }
  return suggestion.apply ?? null;
}

/** [반영] — 고른 보완안(또는 직접 수정 문안)을 결정으로 기록한다. */
export function recordAppliedDecision(
  map: DecisionMap,
  item: ReportItem,
  suggestion: Suggestion,
  manualText = '',
): DecisionMap {
  const apply = buildDecisionApply(item, suggestion, manualText);
  if (suggestion.id === 'C' && !apply) return map; // 직접 수정은 문안이 있어야 반영된다
  if (!apply) return map;
  const decision: Decision = {
    itemKey: item.key,
    status: suggestion.id === 'C' ? 'manual' : 'applied',
    suggestionId: suggestion.id,
    text: suggestion.id === 'C' ? manualText.trim() : suggestion.text,
    apply,
    updatedAt: new Date().toISOString(),
  };
  return { ...map, [item.key]: decision };
}

/** [보류] — 지금은 반영하지 않고 잔여 항목으로 남긴다. */
export function recordHeldDecision(map: DecisionMap, itemKey: string): DecisionMap {
  const decision: Decision = {
    itemKey,
    status: 'held',
    suggestionId: 'A',
    text: '',
    apply: null,
    updatedAt: new Date().toISOString(),
  };
  return { ...map, [itemKey]: decision };
}

export function clearDecision(map: DecisionMap, itemKey: string): DecisionMap {
  const next = { ...map };
  delete next[itemKey];
  return next;
}

function toLines(text: string, page: number): DocLine[] {
  return text
    .split('\n')
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .map((t) => ({ page, text: t }));
}

function isAppendixLine(text: string): boolean {
  const n = normalizeText(text);
  return text.trim().length <= 42 && (n.startsWith('부록') || n.startsWith('참고자료') || n.startsWith('appendix'));
}

function applyFix(lines: DocLine[], fix: FixAction, template: StageTemplate): DocLine[] {
  switch (fix.type) {
    case 'append-to-section': {
      const spans = buildSections(lines, template);
      const span = spans[fix.itemId];
      if (!span) return [...lines, ...toLines(fix.text, lines[lines.length - 1]?.page ?? 1)];
      const insert = toLines(fix.text, span.pageEnd);
      return [...lines.slice(0, span.endIndex), ...insert, ...lines.slice(span.endIndex)];
    }
    case 'append-section': {
      const m = /^\s*(\d+)/.exec(fix.headingLine);
      const order = m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
      const headings = findHeadings(lines, template);
      let insertAt = lines.length;
      for (let i = 0; i < lines.length; i++) {
        if (isAppendixLine(lines[i].text)) {
          insertAt = i;
          break;
        }
      }
      for (const item of template.items) {
        if (item.expectedIndex <= order) continue;
        const h = headings[item.id];
        if (h && h.lineIndex < insertAt) insertAt = h.lineIndex;
      }
      const page = lines[Math.max(0, insertAt - 1)]?.page ?? 1;
      const inserted = toLines(fix.text, page);
      return [...lines.slice(0, insertAt), ...inserted, ...lines.slice(insertAt)];
    }
    case 'remove-sentence': {
      const out: DocLine[] = [];
      for (const l of lines) {
        if (l.text.includes(fix.sentence)) {
          const text = l.text.replace(fix.sentence, '').replace(/\s{2,}/g, ' ').trim();
          if (text.length > 0) out.push({ ...l, text });
        } else {
          out.push(l);
        }
      }
      return out;
    }
    case 'replace-sentence': {
      return lines.map((l) =>
        l.text.includes(fix.sentence) ? { ...l, text: l.text.replace(fix.sentence, fix.replacement) } : l,
      );
    }
    default:
      return lines;
  }
}

export function virtualDocFromDecisions(report: DiagnosisReport, decisions: DecisionMap): DocModel {
  const template = getStage(report.stage);
  let lines: DocLine[] = report.doc.lines.map((l) => ({ ...l }));
  const ordered = Object.values(decisions).sort((a, b) => {
    const pa = a.apply?.type === 'append-section' ? 0 : a.apply?.type === 'append-to-section' ? 1 : 2;
    const pb = b.apply?.type === 'append-section' ? 0 : b.apply?.type === 'append-to-section' ? 1 : 2;
    return pa - pb;
  });
  for (const d of ordered) {
    if (!d.apply || d.status === 'held') continue;
    lines = applyFix(lines, d.apply, template);
  }
  const textChars = lines.reduce((n, l) => n + normalizeText(l.text).length, 0);
  return {
    ...report.doc,
    lines,
    textChars,
    avgCharsPerPage: report.doc.pageCount > 0 ? textChars / report.doc.pageCount : 0,
  };
}

export interface RevalidationResult {
  diff: DiffResult;
  after: DiagnosisReport;
  decisions: DecisionMap;
}

/** [재검증] — 반영한 보완안을 가상 수정본에 적용해 같은 규칙 엔진으로 다시 진단하고 전/후를 비교한다. */
export function revalidate(report: DiagnosisReport, decisions: DecisionMap): RevalidationResult {
  const template = getStage(report.stage);
  const virtualDoc = virtualDocFromDecisions(report, decisions);
  const after = diagnoseDocument(virtualDoc, template);
  // 파일 메타(용량·쪽수)는 파일 자체를 바꾸지 않으므로 원래 판정을 유지한다.
  after.id = report.id;
  after.createdAt = report.createdAt;
  const diff = buildDiff(report, after);
  return { diff, after, decisions };
}

/** 수정본 PDF를 실제로 다시 진단했을 때의 전/후 비교 */
export function diffWithNewReport(before: DiagnosisReport, after: DiagnosisReport): DiffResult {
  return buildDiff(before, after);
}

// --- 저장 (브라우저 localStorage, 서버 DB 없음) ---

export function loadDecisions(): DecisionMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(DECISIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as DecisionMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveDecisions(map: DecisionMap): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DECISIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* 저장 공간 부족 등은 무시 */
  }
}

export function clearSavedDecisions(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(DECISIONS_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

// --- 점검 기록 내보내기 (체크리스트 Markdown) ---

const VERDICT_LABEL: Record<string, string> = { pass: '통과', warn: '주의', danger: '위험', info: '참고' };
const STATUS_LABEL: Record<DecisionStatus, string> = { applied: '반영', held: '보류', manual: '직접 수정' };

export function buildChecklistMarkdown(report: DiagnosisReport, decisions: DecisionMap, diff?: DiffResult | null): string {
  const lines: string[] = [];
  lines.push('# 서밋체커 점검 기록');
  lines.push('');
  lines.push(`- 파일: ${report.fileName}`);
  lines.push(`- 단계: ${report.stageLabel}`);
  lines.push(`- 진단 시각: ${new Date(report.createdAt).toLocaleString('ko-KR')}`);
  lines.push(`- 종합 판정: **${report.overall}** (위험 ${report.counts.danger} · 주의 ${report.counts.warn} · 통과 ${report.counts.pass})`);
  lines.push(`- 문서 규격: ${report.pageCount}쪽 · ${(report.fileSizeBytes / (1024 * 1024)).toFixed(2)}MB`);
  lines.push('- 표기: 규칙 엔진 결과는 실동작, AI 의미 진단은 규칙+시뮬레이션 범위 · 최종 판단은 참가자');
  lines.push('');
  lines.push('## 항목별 판정');
  lines.push('');
  lines.push('| 항목 | 판정 | 쪽 | 사람의 선택 | 요약 |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const item of report.items) {
    if (item.verdict === 'info') continue;
    const d = decisions[item.key];
    const sel = d ? STATUS_LABEL[d.status] : '-';
    lines.push(
      `| ${item.title.replace(/\|/g, '/')} | ${VERDICT_LABEL[item.verdict]} | ${item.page ?? '-'} | ${sel} | ${item.summary.replace(/\|/g, '/').replace(/\n/g, ' ')} |`,
    );
  }
  lines.push('');
  const withQuote = report.items.filter((i) => i.quote && i.verdict !== 'pass');
  if (withQuote.length > 0) {
    lines.push('## 근거 인용');
    lines.push('');
    for (const it of withQuote) {
      lines.push(`- **${it.title}** (${it.quote!.page}쪽): "${it.quote!.text}"`);
    }
    lines.push('');
  }
  if (diff) {
    lines.push('## 재검증 전/후 비교');
    lines.push('');
    lines.push(`- ${diff.summary}`);
    lines.push(`- 종합: ${diff.overallBefore} → ${diff.overallAfter}`);
    lines.push('');
    lines.push('| 항목 | 이전 | 이후 | 변화 |');
    lines.push('| --- | --- | --- | --- |');
    for (const e of diff.entries) {
      lines.push(`| ${e.label} | ${VERDICT_LABEL[e.before]} | ${VERDICT_LABEL[e.after]} | ${e.note || '-'} |`);
    }
    lines.push('');
  }
  lines.push('---');
  lines.push('이 기록은 참고 자료입니다. 제출·발송은 사람이 직접 결정합니다.');
  return lines.join('\n');
}
