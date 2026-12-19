/**
 * pdf.js 텍스트 아이템 → 줄 재구성 (순수 함수, pdfjs 의존 없음)
 *
 * pdf.js 텍스트 아이템을 y좌표 기준으로 줄 단위로 재구성한다.
 * (PDF 내용 스트림 순서가 페이지 읽기 순서와 다를 수 있어 좌표 정렬이 필요하다)
 */
export interface RawTextItem {
  str: string;
  width?: number;
  height?: number;
  transform?: number[];
}

export function buildLinesFromTextItems(items: unknown[]): string[] {
  const raws: { str: string; x: number; y: number; w: number; h: number }[] = [];
  for (const it of items as RawTextItem[]) {
    if (!it || typeof it.str !== 'string' || !it.str.trim()) continue;
    const tr = it.transform;
    if (!tr || tr.length < 6) continue;
    const h = Math.abs(tr[3]) || it.height || 10;
    raws.push({ str: it.str, x: tr[4], y: tr[5], w: it.width ?? 0, h });
  }
  if (raws.length === 0) return [];
  raws.sort((a, b) => b.y - a.y || a.x - b.x);
  const grouped: { y: number; items: typeof raws }[] = [];
  for (const r of raws) {
    const last = grouped[grouped.length - 1];
    const tol = Math.max(2, Math.min(4, r.h * 0.4));
    if (last && Math.abs(last.y - r.y) <= tol) last.items.push(r);
    else grouped.push({ y: r.y, items: [r] });
  }
  const lines: string[] = [];
  for (const g of grouped) {
    g.items.sort((a, b) => a.x - b.x);
    let s = '';
    let prevEnd = Number.NEGATIVE_INFINITY;
    for (const it of g.items) {
      const gap = it.x - prevEnd;
      if (s && gap > Math.max(1.4, it.h * 0.2)) s += ' ';
      s += it.str;
      prevEnd = it.x + it.w;
    }
    const cleaned = s.replace(/\s+/g, ' ').trim();
    if (cleaned) lines.push(cleaned);
  }
  return lines;
}
