import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { normalizeText } from './engine';
import { buildLinesFromTextItems } from './pdfLines';
import type { DocLine, DocModel, DocPage } from './types';

export { buildLinesFromTextItems };

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

function emptyDoc(fileName: string, fileSizeBytes: number, encrypted: boolean): DocModel {
  return {
    fileName,
    fileSizeBytes,
    pageCount: 0,
    encrypted,
    scanned: false,
    textChars: 0,
    avgCharsPerPage: 0,
    pages: [],
    lines: [],
  };
}

/** 브라우저에서 사용자가 올린 PDF 파일을 pdf.js로 실제 파싱한다. */
export async function parsePdfFile(file: File): Promise<DocModel> {
  if (file.size === 0) throw new Error('빈 파일입니다. PDF 파일을 선택해 주세요.');
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.pdf') && file.type !== 'application/pdf') {
    throw new Error('PDF 파일만 진단할 수 있습니다. (.pdf)');
  }
  const buffer = await file.arrayBuffer();
  return parsePdfBuffer(buffer, file.name, file.size);
}

export async function parsePdfBuffer(buffer: ArrayBuffer, fileName: string, fileSizeBytes: number): Promise<DocModel> {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  let pdf: Awaited<typeof task.promise>;
  try {
    pdf = await task.promise;
  } catch (e) {
    const err = e as { name?: string; message?: string };
    if (err?.name === 'PasswordException') {
      return emptyDoc(fileName, fileSizeBytes, true);
    }
    if (err?.name === 'InvalidPDFException') {
      throw new Error('PDF를 열 수 없습니다. 손상되었거나 PDF가 아닌 파일입니다.');
    }
    throw new Error(`PDF를 읽지 못했습니다. ${err?.message ?? ''}`.trim());
  }

  try {
    const pageCount = pdf.numPages;
    const pages: DocPage[] = [];
    const lines: DocLine[] = [];
    for (let p = 1; p <= pageCount; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const pageLines = buildLinesFromTextItems(content.items);
      const charCount = normalizeText(pageLines.join(' ')).length;
      pages.push({ pageNumber: p, lines: pageLines, charCount });
      for (const text of pageLines) lines.push({ page: p, text });
    }
    const textChars = pages.reduce((n, pg) => n + pg.charCount, 0);
    const avgCharsPerPage = pageCount > 0 ? textChars / pageCount : 0;
    const thinPages = pages.filter((pg) => pg.charCount < 25).length;
    const scanned =
      pageCount > 0 &&
      (textChars === 0 || avgCharsPerPage < 60 || (pageCount >= 3 && thinPages / pageCount >= 0.7));
    return {
      fileName,
      fileSizeBytes,
      pageCount,
      encrypted: false,
      scanned,
      textChars,
      avgCharsPerPage,
      pages,
      lines,
    };
  } finally {
    try {
      await task.destroy();
    } catch {
      /* ignore */
    }
  }
}
