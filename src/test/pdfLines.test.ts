import { describe, expect, it } from 'vitest';
import { buildLinesFromTextItems } from '../lib/pdfLines';

describe('pdf.js 텍스트 아이템 → 줄 재구성', () => {
  it('좌표(y·x) 순서로 정렬해 줄을 만들고 단어 사이 간격을 공백으로 살린다', () => {
    const items = [
      { str: '세 번째', transform: [1, 0, 0, 1, 40, 700], width: 30, height: 10 },
      { str: '첫 줄', transform: [1, 0, 0, 1, 40, 730], width: 40, height: 10 },
      { str: '이어서', transform: [1, 0, 0, 1, 85, 730], width: 30, height: 10 },
      { str: '둘째 줄', transform: [1, 0, 0, 1, 40, 715], width: 40, height: 10 },
    ];
    expect(buildLinesFromTextItems(items)).toEqual(['첫 줄 이어서', '둘째 줄', '세 번째']);
  });

  it('내용 스트림 순서가 뒤섞여 있어도 같은 줄을 하나로 합친다', () => {
    const items = [
      { str: '요약', transform: [1, 0, 0, 1, 88, 500], width: 20, height: 10 },
      { str: '제안', transform: [1, 0, 0, 1, 64, 500], width: 20, height: 10 },
      { str: '1.', transform: [1, 0, 0, 1, 40, 500], width: 10, height: 10 },
    ];
    expect(buildLinesFromTextItems(items)).toEqual(['1. 제안 요약']);
  });

  it('빈 입력과 좌표 없는 아이템은 무시한다', () => {
    expect(buildLinesFromTextItems([])).toEqual([]);
    expect(
      buildLinesFromTextItems([
        { str: '   ', transform: [1, 0, 0, 1, 10, 10], width: 5, height: 10 },
        { str: '좌표없음' },
        { str: '정상', transform: [1, 0, 0, 1, 10, 20], width: 20, height: 10 },
      ]),
    ).toEqual(['정상']);
  });
});
