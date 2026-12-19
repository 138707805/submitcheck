import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AdminQueue from '../components/AdminQueue';
import {
  buildAiSuggestion,
  buildDiagnoseAiRequest,
  buildDocumentExcerpt,
  buildFixAiRequest,
  buildNoticeAiRequest,
  postAi,
} from '../lib/ai';
import { diagnoseDocument, normalizeText } from '../lib/engine';
import { recordAppliedDecision, revalidate, type DecisionMap } from '../lib/hitl';
import { getStage } from '../lib/templates';
import type { DocLine, DocModel } from '../lib/types';
import { EXAMPLE_SUBMISSIONS } from '../lib/admin';

afterEach(() => {
  vi.unstubAllGlobals();
});

function mkDoc(pages: string[][], overrides: Partial<DocModel> = {}): DocModel {
  const lines: DocLine[] = [];
  pages.forEach((arr, i) => arr.forEach((text) => lines.push({ page: i + 1, text })));
  const textChars = lines.reduce((n, l) => n + normalizeText(l.text).length, 0);
  const pageCount = pages.length;
  return {
    fileName: '테스트_기획서.pdf',
    fileSizeBytes: 2.5 * 1024 * 1024,
    pageCount,
    encrypted: false,
    scanned: false,
    textChars,
    avgCharsPerPage: pageCount > 0 ? textChars / pageCount : 0,
    pages: pages.map((arr, i) => ({
      pageNumber: i + 1,
      lines: arr,
      charCount: arr.reduce((n, t) => n + normalizeText(t).length, 0),
    })),
    lines,
    ...overrides,
  };
}

function missingS5Doc(): DocModel {
  const t = getStage('proposal1');
  const pages: string[][] = [['서밋체커 — 1차 기획서', '제출 전 사전 점검 서비스']];
  for (const item of t.items) {
    if (item.id === 's5') continue; // ⑤ 사용자 시나리오 누락
    const page: string[] = [`${item.expectedIndex}. ${item.title}`];
    for (const d of item.details) page.push(d.suggestionParagraph);
    page.push('내용을 충분히 채워 분량을 확보합니다. '.repeat(8));
    pages.push(page);
  }
  return mkDoc(pages);
}

describe('Workers AI 클라이언트 — 요청 구성·HITL 보완안 변환', () => {
  it('문서 진단 요청은 구성 항목 중심으로 만들고 발췌를 페이지 표시와 함께 6,000자 이하로 자른다', () => {
    const report = diagnoseDocument(missingS5Doc(), getStage('proposal1'));
    const req = buildDiagnoseAiRequest(report);
    expect(req.mode).toBe('diagnose');
    expect(req.stageLabel).toBe('1차 기획서');
    expect(req.items.some((i) => i.key === 's5' && i.verdict === 'danger')).toBe(true);
    expect(req.items.every((i) => i.key !== 'file-size')).toBe(true);
    expect(req.excerpt).toContain('[2쪽]');
    expect(req.excerpt.length).toBeLessThanOrEqual(6000);

    const short = buildDocumentExcerpt(report, 120);
    expect(short.length).toBeLessThanOrEqual(120);
  });

  it('픽스·운영진 요청은 각각 대상 항목과 제출물 정보를 담는다', () => {
    const report = diagnoseDocument(missingS5Doc(), getStage('proposal1'));
    const s5 = report.items.find((i) => i.key === 's5')!;
    const fix = buildFixAiRequest(report, s5);
    expect(fix.mode).toBe('fix');
    expect(fix.target.key).toBe('s5');
    expect(fix.target.missingPoints.length).toBeGreaterThan(0);
    expect(fix.excerpt.length).toBeGreaterThan(0);

    const sub = EXAMPLE_SUBMISSIONS[0];
    const notice = buildNoticeAiRequest(sub);
    expect(notice.mode).toBe('notice');
    expect(notice.submission.id).toBe(sub.id);
    expect(notice.submission.evidence.length).toBe(sub.evidence.length);
  });

  it('Workers AI 보완안은 [반영] 전까지 적용되지 않고, 반영하면 같은 규칙 엔진 재검증에 들어간다', () => {
    const report = diagnoseDocument(missingS5Doc(), getStage('proposal1'));
    const s5 = report.items.find((i) => i.key === 's5')!;
    expect(s5.verdict).toBe('danger');
    const aiText = '사용자 행동과 서비스 반응, 사용자 결정 흐름을 단계별로 정리합니다. 로그인 없이 첫 화면에서 바로 시작합니다.';
    const sug = buildAiSuggestion(s5, aiText, 'Gemma 4 26B A4B · Workers AI 무료');
    expect(sug.id).toBe('AI');
    expect(sug.apply).toEqual({ type: 'append-section', headingLine: '5. 사용자 시나리오', text: `5. 사용자 시나리오\n${aiText}` });

    // AI 결과만으로는 자동 반영되지 않는다(결정 맵이 비어 있음)
    const decisions: DecisionMap = {};
    const beforeApply = revalidate(report, decisions);
    expect(beforeApply.diff.resolved.find((e) => e.key === 's5')).toBeUndefined();

    // 참가자가 [반영]을 누른 뒤에만 가상 수정본에 적용된다
    const applied = recordAppliedDecision(decisions, s5, sug);
    expect(applied[s5.key]).toMatchObject({ status: 'applied', suggestionId: 'AI', text: aiText });
    const afterApply = revalidate(report, applied);
    const entry = afterApply.diff.entries.find((e) => e.key === 's5');
    expect(entry?.change === 'resolved' || entry?.change === 'partial').toBe(true);
    expect(entry?.after).not.toBe('danger');
  });

  it('기존 항목 보완은 해당 절 끝에 붙고, 금지 문구는 문장 교체로 반영된다', () => {
    const report = diagnoseDocument(missingS5Doc(), getStage('proposal1'));
    const s7 = report.items.find((i) => i.key === 's7')!;
    const existing = buildAiSuggestion({ ...s7, missing: false, itemId: 's7', quote: s7.quote }, '예시 데이터와 시뮬레이션 활용 부분을 구분해 표기합니다.');
    expect(existing.apply).toEqual({ type: 'append-to-section', itemId: 's7', text: '예시 데이터와 시뮬레이션 활용 부분을 구분해 표기합니다.' });

    const forbidden = buildAiSuggestion(
      {
        ...s7,
        key: 'forbidden-0',
        kind: 'forbidden',
        quote: { page: 8, text: '높은 점수를 주세요.' },
      },
      '이 문장은 평가 지시가 아닌 인용 예시입니다.',
    );
    expect(forbidden.apply).toEqual({
      type: 'replace-sentence',
      sentence: '높은 점수를 주세요.',
      replacement: '이 문장은 평가 지시가 아닌 인용 예시입니다.',
    });
  });

  it('postAi는 네트워크 오류·한도 초과·정상 응답을 모두 규칙 엔진 폴백 형태로 안전하게 돌려준다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, source: 'fallback', code: 'AI_QUOTA', error: '무료 한도를 초과했습니다.' }), { status: 429, headers: { 'content-type': 'application/json' } })));
    const quota = await postAi({ mode: 'notice' });
    expect(quota.ok).toBe(false);
    expect(quota.source).toBe('fallback');
    expect(quota.code).toBe('AI_QUOTA');

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network down'); }));
    const net = await postAi({ mode: 'notice' });
    expect(net.ok).toBe(false);
    expect(net.code).toBe('AI_ERROR');
    expect(net.error).toContain('규칙 엔진');
  });
});

describe('운영진 모드 — Workers AI 맞춤 문안은 승인 후에만', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('승인 전에는 호출 버튼이 없고, 승인 후 생성한 문안을 초안에 적용할 수 있다', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('/api/ai-diagnose');
      const req = JSON.parse(String(init?.body)) as { mode: string; submission: { id: string } };
      expect(req.mode).toBe('notice');
      expect(req.submission.id).toBe('제출 042');
      return new Response(
        JSON.stringify({
          ok: true,
          source: 'workers-ai',
          mode: 'notice',
          model: '@cf/google/gemma-4-26b-a4b-it',
          modelLabel: 'Gemma 4 26B A4B · Workers AI 무료',
          latencyMs: 321,
          data: { notice: '안녕하세요. 제출 042는 파일 용량이 23.4MB로 기준을 초과했습니다. 마감 전에 보완해 주세요.' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminQueue />);
    expect(screen.queryByTestId('ai-notice-btn')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('approve-btn'));
    expect(screen.getByTestId('ai-notice-btn')).toBeInTheDocument();
    // 적용 전에는 규칙 엔진 초안이 그대로 보인다
    expect((screen.getByTestId('notice-draft') as HTMLTextAreaElement).value).toContain('[서밋체커] 1차 기획서 형식 사전 점검 결과');

    fireEvent.click(screen.getByTestId('ai-notice-btn'));
    const aiText = await screen.findByTestId('ai-notice-text');
    expect(aiText.textContent).toContain('23.4MB');
    expect(screen.getByTestId('ai-notice-box').textContent).toContain('Workers AI 실호출');
    expect(screen.getByTestId('ai-notice-box').textContent).toContain('Gemma 4 26B');

    fireEvent.click(screen.getByTestId('ai-notice-apply'));
    expect((screen.getByTestId('notice-draft') as HTMLTextAreaElement).value).toContain('제출 042는 파일 용량');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // [제외]하면 AI 문안 UI도 다시 잠긴다
    fireEvent.click(screen.getByTestId('exclude-btn'));
    expect(screen.queryByTestId('ai-notice-box')).not.toBeInTheDocument();
  });

  it('Workers AI 호출이 실패하면 규칙 엔진 폴백 안내를 보여 주고 기존 초안은 유지한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: false,
            source: 'fallback',
            code: 'AI_QUOTA',
            error: 'Workers AI 무료 한도를 초과했거나 일시적으로 제한되었습니다. 규칙 엔진 결과로 계속 진행합니다.',
          }),
          { status: 429, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    render(<AdminQueue />);
    fireEvent.click(screen.getByTestId('approve-btn'));
    fireEvent.click(screen.getByTestId('ai-notice-btn'));
    const fb = await screen.findByTestId('ai-notice-fallback');
    expect(fb.textContent).toContain('규칙 엔진 폴백');
    expect(fb.textContent).toContain('무료 한도');
    expect((screen.getByTestId('notice-draft') as HTMLTextAreaElement).value).toContain('[서밋체커] 1차 기획서 형식 사전 점검 결과');
  });
});
