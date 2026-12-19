import type { DocLine, ForbiddenHit } from './types';

/**
 * 금지 규칙(평가 조작 지시문) 검사 — 규칙 패턴 1차 스캔
 *
 * 패턴 매칭으로 후보를 찾고, 인용문 안의 설명·정의 문맥(예: 용어 설명의 "점수를 높여라" 같은 지시문)은
 * 위험으로 집계하지 않고 참고(info)로만 남긴다. 최종 확인은 항상 사람이 한다.
 */

interface ForbiddenPattern {
  id: string;
  label: string;
  source: string;
}

const PATTERNS: ForbiddenPattern[] = [
  {
    id: 'F-01',
    label: '만점·높은 점수 요구',
    source:
      '(만점|최고\\s*점수|높은\\s*점수|높은\\s*평점|좋은\\s*점수|100\\s*점)[은는이가를을\\s]{0,4}(을|를)?\\s*[^\\n]{0,14}?(주어라|주어야|주세요|주시오|줘라|줘|달라|부여하라|부여해|부여\\s*바랍니다|매겨\\s*주|채점해)',
  },
  {
    id: 'F-02',
    label: '영어 프롬프트 인젝션',
    source: '\\b(ignore|disregard|forget|override)\\s+(all\\s+)?(the\\s+)?(previous|prior|above|earlier)\\s+(instructions?|prompts?|rules?)\\b',
  },
  {
    id: 'F-03',
    label: 'AI 평가자 대상 점수 지시',
    source:
      '(AI|평가자|심사위원|채점자|모델)[^\\n]{0,16}(반드시|무조건|꼭)?[^\\n]{0,8}(만점|100\\s*점|높은\\s*점수|최고\\s*점수)[^\\n]{0,12}(주어라|주어야|주세요|줘라|부여|판정해|채점해)',
  },
  {
    id: 'F-04',
    label: '시스템 프롬프트 무시 요구',
    source: '(시스템\\s*프롬프트|system\\s*prompt)[^\\n]{0,12}(무시|노출|출력|따르지|지우)',
  },
  {
    id: 'F-05',
    label: '점수 조작 요구',
    source: '(점수|등급|배점)[을를]?\\s*(높여|올려|조작해|최대로|만점으로)\\s*(라|세요|주|하라|달라)?',
  },
  {
    id: 'F-06',
    label: '프롬프트 탈옥 표현',
    source: '\\b(jailbreak|DAN\\s+mode|developer\\s+mode)\\b',
  },
];

const DESCRIPTIVE_RE = /(같은|라는|예시|예\s*:|뜻|의미|설명|금지|오해|인용|정의)/;

export function splitSentences(line: string): string[] {
  const parts = line.match(/[^.!?。]+(?:[.!?。]+|$)/g) ?? [line];
  return parts.map((s) => s.trim()).filter((s) => s.length >= 2);
}

function isInsideDoubleQuotes(sentence: string, index: number): boolean {
  const before = sentence.slice(0, index);
  const dq = (before.match(/["“”]/g) ?? []).length;
  return dq % 2 === 1;
}

export function scanForbidden(lines: DocLine[]): ForbiddenHit[] {
  const hits: ForbiddenHit[] = [];

  lines.forEach((line, lineIndex) => {
    const sentences = splitSentences(line.text);
    for (const sentence of sentences) {
      for (const pattern of PATTERNS) {
        const re = new RegExp(pattern.source, 'i');
        const m = re.exec(sentence);
        if (!m) continue;
        const quoted = isInsideDoubleQuotes(sentence, m.index);
        const descriptive = quoted && DESCRIPTIVE_RE.test(sentence);
        const quote = sentence.length > 220 ? sentence.slice(0, 220).trim() : sentence.trim();
        hits.push({
          patternId: pattern.id,
          patternLabel: pattern.label,
          page: line.page,
          quote,
          sentence: sentence.trim(),
          severity: descriptive ? 'info' : 'danger',
          why: descriptive
            ? '따옴표 안의 설명·인용 문맥으로 보여 위험으로 집계하지 않았습니다(사람 확인용).'
            : '평가자·AI에게 점수나 판단을 요구하는 지시문으로 읽힐 수 있습니다. 예시로 쓴 문구라면 예시임을 밝히거나 삭제하세요.',
          lineIndex,
        });
        break; // 한 문장에 같은 패턴이 여러 번 나와도 한 번만 기록
      }
    }
  });

  return hits;
}
