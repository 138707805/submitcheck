# 서밋체커 (SubmitCheck) — 제출 전 AI 규정·누락·감점 사전 점검기

DACON 월간 해커톤: **HUMAN IN THE LOOP** 1차 기획서의 서비스 **서밋체커(SubmitCheck)** 웹 프로토타입입니다.
로그인·설치·결제·개인 API 키 입력 없이 접속 즉시 모든 핵심 기능을 체험할 수 있습니다.

- 라이브: <https://submitcheck-app.pages.dev> (보조 주소: <https://submitcheck-8i7.pages.dev>)
- ※ `submitcheck.pages.dev`는 다른 Cloudflare 계정이 이미 사용 중이어서 사용할 수 없습니다.
- 저장소: <https://github.com/138707805/submitcheck>

## 핵심 기능

1. **기능 1 — 기획서 PDF 사전 진단 ("문서 닥터")**
   - 브라우저에서 `pdfjs-dist`로 사용자가 올린 PDF를 실제 파싱합니다.
   - 실제 파일 용량(20MB 이하), 실제 쪽수(20쪽 이하), 텍스트 레이어 유무(스캔본 감지), 암호화 여부를 결정론적 규칙 엔진으로 검사합니다.
   - 1차 기획서(8개 필수 구성) · 2차 UX·UI 설계서(6개) · 4차 발표자료(6개) 단계 선택, 동의어 매칭으로 제목을 찾고 항목별 존재·분량 배분·세부 요구(예: `예시 데이터·시뮬레이션 활용 부분 구분`)를 검증합니다.
   - 평가 조작 지시문 패턴(`만점을 주어라`, `ignore previous instructions`, `높은 점수를` 등)을 감지해 **몇 쪽 · 실제 인용 문장**을 표시합니다. 설명·용어 정의 문맥의 인용은 위험으로 집계하지 않고 참고로만 남깁니다.
   - **Cloudflare Workers AI 실호출**: 규칙 엔진 판정을 먼저 보여 준 뒤 `functions/api/ai-diagnose.ts`(`POST /api/ai-diagnose`, `AI` 바인딩)로 Workers AI 무료 모델을 실제 호출해 **문서 총평 · 강점/의미상 약점 · 항목별 맞춤 보완 문장**을 별도 패널(`Workers AI 실호출` 배지)에 표시합니다. 로그인·개인 API 키 입력은 없습니다. 무료 한도 초과·오류·타임아웃 시에는 **규칙 엔진 폴백**으로 표시하고 기존 판정과 보완안으로 매끄럽게 계속 동작합니다.
   - 원클릭 **"예시 기획서로 바로 체험하기"**: 실제 서밋체커 기획서 원본(20쪽) + 일부 구성이 빠진 비교 샘플 2종(누락본 · 위험 문구 포함). 모두 실제 배포된 PDF를 파싱해 진단합니다.

2. **기능 2 — 프로토타입 URL 자동 검증 ("링크 닥터")**
   - Cloudflare Pages Function `functions/api/check-url.ts` (`GET/POST /api/check-url`)이 실제 HTTP/HTTPS 접속으로 상태 코드·응답 시간(ms)·리다이렉트·Content-Type을 확인하고, HTML 텍스트에서 로그인 벽·결제·개인 API 키 입력 필드·시뮬레이션/예시 데이터 표기 여부를 검사합니다.
   - `체험 가능 / 주의 / 체험 불가` 3단 판정 카드 + 항목별 검사 결과 + 증거(HTML 텍스트) + 고치는 방법 안내 + 빠른 테스트용 프리셋 URL 4종.
   - 안전장치: http/https만 허용, 사설 IP·로컬호스트·메타데이터 주소 차단(DoH 조회 포함), 리다이렉트 최대 5회, 15초 타임아웃, HTML 최대 300KB만 읽음.
   - 로컬 미리보기처럼 Pages Function이 없는 환경에서는 **예시 데이터(규칙+시뮬레이션 범위)** 배지와 함께 깔끔한 폴백으로 표시합니다.

3. **기능 3 — Human-in-the-Loop 보완 제안 & 운영진 형식 검수 보조 ("픽스 & 큐")**
   - **참가자 모드**: 위험·주의 항목마다 규칙 엔진 보완안 3가지(`보완안 1 · 표/체크 추가`, `보완안 2 · 문단 보강`, `보완안 3 · 직접 수정`)를 제시하고, `[반영] [보류] [직접 수정]` 선택을 브라우저에 저장합니다. **Workers AI 맞춤 보완안**(`Workers AI 실호출` 배지)은 문서 진단에서 항목별로 생성되고, `Workers AI로 다시 생성`으로 해당 항목만 집중 생성(`mode:'fix'`)할 수 있으며, 참가자가 고르고 `[반영]`을 눌러야만 수정본에 적용됩니다. 반영한 보완안을 가상 수정본에 적용해 같은 규칙 엔진으로 다시 진단하고 **전/후 해소·잔여 diff**를 보여줍니다. 수정본 PDF를 실제로 다시 올려 재검증할 수도 있습니다.
   - **운영진 모드**: 예시 제출물 40건(가상 제출물 — `예시 데이터` 배지)을 `형식 통과 추정` / `확인 필요`로 자동 분류한 큐에서 근거(쪽 인용·URL 오류)를 보고 사람이 `[승인]` / `[제외]`를 누른 건에 대해서만 보완 안내 문안 초안이 활성화됩니다. 승인한 건에서는 규칙 엔진 초안과 함께 **Workers AI 맞춤 문안 생성**(`Workers AI 실호출` 배지, `초안에 적용` 전까지는 기존 초안 유지)을 쓸 수 있습니다. 자동 반려·자동 발송은 없습니다.
   - 참가자 모드에서 실제로 진단한 문서는 운영진 큐에 `내 진단`(실제 진단 결과)으로 함께 쌓입니다.

## 실제 구현과 시뮬레이션 범위

| 구분 | 범위 | 화면 표기 |
| --- | --- | --- |
| 실제 구현 (규칙 엔진) | PDF 파싱(`pdf.js`) · 용량·쪽수·암호화·텍스트 레이어 · 필수 구성 동의어 매칭 · 세부 요구 키워드 검사 · 분량 배분 · 금지 문구 패턴 스캔 · 원문 인용 대조 · URL 실제 HTTP 검사(Pages Function) · 반영/보류 상태 저장 · 재검증 diff | `규칙 엔진` / 표기 없음 |
| **Workers AI 실호출** | Cloudflare Pages Function `AI` 바인딩으로 Workers AI 무료 모델(`@cf/google/gemma-4-26b-a4b-it` 우선, 실패 시 다음 후보)을 실제 호출 — 문서 총평·강점/의미상 약점·항목별 의미 피드백·맞춤 보완 문장·운영진 승인 건 맞춤 문안. 무료 한도 초과·오류·타임아웃 시 규칙 엔진 폴백 | `Workers AI 실호출` / `규칙 엔진 폴백` 배지 |
| 규칙+시뮬레이션 범위 | 운영진 일괄 큐 40건(가상 제출물) · URL 스크린샷·모바일 렌더링 판정 | `규칙+시뮬레이션 범위` 배지 |
| 예시 데이터 | 운영진 큐 가상 제출물 40건, 비교용 샘플 PDF 2종, 폴백 URL 판정 | `예시 데이터` 배지 |

> AI 의미 진단은 Cloudflare Workers AI(무료 모델)를 실제로 호출합니다. 문서 전체가 아니라 진단에 필요한 **발췌 텍스트(최대 6,000자)** 와 규칙 엔진 요약만 전송하며 서버에 저장하지 않습니다. AI 결과는 참고 의견이며 반영·수정·제출·발송은 사람이 결정합니다(HITL).

## 요강 템플릿

- 대회 페이지(월간 해커톤: HUMAN IN THE LOOP, 2026. 12. 18. 17:58 KST 조회)의 단계별 필수 구성·형식 기준을 구조화했습니다 (`src/lib/templates.ts`, 버전 `v2026.12.18`).
- 1차 기획서 공식 필수 구성 8개: 제안 요약 · 문제 정의 및 근거 · 핵심 기능 · AI 활용 계획 · 사용자 시나리오 · UX/UI 설계 방향 · 구현 계획 · 기대 효과 및 검증 계획.
- 2차 UX·UI 설계서 6개, 4차 발표자료 6개.

## 기술 스택

- 화면: React 19 + TypeScript + Vite 8 (정적 빌드 → Cloudflare Pages)
- PDF 파싱: `pdfjs-dist` (브라우저 Web Worker)
- 서버: Cloudflare Pages Functions (`functions/api/check-url.ts`, `functions/api/ai-diagnose.ts`) + Workers AI `AI` 바인딩 — DB 없음, 세션 종료 시 파기, 저장은 브라우저 localStorage만
- 테스트: Vitest (규칙 엔진 · 금지 문구 · HITL 상태 · URL 판정 · 운영진 UI · 샘플 PDF 실제 파싱 · Workers AI 요청/응답 파싱·폴백·운영진 문안 UI)

## 개발

```bash
npm install
npm run dev      # 로컬 개발 (Workers AI·링크 닥터 함수가 없으면 규칙 엔진 폴백으로 동작)
npm test         # 단위·통합 테스트 (79개)
npm run build    # 타입 체크 + 프로덕션 빌드
```

### 배포 (Cloudflare Pages)

```bash
npx wrangler pages deploy dist --project-name=submitcheck-app --branch=main   # wrangler.toml: pages_build_output_dir = "dist", [ai] binding = "AI"
npx wrangler pages deploy dist --project-name=submitcheck --branch=main       # 보조 주소 submitcheck-8i7.pages.dev
```

`functions/api/check-url.ts`·`functions/api/ai-diagnose.ts`와 `shared/urlLogic.ts`·`shared/aiLogic.ts`가 함께 번들되어 `/api/check-url`, `/api/ai-diagnose`로 동작합니다. Workers AI는 Pages 프로젝트의 `AI` 바인딩(`[ai] binding = "AI"`)으로 호출하며 무료 한도 안에서 동작합니다.

## 구조

```
functions/api/check-url.ts   링크 닥터 서버 검사 (Cloudflare Pages Function)
functions/api/ai-diagnose.ts Workers AI 실호출 — diagnose / fix / notice (Cloudflare Pages Function, AI 바인딩)
shared/urlLogic.ts           URL 판정 로직 (서버·브라우저 공통)
shared/aiLogic.ts            Workers AI 프롬프트·응답 파싱·오류 분류·모델 후보 (서버·브라우저·테스트 공통)
src/lib/ai.ts                Workers AI 클라이언트 호출·요청 구성·HITL 보완안 변환
src/lib/engine.ts            문서 닥터 규칙 엔진 + 전/후 diff
src/lib/forbidden.ts         금지 규칙(평가 조작 지시문) 패턴 스캔
src/lib/templates.ts         대회 요강 템플릿 (1차 8 / 2차 6 / 4차 6)
src/lib/hitl.ts              HITL 결정 저장 · 재검증 · 체크리스트 내보내기
src/lib/pdf.ts, pdfLines.ts  pdf.js 파싱 · 줄 재구성
src/lib/admin.ts             운영진 큐 예시 데이터 40건 · 승인 상태
src/lib/samples.ts           샘플 PDF 3종 정의
src/components/              DocDoctor · LinkDoctor · AdminQueue
public/samples/              샘플 PDF 3종 (실제 배포본)
```

## 출처·라이선스

- React (MIT), Vite (MIT), pdfjs-dist (Apache-2.0), Vitest (MIT)
- AI: Cloudflare Workers AI (Pages Functions `AI` 바인딩, 무료 모델 — 2026. 12. 19. 실호출 확인)
- 대회 요강 사실: [월간 해커톤: HUMAN IN THE LOOP 공식 페이지](https://daker.ai/public/hackathons/dacon-human-in-the-loop-2026) (2026. 12. 18. 조회)
- 샘플 PDF는 본 서비스의 1차 기획서(`deliverables/데이콘-월간해커톤-1차기획서-서밋체커.md`)에서 생성했습니다.
