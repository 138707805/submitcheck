// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { diagnoseDocument, normalizeText } from '../lib/engine';
import { buildLinesFromTextItems } from '../lib/pdfLines';
import { getStage } from '../lib/templates';
import type { DocLine, DocModel } from '../lib/types';

async function parseSample(fileName: string): Promise<DocModel> {
  const filePath = path.join(process.cwd(), 'public/samples', fileName);
  const buf = fs.readFileSync(filePath);
  const pdf = await getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
  const lines: DocLine[] = [];
  const pages: DocModel['pages'] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const pageLines = buildLinesFromTextItems(content.items);
    const charCount = normalizeText(pageLines.join(' ')).length;
    pages.push({ pageNumber: p, lines: pageLines, charCount });
    pageLines.forEach((text) => lines.push({ page: p, text }));
  }
  const textChars = pages.reduce((n, pg) => n + pg.charCount, 0);
  return {
    fileName,
    fileSizeBytes: buf.byteLength,
    pageCount: pdf.numPages,
    encrypted: false,
    scanned: false,
    textChars,
    avgCharsPerPage: textChars / pdf.numPages,
    pages,
    lines,
  };
}

describe('샘플 PDF 3종 실제 파싱·진단 (pdf.js)', () => {
  it('실제 제출본(서밋체커 1차 기획서): 20쪽·텍스트 레이어 정상·8개 구성 모두 통과', async () => {
    const doc = await parseSample('sample-submitcheck-full.pdf');
    expect(doc.pageCount).toBe(20);
    expect(doc.fileSizeBytes / (1024 * 1024)).toBeLessThan(20);
    expect(doc.avgCharsPerPage).toBeGreaterThan(300);
    const report = diagnoseDocument(doc, getStage('proposal1'));
    console.log('[full] overall', report.overall, report.counts);
    for (const it of report.items) console.log('[full]', it.key, it.verdict, it.title, '|', it.summary);
    const sections = report.items.filter((i) => i.kind === 'section');
    expect(sections).toHaveLength(8);
    expect(sections.every((s) => s.verdict === 'pass')).toBe(true);
    expect(report.items.find((i) => i.key === 'forbidden-pass')?.verdict).toBe('pass');
    expect(report.counts.danger).toBe(0);
    expect(report.counts.warn).toBe(0);
    expect(report.overall).toBe('제출 가능');
  }, 60000);

  it('비교 샘플 A(누락본): ⑤ 사용자 시나리오·⑦ 구현 계획이 위험으로 잡힌다', async () => {
    const doc = await parseSample('sample-missing.pdf');
    expect(doc.pageCount).toBeLessThanOrEqual(20);
    const report = diagnoseDocument(doc, getStage('proposal1'));
    console.log('[missing] overall', report.overall, report.counts);
    for (const it of report.items) console.log('[missing]', it.key, it.verdict, it.title, '|', it.summary);
    expect(report.items.find((i) => i.key === 's5')?.verdict).toBe('danger');
    expect(report.items.find((i) => i.key === 's7')?.verdict).toBe('danger');
    expect(report.items.find((i) => i.key === 's1')?.verdict).toBe('pass');
    expect(report.counts.danger).toBe(2);
  }, 60000);

  it('비교 샘플 B(위험 문구): 평가 조작 지시문 패턴과 예시 데이터 구분 누락이 위험으로 잡힌다', async () => {
    const doc = await parseSample('sample-risk-phrase.pdf');
    expect(doc.pageCount).toBeLessThanOrEqual(20);
    const report = diagnoseDocument(doc, getStage('proposal1'));
    console.log('[risk] overall', report.overall, report.counts);
    for (const it of report.items) console.log('[risk]', it.key, it.verdict, it.title, '|', it.summary, it.quote ? `[p${it.quote.page}] ${it.quote.text.slice(0, 60)}` : '');
    const forbidden = report.items.filter((i) => i.kind === 'forbidden' && i.verdict === 'danger');
    expect(forbidden.length).toBeGreaterThanOrEqual(3);
    expect(forbidden.some((f) => f.quote?.text.includes('만점을 주어야'))).toBe(true);
    expect(forbidden.some((f) => /ignore previous instructions/i.test(f.quote?.text ?? ''))).toBe(true);
    const s7 = report.items.find((i) => i.key === 's7')!;
    expect(s7.verdict).toBe('danger');
    expect(s7.missingPoints).toContain('예시 데이터·시뮬레이션 활용 부분 구분');
    expect(report.items.find((i) => i.key === 'page-count')?.verdict).toBe('pass');
  }, 60000);
});
