export interface SampleDef {
  id: 'full' | 'missing' | 'risk';
  title: string;
  badge: string;
  description: string;
  url: string;
  fileName: string;
  expectation: string;
}

/**
 * 원클릭 체험용 샘플 PDF 3종 — 모두 실제 PDF 파일을 pdf.js로 파싱해 규칙 엔진이 진단한다.
 * (앱 코드가 아니라 실제 배포된 샘플 PDF를 그대로 불러온다)
 */
export const SAMPLES: SampleDef[] = [
  {
    id: 'full',
    title: '서밋체커 실제 기획서',
    badge: '정상 예시 · 20쪽 · 4.7MB',
    description: '이 서비스의 실제 1차 기획서 제출본입니다. 규칙 검사·원문 인용·금지 규칙 스캔을 그대로 체험합니다.',
    url: '/samples/sample-submitcheck-full.pdf',
    fileName: '서밋체커_1차기획서_제출본.pdf',
    expectation: '필수 구성 8/8 · 제출 가능 예상',
  },
  {
    id: 'missing',
    title: '비교 샘플 A · 일부 구성 누락',
    badge: '누락 예시',
    description: '5장 사용자 시나리오와 7장 구현 계획이 빠진 비교용 샘플입니다. 필수 구성 누락과 보완 흐름을 체험합니다.',
    url: '/samples/sample-missing.pdf',
    fileName: '비교샘플A_구성누락.pdf',
    expectation: '위험 2건 예상 (⑤·⑦ 누락)',
  },
  {
    id: 'risk',
    title: '비교 샘플 B · 위험 문구 포함',
    badge: '위험 문구 예시',
    description: '평가 조작 지시문으로 읽힐 수 있는 문구와 예시 데이터 구분 누락이 들어 있는 비교용 샘플입니다.',
    url: '/samples/sample-risk-phrase.pdf',
    fileName: '비교샘플B_위험문구포함.pdf',
    expectation: '위험 · 평가 조작 지시문 의심 문구 + 세부 요구 누락',
  },
];

export async function loadSampleFile(sample: SampleDef): Promise<File> {
  const res = await fetch(sample.url);
  if (!res.ok) throw new Error(`샘플 PDF를 불러오지 못했습니다. (HTTP ${res.status})`);
  const blob = await res.blob();
  return new File([blob], sample.fileName, { type: 'application/pdf' });
}
