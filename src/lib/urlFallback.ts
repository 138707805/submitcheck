import { analyzeUrlProbe, type UrlAnalysis, type UrlProbe } from '../../shared/urlLogic';

/**
 * 링크 닥터 폴백 — 서버 검사 함수(/api/check-url)를 쓸 수 없을 때(로컬 미리보기 등) 보여 주는
 * 예시 데이터(규칙+시뮬레이션 범위). 화면에 반드시 "예시 데이터 · 규칙+시뮬레이션 범위" 배지로 표시한다.
 */

const SUBMITCHECK_HTML = `<!doctype html><html lang="ko"><head><title>서밋체커 (SubmitCheck) — 제출 전 AI 규정·누락·감점 사전 점검기</title>
<meta name="description" content="로그인·설치·결제·개인 API 키 입력 없이 바로 체험하는 제출 전 사전 점검기. 규칙 엔진은 실제 동작, AI 의미 진단은 시뮬레이션 범위로 표시하며 예시 데이터를 구분합니다."></head>
<body><div id="root"></div><noscript>서밋체커(SubmitCheck)는 대회 제출 전 규정·누락을 사전 점검하는 무료 체험 도구입니다. 로그인·설치·결제·개인 API 키 입력 없이 바로 체험할 수 있습니다. 규칙 검사는 실제 동작하며, AI 의미 진단과 운영진 일괄 큐는 예시 데이터와 시뮬레이션 범위로 표시됩니다. <a href="/">체험 시작</a></noscript></body></html>`;

const GITHUB_LOGIN_HTML = `<!doctype html><html><head><title>Sign in to GitHub · GitHub</title></head><body>
<h1>Sign in to GitHub</h1><form action="/session" method="post"><label>Username or email address</label><input type="text" name="login" id="login_field">
<label>Password</label><input type="password" name="password" id="password"><button type="submit">Sign in</button></form></body></html>`;

const NOT_FOUND_HTML = `<!doctype html><html><head><title>Page not found · SubmitCheck</title></head><body><h1>404 — Page not found</h1><p>요청하신 페이지를 찾을 수 없습니다.</p></body></html>`;

const EXAMPLE_HTML = `<!doctype html><html><head><title>Example Domain</title><meta name="description" content="Example Domain"></head><body>
<h1>Example Domain</h1><p>This domain is for use in illustrative examples in documents. You may use this domain in literature without prior coordination or asking for permission.</p>
<p><a href="https://www.iana.org/domains/example">More information...</a></p></body></html>`;

function baseProbe(requestedUrl: string, checkedAt: string): UrlProbe {
  return {
    requestedUrl,
    finalUrl: requestedUrl,
    ok: true,
    status: 200,
    statusText: 'OK',
    responseTimeMs: 214,
    redirects: [],
    contentType: 'text/html; charset=utf-8',
    html: '',
    checkedAt,
    probeKind: 'fallback-example',
  };
}

export interface FallbackOutcome {
  probe: UrlProbe;
  analysis: UrlAnalysis;
  matchedPreset: boolean;
}

export function fallbackForUrl(rawUrl: string, checkedAt: string): FallbackOutcome {
  const lower = rawUrl.toLowerCase();

  if (lower.includes('github.com') && lower.includes('login')) {
    const probe = { ...baseProbe(rawUrl, checkedAt), html: GITHUB_LOGIN_HTML };
    return { probe, analysis: analyzeUrlProbe(probe), matchedPreset: true };
  }
  if (lower.includes('submitcheck-app.pages.dev') || lower.includes('submitcheck-8i7.pages.dev')) {
    if (lower.includes('does-not-exist') || lower.includes('404')) {
      const probe: UrlProbe = {
        ...baseProbe(rawUrl, checkedAt),
        ok: false,
        status: 404,
        statusText: 'Not Found',
        html: NOT_FOUND_HTML,
      };
      return { probe, analysis: analyzeUrlProbe(probe), matchedPreset: true };
    }
    const probe = { ...baseProbe(rawUrl, checkedAt), html: SUBMITCHECK_HTML };
    return { probe, analysis: analyzeUrlProbe(probe), matchedPreset: true };
  }
  if (lower.includes('example.com')) {
    const probe = { ...baseProbe(rawUrl, checkedAt), html: EXAMPLE_HTML };
    return { probe, analysis: analyzeUrlProbe(probe), matchedPreset: true };
  }

  // 프리셋에 없는 주소 → 자동 검사 불가 안내를 예시 데이터로 표시
  const probe: UrlProbe = {
    requestedUrl: rawUrl,
    finalUrl: rawUrl,
    ok: true,
    status: null,
    statusText: null,
    responseTimeMs: null,
    redirects: [],
    contentType: null,
    html: null,
    checkedAt,
    probeKind: 'fallback-example',
  };
  const analysis: UrlAnalysis = {
    verdict: '주의',
    tone: 'warn',
    summary: '주의 — 서버 검사 API를 사용할 수 없어 이 주소는 자동으로 검사하지 못했습니다. 직접 열어 확인해 주세요.',
    checks: [
      {
        id: 'api',
        label: '서버 검사 API',
        status: 'warn',
        detail: '이 환경에서는 /api/check-url 함수를 사용할 수 없어 예시 데이터(규칙+시뮬레이션 범위)로 표시합니다.',
      },
    ],
    guidance: [
      '배포된 https://submitcheck-app.pages.dev 에서는 실제 HTTP 검사가 동작합니다.',
      '직접 링크를 열어 로그인·결제·개인 API 키 입력 없이 체험할 수 있는지 확인하세요.',
      '시뮬레이션 범위와 예시 데이터가 화면에 표시되어 있는지 확인하세요.',
    ],
    evidence: { title: '', description: '', textSnippet: '', fields: [], textLength: 0, interactiveCount: 0 },
    flags: {
      loginWall: false,
      passwordField: false,
      paymentField: false,
      apiKeyField: false,
      simulationNotice: false,
      exampleDataNotice: false,
      errorPage: false,
      coreContent: false,
      https: rawUrl.toLowerCase().startsWith('https://'),
      slow: false,
      nonHtml: false,
    },
  };
  return { probe, analysis, matchedPreset: false };
}
