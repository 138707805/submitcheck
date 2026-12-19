import type { StageId, StageTemplate } from './types';

/**
 * 대회 요강 템플릿 (결정론적 규칙 엔진용)
 *
 * - 1차 기획서: 공식 필수 구성 8개 항목 (2026. 12. 18. 17:58 KST 대회 페이지 조회 기준)
 * - 2차 UX·UI 설계서: 6개 항목
 * - 4차 발표자료: 6개 항목
 *
 * 문서 제목·소제목의 동의어 매칭과 세부 요구(예: "예시 데이터·시뮬레이션 구분") 키워드 검사는
 * 규칙 엔진이 실제로 수행한다. LLM 의미 진단은 이 체험판에서 "규칙+시뮬레이션 범위"로 표시한다.
 */

export const TEMPLATE_VERSION = 'v2026.12.18';
export const TEMPLATE_SOURCE =
  '월간 해커톤: HUMAN IN THE LOOP 공식 페이지 — 단계별 제출물·필수 구성 (2026. 12. 18. 17:58 KST 조회)';

const P1: StageTemplate = {
  id: 'proposal1',
  label: '1차 기획서',
  shortLabel: '1차 기획서 · 필수 구성 8개',
  maxPages: 20,
  maxMB: 20,
  version: TEMPLATE_VERSION,
  sourceNote: TEMPLATE_SOURCE,
  items: [
    {
      id: 's1',
      number: '①',
      title: '제안 요약',
      synonyms: ['제안요약', '서비스요약', '제안개요', '기획요약'],
      ruleId: 'R1-01',
      expectedIndex: 1,
      minPageEstimate: 0.5,
      details: [
        {
          id: 'd1a',
          label: '대상 사용자 정의',
          patterns: ['(사용자|참가자|운영진)'],
          severity: 'warn',
          ruleId: 'R1-02',
          missingMessage: '서비스를 사용할 대상을 명시하지 않았습니다.',
          suggestionTable:
            '| 구분 | 대상 사용자 |\n| --- | --- |\n| 대상 사용자 | 데이커 참가자(마감 직전 제출자), 대회 운영진(형식 검수 담당) |',
          suggestionParagraph:
            '이 서비스의 대상 사용자는 마감 직전 제출하는 참가자와 형식 검수를 담당하는 운영진입니다.',
        },
        {
          id: 'd1b',
          label: '핵심 기능 요약',
          patterns: ['핵심기능'],
          severity: 'warn',
          ruleId: 'R1-01',
          missingMessage: '한눈에 보는 핵심 기능 요약이 없습니다.',
          suggestionTable:
            '| 핵심 기능 | 내용 |\n| --- | --- |\n| 핵심 기능 1 | 기획서 PDF 사전 진단 |\n| 핵심 기능 2 | 프로토타입 URL 자동 검증 |\n| 핵심 기능 3 | Human-in-the-Loop 보완 제안과 운영진 검수 보조 |',
          suggestionParagraph:
            '핵심 기능은 기획서 사전 진단, 프로토타입 URL 검증, 보완 제안과 운영진 검수 보조 세 가지입니다.',
        },
      ],
    },
    {
      id: 's2',
      number: '②',
      title: '문제 정의 및 근거',
      synonyms: ['문제정의및근거', '문제정의'],
      ruleId: 'R1-03',
      expectedIndex: 2,
      minPageEstimate: 0.5,
      details: [
        {
          id: 'd2a',
          label: '문제 정의 서술',
          patterns: ['문제정의', '(참가자|운영진|사용자|마감)'],
          severity: 'warn',
          ruleId: 'R1-03',
          missingMessage: '해결하려는 문제를 한 문장으로 정의한 내용이 부족합니다.',
          suggestionTable:
            '| 구분 | 내용 |\n| --- | --- |\n| 문제 정의 | 마감 직전 참가자의 형식·규정 누락과 운영진의 수기 검수 부담 |',
          suggestionParagraph:
            '문제 정의: 마감 직전 참가자는 제출물의 형식·규정 누락을 스스로 확인할 도구가 없고, 운영진은 수기로 검수해야 합니다.',
        },
        {
          id: 'd2b',
          label: '공식 근거·수치 제시',
          patterns: ['(공식|통계|커뮤니티|근거)', '\\d'],
          severity: 'warn',
          ruleId: 'R1-04',
          missingMessage: '문제의 크기를 뒷받침하는 공식 근거·수치가 없습니다.',
          suggestionTable:
            '| 근거 | 내용 |\n| --- | --- |\n| 공식 | 대회 페이지 기준 PDF 20쪽·20MB 이내, 필수 구성 8개 항목 (공식 요강) |',
          suggestionParagraph:
            '공식 요강은 PDF 20쪽·20MB 이내와 필수 구성 8개 항목을 요구하며, 2026년 12월 18일 기준 156건이 제출되었습니다.',
        },
      ],
    },
    {
      id: 's3',
      number: '③',
      title: '핵심 기능',
      synonyms: ['핵심기능', '주요기능'],
      ruleId: 'R1-05',
      expectedIndex: 3,
      minPageEstimate: 0.5,
      details: [
        {
          id: 'd3a',
          label: '기능별 입력·처리·결과 서술',
          patterns: ['입력', '처리', '결과'],
          severity: 'warn',
          ruleId: 'R1-05',
          missingMessage: "기능별 '입력·처리·결과' 중 일부가 서술되지 않았습니다.",
          suggestionTable:
            '| 구분 | 내용 |\n| --- | --- |\n| 입력 | 기획서 PDF·프로토타입 URL |\n| 처리 | 규칙 검사와 근거 대조 |\n| 결과 | 판정 카드와 원문 인용 |',
          suggestionParagraph:
            '각 기능은 입력, 처리, 결과 순서로 서술합니다. 입력은 PDF와 URL, 처리는 규칙 검사, 결과는 판정 카드와 원문 인용입니다.',
        },
        {
          id: 'd3b',
          label: 'AI 활용 부분 구분',
          patterns: ['AI', '(활용|역할|기능)'],
          severity: 'warn',
          ruleId: 'R1-06',
          missingMessage: '핵심 기능 중 AI가 맡는 부분이 구분되어 있지 않습니다.',
          suggestionTable:
            '| 구분 | 내용 |\n| --- | --- |\n| AI 활용 | 의미 진단 보조, 최종 판단은 사람 |',
          suggestionParagraph:
            'AI는 의미 진단을 보조하는 역할로 활용하며, 최종 판단은 사람이 합니다.',
        },
      ],
    },
    {
      id: 's4',
      number: '④',
      title: 'AI 활용 계획',
      synonyms: ['AI활용계획', 'AI활용'],
      ruleId: 'R1-08',
      expectedIndex: 4,
      minPageEstimate: 0.5,
      details: [
        {
          id: 'd4a',
          label: 'AI의 역할 정의',
          patterns: ['AI', '역할'],
          severity: 'warn',
          ruleId: 'R1-08',
          missingMessage: "요강이 요구하는 'AI의 역할'이 명시되지 않았습니다.",
          suggestionTable:
            '| 구분 | 내용 |\n| --- | --- |\n| AI의 역할 | 원문 인용을 붙인 참고 판정과 보완 초안 제시 |',
          suggestionParagraph:
            'AI의 역할은 원문 인용을 붙인 참고 판정과 보완 초안 제시이며, 최종 결정은 사람이 합니다.',
        },
        {
          id: 'd4b',
          label: '활용 정보·도구 명시',
          patterns: ['(도구|API|모델|정보)'],
          severity: 'warn',
          ruleId: 'R1-09',
          missingMessage: "요강이 요구하는 '활용할 정보·도구'가 명시되지 않았습니다.",
          suggestionTable:
            '| 구분 | 내용 |\n| --- | --- |\n| 활용 정보·도구 | PDF 발췌 텍스트, LLM API 1종 |',
          suggestionParagraph:
            'AI는 PDF 발췌 텍스트와 LLM API 1종을 활용 정보·도구로 사용합니다.',
        },
        {
          id: 'd4c',
          label: '결과 확인 방법',
          patterns: ['(확인|검증)'],
          severity: 'warn',
          ruleId: 'R1-10',
          missingMessage: "요강이 요구하는 '결과 확인 방법'이 명시되지 않았습니다.",
          suggestionTable:
            '| 구분 | 내용 |\n| --- | --- |\n| 결과 확인 방법 | 인용 원문 대조와 사람 검토로 확인 |',
          suggestionParagraph:
            'AI 결과는 인용 원문 대조와 사람의 검토로 확인합니다.',
        },
      ],
    },
    {
      id: 's5',
      number: '⑤',
      title: '사용자 시나리오',
      synonyms: ['사용자시나리오', '이용시나리오', '사용시나리오', '유저시나리오'],
      ruleId: 'R1-11',
      expectedIndex: 5,
      minPageEstimate: 0.5,
      details: [
        {
          id: 'd5a',
          label: '사용자 행동·서비스 반응 흐름',
          patterns: ['(행동|시나리오)', '(반응|결정|결과)'],
          severity: 'warn',
          ruleId: 'R1-11',
          missingMessage: '사용자 행동과 서비스 반응이 이어지는 흐름이 부족합니다.',
          suggestionTable:
            '| 단계 | 사용자 행동 | 서비스 반응 | 사용자 결정 |\n| --- | --- | --- | --- |\n| 1 | PDF 업로드 | 규칙 검사 결과 표시 | 결과 확인 |\n| 2 | 보완안 선택 | 전/후 비교 표시 | 반영 결정 |',
          suggestionParagraph:
            '사용자 행동으로 PDF를 올리면 서비스 반응으로 판정 카드를 보여 주고, 사용자 결정으로 보완안을 선택합니다.',
        },
        {
          id: 'd5b',
          label: '로그인 없는 체험 흐름',
          patterns: ['로그인'],
          severity: 'warn',
          ruleId: 'R1-12',
          missingMessage: '로그인 없이 시작하는 흐름이 드러나지 않습니다.',
          suggestionTable:
            '| 구분 | 내용 |\n| --- | --- |\n| 시작 | 로그인 없이 첫 화면에서 바로 진단 시작 |',
          suggestionParagraph:
            '로그인 없이 첫 화면에서 바로 PDF를 올려 진단을 시작합니다.',
        },
      ],
    },
    {
      id: 's6',
      number: '⑥',
      title: 'UX/UI 설계 방향',
      synonyms: ['UX/UI설계방향', 'UX/UI설계', 'UI/UX설계', 'UX설계'],
      ruleId: 'R1-13',
      expectedIndex: 6,
      minPageEstimate: 0.5,
      details: [
        {
          id: 'd6a',
          label: '설계 원칙 제시',
          patterns: ['원칙'],
          severity: 'warn',
          ruleId: 'R1-13',
          missingMessage: '화면 설계의 원칙이 제시되지 않았습니다.',
          suggestionTable:
            '| 구분 | 내용 |\n| --- | --- |\n| 설계 원칙 | 결론 먼저, 근거 우선, 색과 문구 병행 |',
          suggestionParagraph:
            '설계 원칙은 결론 먼저, 근거 우선, 색과 문구를 함께 쓰는 것입니다.',
        },
        {
          id: 'd6b',
          label: '화면 목록·설계 방향',
          patterns: ['화면'],
          severity: 'warn',
          ruleId: 'R1-14',
          missingMessage: '주요 화면 목록이나 설계 방향이 부족합니다.',
          suggestionTable:
            '| 화면 | 목적 |\n| --- | --- |\n| S1 진단 시작 | 입력과 단계 선택 |\n| S3 결과 리포트 | 종합 판정과 항목 목록 |\n| S6 운영진 큐 | 일괄 분류와 승인 |',
          suggestionParagraph:
            '주요 화면은 진단 시작, 결과 리포트, 항목 상세, 운영진 큐입니다.',
        },
      ],
    },
    {
      id: 's7',
      number: '⑦',
      title: '구현 계획',
      synonyms: ['구현계획', '개발계획'],
      ruleId: 'R1-15',
      expectedIndex: 7,
      minPageEstimate: 0.5,
      details: [
        {
          id: 'd7a',
          label: '예시 데이터·시뮬레이션 활용 부분 구분',
          patterns: [
            '(예시데이터|데모데이터|샘플데이터).{0,30}시뮬레이션|시뮬레이션.{0,30}(예시데이터|데모데이터|샘플데이터)',
            '(구분|명시|표기)',
          ],
          severity: 'danger',
          ruleId: 'R1-07',
          missingMessage:
            "요강의 \"예시 데이터·시뮬레이션 활용 부분을 구분\" 요구를 충족하지 않습니다. 이 절에 예시 데이터와 시뮬레이션 범위를 실제 구현과 구분한 진술이 없습니다.",
          suggestionTable:
            '| 구분 | 범위 | 화면 표기 |\n| --- | --- | --- |\n| 실제 구현 | 규칙 엔진·PDF 파싱·URL HTTP 검사 | 표기 없음 |\n| 예시 데이터 | 운영진 큐 40건은 예시 데이터 | "예시 데이터" 배지 |\n| 시뮬레이션 | AI 의미 진단은 시뮬레이션 범위 | "규칙+시뮬레이션 범위" 배지 |',
          suggestionParagraph:
            '구현 계획에서는 실제 구현과 예시 데이터, 시뮬레이션 활용 부분을 구분하여 표기합니다. 예시 데이터는 실제 데이터와 구분해 배지로 표시하고, AI 의미 진단은 시뮬레이션 범위로 명시합니다.',
        },
        {
          id: 'd7b',
          label: '단계별 개발 범위·일정',
          patterns: ['(단계|일정)', '(범위|개발|제작|프로토타입)'],
          severity: 'warn',
          ruleId: 'R1-15',
          missingMessage: '단계별 개발 범위와 일정이 부족합니다.',
          suggestionTable:
            '| 단계 | 기한 | 개발 범위 |\n| --- | --- | --- |\n| 1차 | 1/4 | 규칙 엔진·기획서 |\n| 2차 | 1/12 | UX/UI 설계서 |\n| 3차 | 1/20 | 프로토타입 |',
          suggestionParagraph:
            '단계별 개발 범위는 1차 규칙 엔진, 2차 UX/UI 설계, 3차 프로토타입 순으로 일정을 정리합니다.',
        },
      ],
    },
    {
      id: 's8',
      number: '⑧',
      title: '기대 효과 및 검증 계획',
      synonyms: ['기대효과및검증계획', '기대효과및검증', '기대효과'],
      ruleId: 'R1-16',
      expectedIndex: 8,
      minPageEstimate: 0.5,
      details: [
        {
          id: 'd8a',
          label: '성과 지표(KPI)·목표',
          patterns: ['(지표|KPI)', '(목표|측정)'],
          severity: 'warn',
          ruleId: 'R1-16',
          missingMessage: '성과 지표(KPI)와 목표가 제시되지 않았습니다.',
          suggestionTable:
            '| 지표 | 목표 | 측정 방법 |\n| --- | --- | --- |\n| 사전 해소 이슈 | 평균 2.5건 | 테스트 로그 |\n| 점검 소요 시간 | 5분 이내 | 사용성 테스트 |',
          suggestionParagraph:
            '성과 지표(KPI)는 제출물당 사전 해소 이슈 2.5건을 목표로 하고 테스트 로그로 측정합니다.',
        },
        {
          id: 'd8b',
          label: '검증 계획·방법',
          patterns: ['검증', '(계획|방법|테스트|실측|파일럿)'],
          severity: 'warn',
          ruleId: 'R1-17',
          missingMessage: '검증 계획과 방법이 부족합니다.',
          suggestionTable:
            '| 검증 | 방법 | 성공 기준 |\n| --- | --- | --- |\n| 정확도 평가 | 테스트셋 20건 | 재현율 95% |\n| 사용성 테스트 | 테스터 5명 | 성공률 90% |',
          suggestionParagraph:
            '검증 계획은 테스트셋 20건으로 정확도를 실측하고, 사용성 테스트와 운영진 파일럿으로 검증합니다.',
        },
      ],
    },
  ],
};

const D2: StageTemplate = {
  id: 'design2',
  label: '2차 UX·UI 설계서',
  shortLabel: '2차 UX·UI 설계서 · 필수 구성 6개',
  maxPages: 20,
  maxMB: 20,
  version: TEMPLATE_VERSION,
  sourceNote: TEMPLATE_SOURCE + ' · 2차 필수 구성 6개: 이용 흐름, 주요 화면 디자인, 화면별 기능·상호작용, 상태·예외, 설계 의도, 1차 대비 변경',
  items: [
    {
      id: 'd2-1',
      number: '①',
      title: '이용 흐름',
      synonyms: ['이용흐름', '사용흐름', '사용자흐름', '유저플로우', '화면흐름', '플로우'],
      ruleId: 'R2-01',
      expectedIndex: 1,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd2-1a',
          label: '화면 간 이동 단계',
          patterns: ['(화면|단계)', '(이동|전환|다음|→)'],
          severity: 'warn',
          ruleId: 'R2-01',
          missingMessage: '화면 사이를 어떻게 이동하는지 단계가 드러나지 않습니다.',
          suggestionTable:
            '| 단계 | 화면 | 다음 화면 |\n| --- | --- | --- |\n| 1 | 진단 시작 | 결과 리포트 |\n| 2 | 결과 리포트 | 항목 상세 |',
          suggestionParagraph:
            '이용 흐름은 진단 시작 화면에서 결과 리포트로 이동하고, 이어 항목 상세로 이동하는 단계로 정리합니다.',
        },
      ],
    },
    {
      id: 'd2-2',
      number: '②',
      title: '주요 화면 디자인',
      synonyms: ['주요화면디자인', '주요화면', '화면디자인', '화면설계', '화면목록'],
      ruleId: 'R2-02',
      expectedIndex: 2,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd2-2a',
          label: '화면 구성 요소',
          patterns: ['(구성|요소|레이아웃)'],
          severity: 'warn',
          ruleId: 'R2-02',
          missingMessage: '화면을 이루는 구성 요소 설명이 부족합니다.',
          suggestionTable:
            '| 화면 | 구성 요소 |\n| --- | --- |\n| 결과 리포트 | 종합 배너, 항목 카드, 상세 패널 |',
          suggestionParagraph:
            '주요 화면의 구성 요소와 레이아웃을 그림과 함께 설명합니다.',
        },
      ],
    },
    {
      id: 'd2-3',
      number: '③',
      title: '화면별 기능·상호작용',
      synonyms: ['화면별기능·상호작용', '화면별기능및상호작용', '화면별기능', '상호작용', '인터랙션'],
      ruleId: 'R2-03',
      expectedIndex: 3,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd2-3a',
          label: '사용자 동작과 반응',
          patterns: ['(클릭|입력|선택|동작|행동|누르)'],
          severity: 'warn',
          ruleId: 'R2-03',
          missingMessage: '사용자 동작과 그에 대한 화면 반응이 서술되지 않았습니다.',
          suggestionTable:
            '| 화면 | 사용자 동작 | 반응 |\n| --- | --- | --- |\n| 결과 리포트 | [반영] 클릭 | 체크리스트에 기록 |',
          suggestionParagraph:
            '화면별 기능과 상호작용: 사용자가 [반영]을 클릭하면 반응으로 상태가 저장됩니다.',
        },
      ],
    },
    {
      id: 'd2-4',
      number: '④',
      title: '상태·예외',
      synonyms: ['상태·예외', '상태및예외', '상태와예외', '예외상황', '예외처리', '상태', '예외'],
      ruleId: 'R2-04',
      expectedIndex: 4,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd2-4a',
          label: '오류·빈 화면 처리',
          patterns: ['(오류|에러|빈화면|실패|예외)'],
          severity: 'warn',
          ruleId: 'R2-04',
          missingMessage: '오류·빈 화면 같은 예외 상태 처리가 부족합니다.',
          suggestionTable:
            '| 상태 | 화면 문구 | 처리 |\n| --- | --- | --- |\n| 검사 실패 | 오류 안내 | 다시 시도 버튼 |\n| 빈 화면 | 아직 결과가 없습니다 | 샘플로 체험하기 |',
          suggestionParagraph:
            '오류·빈 화면·검사 실패 같은 예외 상태의 화면과 처리를 정리합니다.',
        },
      ],
    },
    {
      id: 'd2-5',
      number: '⑤',
      title: '설계 의도',
      synonyms: ['설계의도', '의도', '설계배경', '설계근거'],
      ruleId: 'R2-05',
      expectedIndex: 5,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd2-5a',
          label: '의도 설명',
          patterns: ['(의도|이유|목적)'],
          severity: 'warn',
          ruleId: 'R2-05',
          missingMessage: '왜 이렇게 설계했는지 의도 설명이 부족합니다.',
          suggestionTable:
            '| 화면 | 설계 의도 |\n| --- | --- |\n| 결과 리포트 | 결론 먼저 보여 주기 |',
          suggestionParagraph:
            '설계 의도: 결론을 먼저 보여 주고 근거를 아래에 두는 이유를 설명합니다.',
        },
      ],
    },
    {
      id: 'd2-6',
      number: '⑥',
      title: '1차 대비 변경',
      synonyms: ['1차대비변경', '1차대비', '변경사항', '변경점', '변경내역'],
      ruleId: 'R2-06',
      expectedIndex: 6,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd2-6a',
          label: '변경 이유·개선점',
          patterns: ['(변경|개선|반영)'],
          severity: 'warn',
          ruleId: 'R2-06',
          missingMessage: '1차 대비 무엇을 왜 바꿨는지가 부족합니다.',
          suggestionTable:
            '| 구분 | 1차 | 2차 변경 |\n| --- | --- | --- |\n| 결과 화면 | 카드 목록 | 상세 패널 추가 |',
          suggestionParagraph:
            '1차 대비 변경 사항과 변경 이유, 개선점을 정리합니다.',
        },
      ],
    },
  ],
};

const S4: StageTemplate = {
  id: 'slides4',
  label: '4차 발표자료',
  shortLabel: '4차 발표자료 · 구성 6개',
  maxPages: 20,
  maxMB: 20,
  version: TEMPLATE_VERSION,
  sourceNote: TEMPLATE_SOURCE + ' · 4차 발표자료: 발표자료 PDF + 프로토타입 URL (평가표 5개 항목과 시연 구성 기준)',
  items: [
    {
      id: 'd4-1',
      number: '①',
      title: '제안 요약(문제·해결)',
      synonyms: ['제안요약', '문제정의', '요약', '문제'],
      ruleId: 'R4-01',
      expectedIndex: 1,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd4-1a',
          label: '핵심 메시지',
          patterns: ['(문제|해결)'],
          severity: 'warn',
          ruleId: 'R4-01',
          missingMessage: '문제와 해결을 한눈에 보여 주는 핵심 메시지가 부족합니다.',
          suggestionTable: '| 구분 | 내용 |\n| --- | --- |\n| 핵심 메시지 | 마감 직전 형식 누락을 제출 전에 막는 문제 해결 |',
          suggestionParagraph: '핵심 메시지는 제출 전 형식·규정 누락을 막는 문제 해결입니다.',
        },
      ],
    },
    {
      id: 'd4-2',
      number: '②',
      title: '해결 방안·AI 활용',
      synonyms: ['해결방안', 'AI활용', '해결방안및AI활용', '핵심기능'],
      ruleId: 'R4-02',
      expectedIndex: 2,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd4-2a',
          label: 'AI 역할',
          patterns: ['AI', '(역할|활용)'],
          severity: 'warn',
          ruleId: 'R4-02',
          missingMessage: 'AI가 맡는 역할과 활용 방식이 부족합니다.',
          suggestionTable: '| 구분 | 내용 |\n| --- | --- |\n| AI 역할 | 의미 진단 보조, 최종 판단은 사람 |',
          suggestionParagraph: 'AI는 의미 진단을 보조하는 역할로 활용합니다.',
        },
      ],
    },
    {
      id: 'd4-3',
      number: '③',
      title: '사용자 경험·시연',
      synonyms: ['사용자경험', '시연', '데모', 'UX', '사용자경험설계'],
      ruleId: 'R4-03',
      expectedIndex: 3,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd4-3a',
          label: '시연 순서',
          patterns: ['(시나리오|순서|흐름|시연)'],
          severity: 'warn',
          ruleId: 'R4-03',
          missingMessage: '시연 순서나 사용자 흐름이 부족합니다.',
          suggestionTable: '| 순서 | 시연 내용 |\n| --- | --- |\n| 1 | 샘플 PDF 진단 |\n| 2 | 보완안 반영과 재검증 |',
          suggestionParagraph: '시연 순서는 샘플 PDF 진단, 보완안 반영, 재검증 순으로 진행합니다.',
        },
      ],
    },
    {
      id: 'd4-4',
      number: '④',
      title: '구현 가능성',
      synonyms: ['구현가능성', '구현계획', '기술스택', '구현'],
      ruleId: 'R4-04',
      expectedIndex: 4,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd4-4a',
          label: '구현 범위·일정',
          patterns: ['(범위|일정|스택|단계)'],
          severity: 'warn',
          ruleId: 'R4-04',
          missingMessage: '구현 범위와 일정이 부족합니다.',
          suggestionTable: '| 단계 | 구현 범위 |\n| --- | --- |\n| 3차 | 프로토타입 배포 |',
          suggestionParagraph: '구현 범위와 일정은 3차 프로토타입 배포를 기준으로 정리합니다.',
        },
      ],
    },
    {
      id: 'd4-5',
      number: '⑤',
      title: '기대 효과·검증',
      synonyms: ['기대효과', '검증계획', '검증', '성과'],
      ruleId: 'R4-05',
      expectedIndex: 5,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd4-5a',
          label: '지표·검증',
          patterns: ['(지표|KPI|검증)'],
          severity: 'warn',
          ruleId: 'R4-05',
          missingMessage: '성과 지표와 검증 결과가 부족합니다.',
          suggestionTable: '| 지표 | 검증 결과 |\n| --- | --- |\n| 재현율 | 95% |',
          suggestionParagraph: '성과 지표는 검증 결과와 함께 제시합니다.',
        },
      ],
    },
    {
      id: 'd4-6',
      number: '⑥',
      title: '프로토타입·체험 안내',
      synonyms: ['프로토타입', '체험안내', '체험링크', '데모링크', 'URL'],
      ruleId: 'R4-06',
      expectedIndex: 6,
      minPageEstimate: 0.3,
      details: [
        {
          id: 'd4-6a',
          label: '체험 조건 안내',
          patterns: ['(체험|접속|URL|링크)'],
          severity: 'warn',
          ruleId: 'R4-06',
          missingMessage: '프로토타입 체험 링크·조건 안내가 부족합니다.',
          suggestionTable: '| 구분 | 내용 |\n| --- | --- |\n| 체험 링크 | https://submitcheck-app.pages.dev (로그인 없이 체험) |',
          suggestionParagraph: '프로토타입 체험 링크와 접속 조건을 안내합니다.',
        },
      ],
    },
  ],
};

export const STAGES: Record<StageId, StageTemplate> = {
  proposal1: P1,
  design2: D2,
  slides4: S4,
};

export const STAGE_LIST: StageTemplate[] = [P1, D2, S4];

export function getStage(id: StageId): StageTemplate {
  return STAGES[id];
}
