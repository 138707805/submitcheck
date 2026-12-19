import { scanForbidden } from './forbidden';
import type {
  DetailResult,
  DetailSpec,
  DiagnosisReport,
  DocLine,
  DocModel,
  ForbiddenHit,
  ItemSpec,
  ReportItem,
  StageTemplate,
  Suggestion,
  Verdict,
} from './types';

export function normalizeText(s: string): string {
  return s.replace(/\s+/g, '').toLowerCase();
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

const ARABIC_RE = /^\s*(?:제\s*)?(\d{1,2})\s*(?:[.)]|장)\s*/;
const CIRCLED_RE = /^\s*([\u2460-\u2473])\s*/;
const ROMAN_RE = /^\s*([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ])\.?\s*/;
const CIRCLED_NUM: Record<string, number> = {};
for (let i = 0; i < 10; i++) CIRCLED_NUM[String.fromCharCode(0x2460 + i)] = i + 1;

/** 제목 줄이 해당 필수 구성 항목의 제목인지 점수로 판정한다. 0이면 불일치. */
export function matchHeadingScore(line: string, item: ItemSpec): number {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 34) return 0;
  let rest = trimmed;
  let score = 20;
  let numbered = false;
  let m = ARABIC_RE.exec(trimmed);
  if (m) {
    numbered = true;
    rest = trimmed.slice(m[0].length);
    score = 100 + (Number(m[1]) === item.expectedIndex ? 40 : 0);
  } else if ((m = CIRCLED_RE.exec(trimmed))) {
    numbered = true;
    rest = trimmed.slice(m[0].length);
    score = 30 + (CIRCLED_NUM[m[1]] === item.expectedIndex ? 15 : 0);
  } else if ((m = ROMAN_RE.exec(trimmed))) {
    numbered = true;
    rest = trimmed.slice(m[0].length);
    score = 25;
  }
  if (/[—–]/.test(rest)) return 0; // "⑦ 구현 계획 — ... 누락" 같은 인용/목록 줄 제외
  rest = rest.replace(/^[.)·:\-]\s*/, '');
  const nrest = normalizeText(rest);
  if (!nrest) return 0;
  const syns = item.synonyms.map(normalizeText);
  for (const syn of syns) {
    if (numbered) {
      if (nrest.startsWith(syn)) {
        const extra = nrest.length - syn.length;
        const limit = score >= 100 ? 10 : 4;
        if (extra <= limit) return score + (extra === 0 ? 5 : 0);
      } else if (syn.startsWith(nrest) && nrest.length >= 3 && score >= 100 && syn.length - nrest.length <= 8) {
        return score - 2;
      }
    } else if (nrest === syn) {
      return score;
    }
  }
  return 0;
}

function tocPagesOf(lines: DocLine[]): Set<number> {
  const byPage = new Map<number, string[]>();
  for (const l of lines) {
    const arr = byPage.get(l.page) ?? [];
    if (arr.length < 4) arr.push(l.text);
    byPage.set(l.page, arr);
  }
  const toc = new Set<number>();
  for (const [page, arr] of byPage) {
    const head = arr.join(' ');
    if (/목차|CONTENTS|Table of Contents/i.test(head)) toc.add(page);
  }
  return toc;
}

export interface HeadingMatch {
  itemId: string;
  lineIndex: number;
  page: number;
  line: string;
  score: number;
}

export function findHeadings(lines: DocLine[], template: StageTemplate): Record<string, HeadingMatch | undefined> {
  const tocPages = tocPagesOf(lines);
  const result: Record<string, HeadingMatch | undefined> = {};
  for (const item of template.items) {
    let best: HeadingMatch | undefined;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (tocPages.has(line.page)) continue;
      const score = matchHeadingScore(line.text, item);
      if (score > 0 && (!best || score > best.score)) {
        best = { itemId: item.id, lineIndex: i, page: line.page, line: line.text.trim(), score };
      }
    }
    result[item.id] = best;
  }
  return result;
}

export function findAppendixIndex(lines: DocLine[]): number {
  const tocPages = tocPagesOf(lines);
  for (let i = 0; i < lines.length; i++) {
    if (tocPages.has(lines[i].page)) continue;
    const n = normalizeText(lines[i].text);
    if (lines[i].text.trim().length <= 42 && (n.startsWith('부록') || n.startsWith('참고자료') || n.startsWith('appendix'))) {
      return i;
    }
  }
  return -1;
}

export interface SectionSpan {
  itemId: string;
  startIndex: number;
  endIndex: number;
  pageStart: number;
  pageEnd: number;
  line: string;
  text: string;
  normalized: string;
  charCount: number;
  quote: { page: number; text: string } | null;
}

export function buildSections(lines: DocLine[], template: StageTemplate): Record<string, SectionSpan | undefined> {
  const headings = findHeadings(lines, template);
  const found = Object.values(headings)
    .filter((h): h is HeadingMatch => !!h)
    .sort((a, b) => a.lineIndex - b.lineIndex);
  const appendix = findAppendixIndex(lines);
  const spans: Record<string, SectionSpan | undefined> = {};

  found.forEach((h, idx) => {
    const next = found[idx + 1];
    let end = next ? next.lineIndex : lines.length;
    if (appendix > h.lineIndex && appendix < end) end = appendix;
    if (end <= h.lineIndex) end = Math.min(lines.length, h.lineIndex + 1);
    const sectionLines = lines.slice(h.lineIndex, end);
    const text = sectionLines.map((l) => l.text).join('\n');
    const normalized = normalizeText(text);
    const bodyLine = sectionLines.slice(1, 8).find((l) => normalizeText(l.text) !== normalizeText(h.line) && l.text.trim().length >= 10);
    const quoteText = [h.line, bodyLine?.text ?? ''].join(' ').trim().slice(0, 180);
    const item = template.items.find((it) => it.id === h.itemId)!;
    spans[item.id] = {
      itemId: item.id,
      startIndex: h.lineIndex,
      endIndex: end,
      pageStart: h.page,
      pageEnd: sectionLines.length ? sectionLines[sectionLines.length - 1].page : h.page,
      line: h.line,
      text,
      normalized,
      charCount: normalized.length,
      quote: quoteText ? { page: h.page, text: quoteText } : null,
    };
  });
  return spans;
}

export function detailPasses(normalizedText: string, patterns: string[]): boolean {
  try {
    return patterns.every((p) => new RegExp(p, 'i').test(normalizedText));
  } catch {
    return false;
  }
}

function summarizeCounts(items: ReportItem[]): { pass: number; warn: number; danger: number; total: number } {
  const counts = { pass: 0, warn: 0, danger: 0, total: 0 };
  for (const it of items) {
    if (it.verdict === 'pass') counts.pass++;
    else if (it.verdict === 'warn') counts.warn++;
    else if (it.verdict === 'danger') counts.danger++;
  }
  counts.total = counts.pass + counts.warn + counts.danger;
  return counts;
}

function overallOf(counts: { pass: number; warn: number; danger: number }): '제출 가능' | '보완 필요' {
  return counts.danger > 0 || counts.warn > 0 ? '보완 필요' : '제출 가능';
}

function sectionSuggestions(item: ItemSpec, failed: DetailSpec[], missing: boolean): Suggestion[] {
  const headingLine = `${item.expectedIndex}. ${item.title}`;
  const labelA = missing ? '보완안 1 · 표/체크 추가' : '보완안 1 · 표/체크 추가';
  const tables = failed.map((d) => d.suggestionTable).join('\n\n');
  const paragraphs = failed.map((d) => d.suggestionParagraph).join('\n\n');
  const desc = failed.map((d) => d.missingMessage).join(' ');
  if (missing) {
    const intro = `이 절은 대회 요강의 필수 구성 항목 「${item.title}」입니다. 아래의 요구 체크리스트와 표·문단을 붙여넣은 뒤 실제 기획 내용으로 다듬어 사용하세요. 표가 편하면 보완안 1의 표를, 문단이 편하면 보완안 2의 문단을 그대로 붙여넣어도 됩니다. 이 절이 없으면 필수 구성 누락(위험)으로 판정됩니다.`;
    const checklist = item.details.map((d, i) => `- [ ] 요구 ${i + 1}: ${d.label} (요강 ${d.ruleId})`).join('\n');
    const guidance = `작성 안내 — 요강은 이 절에서 ${item.details.map((d) => d.label).join(', ')}을 확인합니다. 각 세부 요구를 표와 문단으로 정리하고, 분량은 전체 문서 기준 약 ${item.minPageEstimate}쪽 이상이 되도록 실제 내용을 채워 주세요. 분량이 부족하면 해당 절의 예시·근거·한계를 덧붙여 약 ${item.minPageEstimate}쪽 이상으로 작성합니다. 예시 데이터나 시뮬레이션을 사용했다면 그 범위를 실제 구현과 구분해 반드시 명시하고, 각 세부 요구가 문서의 어느 쪽에 있는지 적어 두면 검토가 빨라집니다. 표·그림·근거를 함께 배치하면 이해도가 높아집니다. 다 작성한 뒤 수정본 PDF를 다시 올려 재검증하면 해소·잔여 항목을 비교해 보여 드립니다. 요구사항을 모두 채운 뒤에는 원문 인용과 함께 다시 진단해 해소·잔여 항목을 확인하세요.`;
    const textA = [headingLine, intro, '요구 체크리스트', checklist, tables, guidance].join('\n\n');
    const textB = [headingLine, intro, '요구 체크리스트', checklist, paragraphs, guidance].join('\n\n');
    return [
      {
        id: 'A',
        label: labelA,
        description: `'${item.title}' 항목을 표 형식 뼈대로 추가합니다. ${desc}`,
        text: textA,
        apply: { type: 'append-section', headingLine, text: textA },
      },
      {
        id: 'B',
        label: '보완안 2 · 문단 보강',
        description: `'${item.title}' 항목을 문단 형식 뼈대로 추가합니다.`,
        text: textB,
        apply: { type: 'append-section', headingLine, text: textB },
      },
      {
        id: 'C',
        label: '보완안 3 · 직접 수정',
        description: `직접 작성한 '${item.title}' 절을 문서 끝(또는 다음 장 앞)에 반영합니다.`,
        text: '',
      },
    ];
  }
  return [
    {
      id: 'A',
      label: labelA,
      description: `${desc} 표로 정리해 해당 절 끝에 반영합니다.`,
      text: tables,
      apply: { type: 'append-to-section', itemId: item.id, text: tables },
    },
    {
      id: 'B',
      label: '보완안 2 · 문단 보강',
      description: '같은 요구를 문단 형식으로 보강해 해당 절 끝에 반영합니다.',
      text: paragraphs,
      apply: { type: 'append-to-section', itemId: item.id, text: paragraphs },
    },
    {
      id: 'C',
      label: '보완안 3 · 직접 수정',
      description: '직접 작성한 문단을 해당 절 끝에 반영합니다.',
      text: '',
    },
  ];
}

function forbiddenSuggestions(hit: ForbiddenHit): Suggestion[] {
  const replacement = `예시 문구: "${hit.quote}" — 이 문장은 규정 설명을 위한 인용 예시이며 평가 지시가 아닙니다.`;
  return [
    {
      id: 'A',
      label: '보완안 1 · 문장 삭제(권장)',
      description: '평가 조작 지시문으로 읽힐 수 있는 문장을 삭제합니다.',
      text: '',
      apply: { type: 'remove-sentence', sentence: hit.sentence },
    },
    {
      id: 'B',
      label: '보완안 2 · 인용 예시로 명시',
      description: '규정 설명을 위한 인용 예시임을 밝히는 문장으로 바꿉니다.',
      text: replacement,
      apply: { type: 'replace-sentence', sentence: hit.sentence, replacement },
    },
    {
      id: 'C',
      label: '보완안 3 · 직접 수정',
      description: '직접 고친 문장으로 바꿉니다.',
      text: '',
    },
  ];
}

function metaItems(doc: DocModel, template: StageTemplate): ReportItem[] {
  const items: ReportItem[] = [];
  const sizeMB = doc.fileSizeBytes / (1024 * 1024);
  const sizeOk = sizeMB <= template.maxMB;
  items.push({
    key: 'file-size',
    kind: 'meta',
    label: '파일 용량',
    title: '파일 용량 검사',
    verdict: sizeOk ? 'pass' : 'danger',
    page: null,
    pageEnd: null,
    pageEstimate: null,
    summary: `${sizeMB.toFixed(2)}MB — 요강 기준 ${template.maxMB}MB ${sizeOk ? '이하 (통과)' : '초과'}`,
    action: sizeOk ? '요구사항을 충족합니다.' : 'PDF를 다시 저장하며 압축(이미지 해상도·글꼴 포함)해 다시 올리세요.',
    quote: null,
    missingPoints: sizeOk ? [] : [`파일 용량 ${sizeMB.toFixed(1)}MB > ${template.maxMB}MB`],
    ruleIds: ['R-GLOBAL-02'],
    fixable: false,
    suggestions: [],
  });

  const pageVerdict: Verdict = doc.pageCount <= template.maxPages ? 'pass' : 'danger';
  items.push({
    key: 'page-count',
    kind: 'meta',
    label: '쪽수',
    title: '쪽수 검사',
    verdict: pageVerdict,
    page: null,
    pageEnd: null,
    pageEstimate: null,
    summary: `${doc.pageCount}쪽 — 요강 기준 ${template.maxPages}쪽 ${pageVerdict === 'pass' ? '이내 (통과)' : '초과'}`,
    action: pageVerdict === 'pass' ? '요구사항을 충족합니다.' : '내용을 줄이거나 부록을 정리해 20쪽 이내로 다시 저장하세요.',
    quote: null,
    missingPoints: pageVerdict === 'pass' ? [] : [`쪽수 ${doc.pageCount}쪽 > ${template.maxPages}쪽`],
    ruleIds: ['R-GLOBAL-03'],
    fixable: false,
    suggestions: [],
  });

  return items;
}

export function diagnoseDocument(doc: DocModel, template: StageTemplate): DiagnosisReport {
  const items: ReportItem[] = [];
  const scanned = doc.scanned;

  // --- 메타 검사 (규칙 엔진 · 결정론적) ---
  const meta = metaItems(doc, template);

  if (doc.encrypted) {
    items.push(meta[0]);
    items.push({
      key: 'encrypted',
      kind: 'meta',
      label: '암호화',
      title: '암호화된 PDF',
      verdict: 'danger',
      page: null,
      pageEnd: null,
      pageEstimate: null,
      summary: '비밀번호로 암호화된 PDF라 열 수 없습니다.',
      action: '암호를 제거한 PDF로 다시 저장해 올리세요.',
      quote: null,
      missingPoints: ['암호가 걸린 PDF'],
      ruleIds: ['R-GLOBAL-04'],
      fixable: false,
      suggestions: [],
      badge: '규칙 엔진',
    });
    const counts = summarizeCounts(items);
    return {
      id: makeReportId(),
      createdAt: new Date().toISOString(),
      stage: template.id,
      stageLabel: template.label,
      fileName: doc.fileName,
      fileSizeBytes: doc.fileSizeBytes,
      pageCount: doc.pageCount,
      textChars: doc.textChars,
      textLayerOk: false,
      encrypted: true,
      scanned: false,
      overall: overallOf(counts),
      counts,
      items,
      doc,
      forbiddenScan: { scanned: false, dangerHits: 0, infoHits: 0, note: '암호화된 PDF는 스캔하지 않았습니다.' },
      templateVersion: template.version,
      templateSource: template.sourceNote,
    };
  }

  items.push(...meta);

  // --- 텍스트 레이어 (스캔본 감지) ---
  const textLayerOk = !scanned;
  if (scanned) {
    items.push({
      key: 'text-layer',
      kind: 'scan',
      label: '텍스트 레이어',
      title: '텍스트 레이어(스캔본 감지)',
      verdict: 'warn',
      page: null,
      pageEnd: null,
      pageEstimate: null,
      summary: `페이지당 텍스트가 거의 없습니다(${doc.textChars}자 / ${doc.pageCount}쪽). 스캔본(이미지 PDF)으로 보입니다.`,
      action: '규칙 검사(용량·쪽수) 결과만 제공합니다. 내용 진단은 OCR이 지원되지 않아 할 수 없으니, 텍스트가 있는 PDF로 다시 저장해 올려 주세요.',
      quote: null,
      missingPoints: ['텍스트 레이어 없음(스캔본 추정)'],
      ruleIds: ['R-GLOBAL-05'],
      fixable: false,
      suggestions: [],
      badge: '규칙 엔진',
    });
    const counts = summarizeCounts(items);
    return {
      id: makeReportId(),
      createdAt: new Date().toISOString(),
      stage: template.id,
      stageLabel: template.label,
      fileName: doc.fileName,
      fileSizeBytes: doc.fileSizeBytes,
      pageCount: doc.pageCount,
      textChars: doc.textChars,
      textLayerOk: false,
      encrypted: false,
      scanned: true,
      overall: overallOf(counts),
      counts,
      items,
      doc,
      forbiddenScan: { scanned: false, dangerHits: 0, infoHits: 0, note: '스캔본은 내용 진단을 수행하지 않았습니다.' },
      templateVersion: template.version,
      templateSource: template.sourceNote,
    };
  }

  items.push({
    key: 'text-layer',
    kind: 'meta',
    label: '텍스트 레이어',
    title: '텍스트 레이어 검사',
    verdict: 'pass',
    page: null,
    pageEnd: null,
    pageEstimate: null,
    summary: `텍스트 레이어 정상 (${doc.textChars.toLocaleString()}자 / ${doc.pageCount}쪽)`,
    action: '요구사항을 충족합니다.',
    quote: null,
    missingPoints: [],
    ruleIds: ['R-GLOBAL-05'],
    fixable: false,
    suggestions: [],
  });

  // --- 필수 구성 항목 ---
  const sections = buildSections(doc.lines, template);
  for (const spec of template.items) {
    const span = sections[spec.id];
    const headingLine = `${spec.expectedIndex}. ${spec.title}`;
    if (!span) {
      const missingPoints = [`필수 구성 '${spec.title}' 항목 없음`, ...spec.details.map((d) => d.label)];
      items.push({
        key: spec.id,
        kind: 'section',
        code: spec.number,
        label: spec.title,
        title: `${spec.number} ${spec.title}`,
        verdict: 'danger',
        page: null,
        pageEnd: null,
        pageEstimate: null,
        summary: `문서에서 '${spec.title}' 제목을 찾지 못했습니다. 필수 구성 항목이 빠져 있습니다.`,
        action: `'${spec.title}' 항목을 추가한 뒤 수정본을 올려 재검증하세요.`,
        quote: null,
        missingPoints,
        ruleIds: [spec.ruleId],
        fixable: true,
        suggestions: sectionSuggestions(spec, spec.details, true),
        detailResults: spec.details.map((d) => ({ id: d.id, label: d.label, ok: false, severity: d.severity })),
        itemId: spec.id,
        headingLine,
        missing: true,
      });
      continue;
    }

    const detailResults: DetailResult[] = spec.details.map((d) => ({
      id: d.id,
      label: d.label,
      ok: detailPasses(span.normalized, d.patterns),
      severity: d.severity,
    }));
    const failedSpecs = spec.details.filter((d) => !detailResults.find((r) => r.id === d.id)!.ok);
    const hasDanger = failedSpecs.some((d) => d.severity === 'danger');
    const pageEstimate = doc.avgCharsPerPage > 0 ? round1(span.charCount / doc.avgCharsPerPage) : 0;
    const tooShort = pageEstimate < spec.minPageEstimate;

    let verdict: Verdict = 'pass';
    if (hasDanger) verdict = 'danger';
    else if (failedSpecs.length > 0 || tooShort) verdict = 'warn';

    const pageRange = span.pageStart === span.pageEnd ? `${span.pageStart}쪽` : `${span.pageStart}~${span.pageEnd}쪽`;
    const okCount = detailResults.length - failedSpecs.length;
    let summary: string;
    let action: string;
    if (verdict === 'pass') {
      summary = `필수 세부 요구 ${okCount}/${detailResults.length} 충족 · 약 ${pageEstimate}쪽 (${pageRange})`;
      action = '요구사항을 충족합니다. 원문 인용으로 근거를 확인하세요.';
    } else if (verdict === 'danger') {
      summary = `이대로 제출하면 ${spec.number} ${spec.title} 요구사항을 충족하지 못합니다. 빠진 요구: ${failedSpecs.map((d) => d.label).join(', ')}`;
      action = `${span.pageStart}쪽 원문에 근거가 있습니다. 보완안을 선택해 반영하거나 직접 수정하세요.`;
    } else {
      const parts: string[] = [];
      if (failedSpecs.length > 0) parts.push(`세부 요구 ${failedSpecs.length}건 보완 권장: ${failedSpecs.map((d) => d.label).join(', ')}`);
      if (tooShort) parts.push(`분량이 약 ${pageEstimate}쪽으로 ${spec.minPageEstimate}쪽 미만이라 빈약합니다`);
      summary = parts.join(' · ');
      action = '보완을 권장합니다. 반영하지 않아도 제출할 수 있습니다.';
    }

    const missingPoints = failedSpecs.map((d) => d.label);
    if (tooShort) missingPoints.push('분량 부족');
    const fixable = failedSpecs.length > 0;
    items.push({
      key: spec.id,
      kind: 'section',
      code: spec.number,
      label: spec.title,
      title: `${spec.number} ${spec.title}`,
      verdict,
      page: span.pageStart,
      pageEnd: span.pageEnd,
      pageEstimate,
      summary,
      action,
      quote: span.quote,
      missingPoints,
      ruleIds: Array.from(new Set([spec.ruleId, ...failedSpecs.map((d) => d.ruleId)])),
      fixable,
      suggestions: fixable ? sectionSuggestions(spec, failedSpecs, false) : [],
      detailResults,
      itemId: spec.id,
      headingLine,
      missing: false,
    });
  }

  // --- 금지 규칙 (평가 조작 지시문) ---
  const hits = scanForbidden(doc.lines);
  const dangerHits = hits.filter((h) => h.severity === 'danger');
  const infoHits = hits.filter((h) => h.severity === 'info');
  if (dangerHits.length > 0) {
    dangerHits.forEach((hit, idx) => {
      items.push({
        key: `forbidden-${idx}`,
        kind: 'forbidden',
        code: '!',
        label: '금지 규칙',
        title: `평가 조작 지시문 의심 문구 · ${hit.patternLabel}`,
        verdict: 'danger',
        page: hit.page,
        pageEnd: hit.page,
        pageEstimate: null,
        summary: `${hit.page}쪽에서 "${hit.patternLabel}" 패턴이 감지되었습니다. ${hit.why}`,
        action: '예시로 쓴 문구라면 예시임을 밝히거나 삭제하세요. 규칙 패턴 1차 감지이며 사람이 원문을 확인해 최종 결정합니다.',
        quote: { page: hit.page, text: hit.quote },
        missingPoints: [hit.patternLabel],
        ruleIds: ['R-GLOBAL-01'],
        fixable: true,
        suggestions: forbiddenSuggestions(hit),
      });
    });
  } else {
    items.push({
      key: 'forbidden-pass',
      kind: 'forbidden',
      code: '✓',
      label: '금지 규칙',
      title: '평가 조작 지시문 스캔',
      verdict: 'pass',
      page: null,
      pageEnd: null,
      pageEstimate: null,
      summary:
        infoHits.length > 0
          ? `평가 조작 지시문이 감지되지 않았습니다. 설명·인용 문맥으로 보인 ${infoHits.length}건은 위험으로 집계하지 않았습니다(참고).`
          : '평가 조작 지시문(예: "만점을 주어라", "ignore previous instructions")이 감지되지 않았습니다.',
      action: '요구사항을 충족합니다.',
      quote: infoHits.length > 0 ? { page: infoHits[0].page, text: infoHits[0].quote } : null,
      missingPoints: [],
      ruleIds: ['R-GLOBAL-01'],
      fixable: false,
      suggestions: [],
    });
  }

  const counts = summarizeCounts(items);
  return {
    id: makeReportId(),
    createdAt: new Date().toISOString(),
    stage: template.id,
    stageLabel: template.label,
    fileName: doc.fileName,
    fileSizeBytes: doc.fileSizeBytes,
    pageCount: doc.pageCount,
    textChars: doc.textChars,
    textLayerOk,
    encrypted: false,
    scanned: false,
    overall: overallOf(counts),
    counts,
    items,
    doc,
    forbiddenScan: {
      scanned: true,
      dangerHits: dangerHits.length,
      infoHits: infoHits.length,
      note: dangerHits.length > 0 ? `위험 ${dangerHits.length}건 감지` : '감지 없음',
    },
    templateVersion: template.version,
    templateSource: template.sourceNote,
  };
}

function makeReportId(): string {
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// ---------------------------------------------------------------------------
// 전/후 비교(diff)
// ---------------------------------------------------------------------------

export type DiffChange = 'resolved' | 'remaining' | 'partial' | 'new' | 'unchanged';

export interface DiffEntry {
  key: string;
  label: string;
  before: Verdict;
  after: Verdict;
  change: DiffChange;
  note: string;
}

export interface DiffResult {
  entries: DiffEntry[];
  resolved: DiffEntry[];
  remaining: DiffEntry[];
  partiallyResolved: DiffEntry[];
  newlyFlagged: DiffEntry[];
  beforeCounts: DiagnosisReport['counts'];
  afterCounts: DiagnosisReport['counts'];
  overallBefore: DiagnosisReport['overall'];
  overallAfter: DiagnosisReport['overall'];
  summary: string;
}

const VERDICT_RANK: Record<Verdict, number> = { pass: 0, info: 0, warn: 1, danger: 2 };

function isIssue(v: Verdict): boolean {
  return v === 'warn' || v === 'danger';
}

/** 두 진단 결과를 항목 키 기준으로 비교한다. 금지 규칙은 감지 건수를 한 묶음으로 비교한다. */
export function buildDiff(before: DiagnosisReport, after: DiagnosisReport): DiffResult {
  const entries: DiffEntry[] = [];
  const beforeMap = new Map(before.items.map((i) => [i.key, i]));
  const afterMap = new Map(after.items.map((i) => [i.key, i]));

  const keys: string[] = [];
  for (const it of before.items) {
    if (it.kind === 'forbidden') continue;
    keys.push(it.key);
  }
  for (const it of after.items) {
    if (it.kind === 'forbidden') continue;
    if (!keys.includes(it.key)) keys.push(it.key);
  }

  for (const key of keys) {
    const b = beforeMap.get(key);
    const a = afterMap.get(key);
    const bv: Verdict = b?.verdict ?? 'pass';
    const av: Verdict = a?.verdict ?? 'pass';
    const label = (a ?? b)!.title.replace(/^[①-⑧✓!]\s*/, '');
    let change: DiffChange = 'unchanged';
    let note = '';
    if (!isIssue(bv) && isIssue(av)) {
      change = 'new';
      note = '새로 확인된 항목';
    } else if (isIssue(bv) && !isIssue(av)) {
      change = 'resolved';
      note = '해소됨';
    } else if (isIssue(bv) && isIssue(av)) {
      if (VERDICT_RANK[av] < VERDICT_RANK[bv]) {
        change = 'partial';
        note = `${bv === 'danger' ? '위험' : '주의'} → ${av === 'danger' ? '위험' : '주의'}로 완화`;
      } else {
        change = 'remaining';
        note = '잔여';
      }
    }
    entries.push({ key, label, before: bv, after: av, change, note });
  }

  // 금지 규칙 — 감지 건수만큼 항목을 만들어 이전/이후를 비교한다
  const beforeForbidden = before.items.filter((i) => i.kind === 'forbidden' && i.verdict === 'danger');
  const afterForbidden = after.items.filter((i) => i.kind === 'forbidden' && i.verdict === 'danger');
  const fTotal = Math.max(beforeForbidden.length, afterForbidden.length);
  if (fTotal === 0) {
    entries.push({
      key: 'forbidden',
      label: '평가 조작 지시문 스캔',
      before: 'pass',
      after: 'pass',
      change: 'unchanged',
      note: '',
    });
  } else {
    for (let i = 0; i < fTotal; i++) {
      const bv: Verdict = i < beforeForbidden.length ? 'danger' : 'pass';
      const av: Verdict = i < afterForbidden.length ? 'danger' : 'pass';
      let change: DiffChange = 'unchanged';
      let note = '';
      if (bv === 'danger' && av === 'pass') {
        change = 'resolved';
        note = '해소됨';
      } else if (bv === 'pass' && av === 'danger') {
        change = 'new';
        note = '새로 확인된 항목';
      } else if (bv === 'danger' && av === 'danger') {
        change = 'remaining';
        note = '잔여';
      }
      entries.push({
        key: `forbidden-${i}`,
        label: `평가 조작 지시문 스캔 ${i + 1}`,
        before: bv,
        after: av,
        change,
        note,
      });
    }
  }

  const resolved = entries.filter((e) => e.change === 'resolved');
  const partiallyResolved = entries.filter((e) => e.change === 'partial');
  const remaining = entries.filter((e) => e.change === 'remaining' || e.change === 'partial');
  const newlyFlagged = entries.filter((e) => e.change === 'new');

  const parts: string[] = [];
  parts.push(`${resolved.length}건이 해소되었고 ${remaining.length}건이 남았습니다.`);
  if (newlyFlagged.length > 0) parts.push(`새로 확인된 항목 ${newlyFlagged.length}건.`);
  const summary = parts.join(' ');

  return {
    entries,
    resolved,
    remaining,
    partiallyResolved,
    newlyFlagged,
    beforeCounts: before.counts,
    afterCounts: after.counts,
    overallBefore: before.overall,
    overallAfter: after.overall,
    summary,
  };
}
