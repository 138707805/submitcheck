export type Verdict = 'pass' | 'warn' | 'danger' | 'info';
export type StageId = 'proposal1' | 'design2' | 'slides4';

export interface DocLine {
  page: number;
  text: string;
}

export interface DocPage {
  pageNumber: number;
  lines: string[];
  charCount: number;
}

export interface DocModel {
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  encrypted: boolean;
  scanned: boolean;
  textChars: number;
  avgCharsPerPage: number;
  pages: DocPage[];
  lines: DocLine[];
}

export interface ForbiddenHit {
  patternId: string;
  patternLabel: string;
  page: number;
  quote: string;
  sentence: string;
  severity: 'danger' | 'info';
  why: string;
  lineIndex: number;
}

export interface DetailSpec {
  id: string;
  label: string;
  /** normalizeText() 결과(공백 제거·소문자)에 대해 모두 만족해야 하는 정규식 문자열 */
  patterns: string[];
  severity: 'danger' | 'warn';
  ruleId: string;
  missingMessage: string;
  suggestionTable: string;
  suggestionParagraph: string;
}

export interface ItemSpec {
  id: string;
  number: string;
  title: string;
  synonyms: string[];
  ruleId: string;
  expectedIndex: number;
  details: DetailSpec[];
  minPageEstimate: number;
}

export interface StageTemplate {
  id: StageId;
  label: string;
  shortLabel: string;
  maxPages: number;
  maxMB: number;
  version: string;
  sourceNote: string;
  items: ItemSpec[];
}

export type FixAction =
  | { type: 'append-section'; headingLine: string; text: string }
  | { type: 'append-to-section'; itemId: string; text: string }
  | { type: 'remove-sentence'; sentence: string }
  | { type: 'replace-sentence'; sentence: string; replacement: string };

export type SuggestionId = 'A' | 'B' | 'C' | 'AI';

export interface Suggestion {
  id: SuggestionId;
  label: string;
  description: string;
  /** 붙여넣기용 예시 문안 (C는 빈 문자열) */
  text: string;
  apply?: FixAction;
}

export interface DetailResult {
  id: string;
  label: string;
  ok: boolean;
  severity: 'danger' | 'warn';
}

export interface ReportItem {
  key: string;
  kind: 'section' | 'meta' | 'forbidden' | 'scan';
  code?: string;
  label: string;
  title: string;
  verdict: Verdict;
  page: number | null;
  pageEnd: number | null;
  pageEstimate: number | null;
  summary: string;
  action: string;
  quote: { page: number; text: string } | null;
  missingPoints: string[];
  ruleIds: string[];
  fixable: boolean;
  suggestions: Suggestion[];
  detailResults?: DetailResult[];
  badge?: string;
  /** 직접 수정(C) 시 반영 대상을 알기 위한 참고 정보 */
  itemId?: string;
  headingLine?: string;
  missing?: boolean;
}

export interface ForbiddenScanSummary {
  scanned: boolean;
  dangerHits: number;
  infoHits: number;
  note: string;
}

export interface DiagnosisReport {
  id: string;
  createdAt: string;
  stage: StageId;
  stageLabel: string;
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  textChars: number;
  textLayerOk: boolean;
  encrypted: boolean;
  scanned: boolean;
  overall: '제출 가능' | '보완 필요';
  counts: { pass: number; warn: number; danger: number; total: number };
  items: ReportItem[];
  doc: DocModel;
  forbiddenScan: ForbiddenScanSummary;
  templateVersion: string;
  templateSource: string;
}

export interface ParsedPdfResult {
  doc: DocModel;
  error?: string;
}
