// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AI_MODELS,
  MAX_EXCERPT_CHARS,
  buildAiPrompt,
  clipText,
  describeAiError,
  extractModelText,
  normalizeAiOutput,
  parseJsonObject,
  validateAiRequest,
  type AiDiagnoseRequest,
  type AiFixRequest,
  type AiNoticeRequest,
} from '../../shared/aiLogic';
import {
  diagnoseWithWorkersAi,
  onRequestGet,
  onRequestPost,
  resetCachedModelForTest,
} from '../../functions/api/ai-diagnose';

function mkDiagnose(): AiDiagnoseRequest {
  return {
    mode: 'diagnose',
    stageLabel: '1차 기획서',
    fileName: '내_기획서.pdf',
    pageCount: 12,
    counts: { pass: 6, warn: 0, danger: 2, total: 8 },
    items: [
      {
        key: 's5',
        title: '⑤ 사용자 시나리오',
        verdict: 'danger',
        page: null,
        summary: "문서에서 '사용자 시나리오' 제목을 찾지 못했습니다.",
        missingPoints: ["필수 구성 '사용자 시나리오' 항목 없음", '사용자 행동·서비스 반응 흐름'],
        quote: null,
        kind: 'section',
      },
      {
        key: 's7',
        title: '⑦ 구현 계획',
        verdict: 'warn',
        page: 7,
        summary: '세부 요구 1건 보완 권장: 예시 데이터·시뮬레이션 활용 부분 구분',
        missingPoints: ['예시 데이터·시뮬레이션 활용 부분 구분'],
        quote: '7. 구현 계획 단계별 일정',
        kind: 'section',
      },
      { key: 's1', title: '① 제안 요약', verdict: 'pass', page: 3, summary: '충족', missingPoints: [], kind: 'section' },
    ],
    excerpt: '[1쪽] 서밋체커 기획서\n[2쪽] 문제 정의',
  };
}

describe('Workers AI 요청 검증·프롬프트', () => {
  it('발췌 텍스트를 6,000자로 제한하고 항목 수를 12개로 자른다', () => {
    const items = Array.from({ length: 20 }, (_, i) => ({
      key: `k${i}`,
      title: `항목 ${i}`,
      verdict: 'warn',
      summary: '요약',
      missingPoints: [],
    }));
    const res = validateAiRequest({
      mode: 'diagnose',
      stageLabel: '1차 기획서',
      fileName: 'x.pdf',
      pageCount: 20,
      counts: { pass: 0, warn: 20, danger: 0, total: 20 },
      items,
      excerpt: '가'.repeat(MAX_EXCERPT_CHARS + 500),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    if (res.value.mode !== 'diagnose') throw new Error('mode');
    expect(res.value.items).toHaveLength(12);
    expect(res.value.excerpt.length).toBeLessThanOrEqual(MAX_EXCERPT_CHARS);
  });

  it('잘못된 mode·빈 본문은 거절한다', () => {
    expect(validateAiRequest({ mode: 'hack' }).ok).toBe(false);
    expect(validateAiRequest(null).ok).toBe(false);
    expect(validateAiRequest({ mode: 'diagnose', items: [] }).ok).toBe(false);
    expect(validateAiRequest({ mode: 'notice', submission: { id: '', summary: '' } }).ok).toBe(false);
    expect(validateAiRequest({ mode: 'fix' }).ok).toBe(false);
  });

  it('문서 진단 프롬프트에는 단계·문제 항목 key·발췌·JSON 형식이 들어간다', () => {
    const built = buildAiPrompt(mkDiagnose());
    expect(built.messages[0].role).toBe('system');
    expect(built.messages[0].content).toContain('서밋체커');
    expect(built.messages[0].content).toContain('한국어');
    const user = built.messages[1].content;
    expect(user).toContain('1차 기획서');
    expect(user).toContain('key: s7');
    expect(user).toContain('예시 데이터·시뮬레이션 활용 부분 구분');
    expect(user).toContain('[1쪽] 서밋체커 기획서');
    expect(user).toContain('"overall"');
    expect(user).toContain('suggestion');
    expect(built.max_tokens).toBeGreaterThan(300);
  });

  it('픽스·운영진 문안 프롬프트는 각각 해당 항목·제출물에 집중한다', () => {
    const fix: AiFixRequest = {
      mode: 'fix',
      stageLabel: '1차 기획서',
      fileName: '내_기획서.pdf',
      pageCount: 12,
      target: mkDiagnose().items[1],
      excerpt: '[7쪽] 구현 계획',
    };
    const fixPrompt = buildAiPrompt(fix).messages[1].content;
    expect(fixPrompt).toContain('⑦ 구현 계획');
    expect(fixPrompt).toContain('suggestion');

    const notice: AiNoticeRequest = {
      mode: 'notice',
      submission: {
        id: '제출 042',
        stage: '1차 기획서',
        status: '확인 필요',
        issueType: '용량 초과',
        summary: '파일 용량 23.4MB (요강 기준 20MB 이하)',
        evidence: [{ quote: '파일 용량 23.4MB — 20MB 초과 (전체 파일)' }],
      },
    };
    const noticePrompt = buildAiPrompt(notice).messages[1].content;
    expect(noticePrompt).toContain('제출 042');
    expect(noticePrompt).toContain('용량 초과');
    expect(noticePrompt).toContain('notice');
  });

  it('clipText는 공백을 정리하고 길이를 자른다', () => {
    expect(clipText('  a   b  ', 10)).toBe('a b');
    expect(clipText('abcdefghij', 5)).toBe('abcd…');
    expect(clipText(123, 5)).toBe('');
  });
});

describe('Workers AI 응답 형식 해석', () => {
  it('여러 응답 형식에서 생성 텍스트를 꺼낸다', () => {
    expect(extractModelText({ response: '안녕하세요' })).toBe('안녕하세요');
    expect(extractModelText({ choices: [{ message: { content: '총평입니다' } }] })).toBe('총평입니다');
    expect(extractModelText({ result: { response: '중첩 응답' } })).toBe('중첩 응답');
    expect(extractModelText({ output: [{ text: 'a' }, { text: 'b' }] })).toBe('a\nb');
    expect(extractModelText('평문')).toBe('평문');
    expect(extractModelText(null)).toBe('');
  });

  it('코드 펜스·앞뒤 설명이 섞여도 JSON 객체를 추출한다', () => {
    const fenced = '설명\n```json\n{"notice":"안녕하세요"}\n```\n끝';
    expect(parseJsonObject(fenced)).toEqual({ notice: '안녕하세요' });
    expect(parseJsonObject('result: {"overall":"좋음","items":[]} 입니다')).toEqual({ overall: '좋음', items: [] });
    expect(parseJsonObject('{"a":1,}')).toEqual({ a: 1 });
    expect(parseJsonObject('JSON 아님')).toBeNull();
  });

  it('진단 출력을 정규화하고 요청에 없는 key는 버린다', () => {
    const raw = JSON.stringify({
      overall: '문서의 문제 의식이 분명합니다.',
      strengths: ['근거 수치 제시', '단계별 일정'],
      risks: ['사용자 시나리오 누락'],
      items: [
        { key: 's7', comment: '예시·시뮬레이션 구분이 없습니다.', suggestion: '예시 데이터와 시뮬레이션 활용 부분을 실제 구현과 구분해 표기합니다.' },
        { key: 'unknown', comment: '버려질 항목', suggestion: '버려짐' },
        { key: 's5', comment: '사용자 흐름 보강이 필요합니다.', suggestion: '사용자 행동 → 서비스 반응 → 사용자 결정 흐름을 서술합니다.' },
      ],
    });
    const res = normalizeAiOutput('diagnose', '```json\n' + raw + '\n```', ['s5', 's7']);
    expect(res?.parsedJson).toBe(true);
    const data = res!.data;
    if (!('overall' in data)) throw new Error('type');
    expect(data.overall).toContain('문제 의식');
    expect(data.strengths).toHaveLength(2);
    expect(data.items.map((i) => i.key)).toEqual(['s7', 's5']);
  });

  it('JSON이 아닌 생성 텍스트도 총평/문안으로 살려 쓴다(폴백 표시)', () => {
    const diag = normalizeAiOutput('diagnose', '이 문서는 구성이 충실합니다.', ['s7']);
    expect(diag?.parsedJson).toBe(false);
    if (diag && 'overall' in diag.data) expect(diag.data.overall).toBe('이 문서는 구성이 충실합니다.');

    const fix = normalizeAiOutput('fix', '보완 문장 전체가 평문으로 왔습니다.');
    expect(fix?.parsedJson).toBe(false);
    if (fix && 'suggestion' in fix.data) expect(fix.data.suggestion).toContain('보완 문장');

    const notice = normalizeAiOutput('notice', '{"notice":"안내 문안입니다."}');
    expect(notice?.parsedJson).toBe(true);
    if (notice && 'notice' in notice.data) expect(notice.data.notice).toBe('안내 문안입니다.');
  });

  it('오류 메시지를 한도 초과·타임아웃·일반 오류로 분류한다', () => {
    expect(describeAiError('Daily free allocation limit exceeded (429)').code).toBe('AI_QUOTA');
    expect(describeAiError('AI_TIMEOUT').code).toBe('AI_TIMEOUT');
    expect(describeAiError('model not found').code).toBe('AI_ERROR');
    expect(describeAiError('daily limit').quota).toBe(true);
  });
});

describe('Pages Function /api/ai-diagnose — Workers AI 실제 호출 경로(모킹 바인딩)', () => {
  beforeEach(() => {
    resetCachedModelForTest();
  });

  it('AI 바인딩이 없으면 503 폴백 안내를 돌려준다', async () => {
    const res = await diagnoseWithWorkersAi(mkDiagnose(), {});
    expect(res.status).toBe(503);
    expect(res.body.ok).toBe(false);
    expect(res.body.source).toBe('fallback');
    expect(res.body.code).toBe('AI_NOT_BOUND');
    expect(res.body.error).toContain('규칙 엔진');
  });

  it('AI 바인딩으로 첫 후보 모델을 호출해 200과 정규화 결과를 돌려준다', async () => {
    const calls: { model: string; inputs: Record<string, unknown> }[] = [];
    const env = {
      AI: {
        run: vi.fn(async (model: string, inputs: Record<string, unknown>) => {
          calls.push({ model, inputs });
          return {
            response: JSON.stringify({
              overall: '전체적으로 논리적인 기획서입니다.',
              strengths: ['문제 정의가 명확합니다.'],
              risks: ['구현 계획의 범위 구분이 약합니다.'],
              items: [
                {
                  key: 's7',
                  comment: '예시 데이터와 시뮬레이션 구분이 부족합니다.',
                  suggestion: '구현 계획에서 예시 데이터와 시뮬레이션 활용 부분을 실제 구현과 구분해 표기합니다.',
                },
              ],
            }),
          };
        }),
      },
    };
    const res = await diagnoseWithWorkersAi(mkDiagnose(), env);
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.source).toBe('workers-ai');
    expect(res.body.model).toBe(AI_MODELS[0].id);
    expect(res.body.latencyMs).toBeGreaterThanOrEqual(0);
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe(AI_MODELS[0].id);
    expect(Array.isArray(calls[0].inputs.messages)).toBe(true);
    expect(calls[0].inputs.max_tokens).toBeGreaterThan(0);
    const data = res.body.data!;
    if (!('overall' in data)) throw new Error('type');
    expect(data.overall).toContain('논리적');
    expect(data.items[0].key).toBe('s7');
  });

  it('첫 모델이 실패하면 다음 후보 모델로 넘어간다(OpenAI 형식 응답도 해석)', async () => {
    const tried: string[] = [];
    const env = {
      AI: {
        run: vi.fn(async (model: string) => {
          tried.push(model);
          if (model === AI_MODELS[0].id) throw new Error('model not found on this account');
          return { choices: [{ message: { content: '{"comment":"보강 필요","suggestion":"예시 데이터와 시뮬레이션 활용 부분을 구분합니다."}' } }] };
        }),
      },
    };
    const fix: AiFixRequest = {
      mode: 'fix',
      stageLabel: '1차 기획서',
      fileName: 'x.pdf',
      pageCount: 10,
      target: mkDiagnose().items[1],
      excerpt: '[7쪽] 구현 계획',
    };
    const res = await diagnoseWithWorkersAi(fix, env);
    expect(res.status).toBe(200);
    expect(tried[0]).toBe(AI_MODELS[0].id);
    expect(tried[1]).toBe(AI_MODELS[1].id);
    expect(res.body.model).toBe(AI_MODELS[1].id);
    const data = res.body.data!;
    if (!('suggestion' in data)) throw new Error('type');
    expect(data.suggestion).toContain('구분합니다');
    expect(data.comment).toBe('보강 필요');
  });

  it('부가 옵션(chat_template_kwargs)을 거부하면 같은 모델을 옵션 없이 한 번 더 시도한다', async () => {
    let attempts = 0;
    const env = {
      AI: {
        run: vi.fn(async (_model: string, inputs: Record<string, unknown>) => {
          attempts++;
          if ('chat_template_kwargs' in inputs) throw new Error('unknown option chat_template_kwargs');
          return { response: '{"notice":"안녕하세요. 제출물을 확인했습니다."}' };
        }),
      },
    };
    const notice: AiNoticeRequest = {
      mode: 'notice',
      submission: { id: '제출 042', stage: '1차 기획서', status: '확인 필요', issueType: '용량 초과', summary: '23.4MB', evidence: [] },
    };
    const res = await diagnoseWithWorkersAi(notice, env);
    expect(res.status).toBe(200);
    expect(attempts).toBe(2);
    expect(res.body.model).toBe(AI_MODELS[0].id);
    const data = res.body.data!;
    if (!('notice' in data)) throw new Error('type');
    expect(data.notice).toContain('안녕하세요');
  });

  it('무료 한도 초과 응답이면 429 + 규칙 엔진 폴백을 돌려주고 다른 모델을 더 두드리지 않는다', async () => {
    const run = vi.fn(async () => {
      throw new Error('You have exceeded your daily Workers AI neuron allocation (429)');
    });
    const res = await diagnoseWithWorkersAi(mkDiagnose(), { AI: { run } });
    expect(res.status).toBe(429);
    expect(res.body.ok).toBe(false);
    expect(res.body.source).toBe('fallback');
    expect(res.body.code).toBe('AI_QUOTA');
    expect(res.body.error).toContain('규칙 엔진');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('모든 모델이 실패하면 503 AI_ERROR와 시도 기록을 남긴다', async () => {
    const run = vi.fn(async () => {
      throw new Error('internal backend error');
    });
    const res = await diagnoseWithWorkersAi(mkDiagnose(), { AI: { run } });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('AI_ERROR');
    expect(res.body.attempts?.length).toBe(AI_MODELS.length);
  });

  it('GET은 바인딩 연결 상태와 후보 모델을 알려준다', async () => {
    const res = await onRequestGet({
      request: new Request('https://submitcheck-app.pages.dev/api/ai-diagnose'),
      env: { AI: { run: vi.fn() } },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; binding: boolean; models: string[] };
    expect(body.ok).toBe(true);
    expect(body.binding).toBe(true);
    expect(body.models).toContain(AI_MODELS[0].id);
  });

  it('POST 핸들러: 잘못된 본문은 400, 정상 본문은 AI 호출 후 200', async () => {
    const bad = await onRequestPost({
      request: new Request('https://submitcheck-app.pages.dev/api/ai-diagnose', { method: 'POST', body: 'not json' }),
      env: {},
    });
    expect(bad.status).toBe(400);

    const env = {
      AI: {
        run: vi.fn(async () => ({ response: '{"overall":"총평입니다.","strengths":[],"risks":[],"items":[]}' })),
      },
    };
    const ok = await onRequestPost({
      request: new Request('https://submitcheck-app.pages.dev/api/ai-diagnose', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(mkDiagnose()),
      }),
      env,
    });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { ok: boolean; source: string; data: { overall: string } };
    expect(body.ok).toBe(true);
    expect(body.source).toBe('workers-ai');
    expect(body.data.overall).toBe('총평입니다.');
  });
});
