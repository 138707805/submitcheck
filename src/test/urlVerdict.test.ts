import { describe, expect, it } from 'vitest';
import { analyzeUrlProbe, htmlToText, inspectHtml, type UrlProbe } from '../../shared/urlLogic';
import { fallbackForUrl } from '../lib/urlFallback';

function mkProbe(over: Partial<UrlProbe> = {}): UrlProbe {
  return {
    requestedUrl: 'https://demo.example.com/',
    finalUrl: 'https://demo.example.com/',
    ok: true,
    status: 200,
    statusText: 'OK',
    responseTimeMs: 180,
    redirects: [],
    contentType: 'text/html; charset=utf-8',
    html: '',
    checkedAt: '2026-12-19T05:00:00.000Z',
    probeKind: 'live',
    ...over,
  };
}

const OK_HTML = `<!doctype html><html><head><title>제출 점검 데모</title></head><body>
<h1>서밋체커 체험 데모</h1>
<p>로그인·설치·결제·개인 API 키 입력 없이 바로 체험할 수 있습니다. 규칙 검사는 실제 동작하며 AI 의미 진단은 시뮬레이션 범위로 표시합니다. 예시 데이터는 실제 데이터와 구분해 배지로 표시합니다. 이 화면은 심사위원이 바로 사용할 수 있는 체험용 페이지이며 핵심 기능 버튼이 있습니다.</p>
<button>진단 시작</button><button>샘플 보기</button><a href="/guide">안내</a></body></html>`;

const LOGIN_HTML = `<!doctype html><html><head><title>Sign in to Demo</title></head><body>
<h1>Sign in</h1><form><input type="text" name="username"><input type="password" name="password"><button>Sign in</button></form></body></html>`;

const PAYMENT_HTML = `<!doctype html><html><head><title>결제 데모</title></head><body>
<h1>결제하기</h1><p>카드 번호를 입력해 주세요. 시뮬레이션 범위 안내 예시 데이터 표기 데모 페이지입니다.</p>
<label>카드 번호</label><input type="text" name="cardnumber" placeholder="카드 번호"><input name="cvc" placeholder="CVC"><button>결제</button></body></html>`;

const APIKEY_HTML = `<!doctype html><html><head><title>API 데모</title></head><body>
<h1>API 키 입력</h1><p>시뮬레이션 범위 안내와 예시 데이터 표기가 있는 체험 데모 페이지입니다. 계속하려면 아래에 키를 넣으세요.</p>
<label>API Key</label><input type="text" name="apiKey" placeholder="API 키를 입력하세요"><button>시작</button></body></html>`;

const PLAIN_HTML = `<!doctype html><html><head><title>Example Domain</title></head><body>
<h1>Example Domain</h1><p>This domain is for use in illustrative examples in documents. You may use this domain in literature without prior coordination or asking for permission.</p>
<p><a href="https://www.iana.org/domains/example">More information...</a></p></body></html>`;

describe('링크 닥터 — HTML 분석', () => {
  it('script·style을 제거하고 텍스트를 뽑으며 입력 필드를 분류한다', () => {
    const html = `<html><head><title>제목 &amp; 설명</title><meta name="description" content="요약입니다"></head>
      <body><script>alert('x')</script><style>.a{color:red}</style><h1>본문 제목</h1><p>본문 텍스트</p>
      <input type="password" name="pw"><input type="text" name="api_key" placeholder="API 키"><input type="hidden" name="csrf"></body></html>`;
    expect(htmlToText(html)).not.toContain('alert');
    expect(htmlToText(html)).not.toContain('color');
    const info = inspectHtml(html);
    expect(info.title).toBe('제목 & 설명');
    expect(info.description).toBe('요약입니다');
    expect(info.passwordField).toBe(true);
    expect(info.apiKeyField).toBe(true);
    expect(info.fields.length).toBe(2);
  });
});

describe('링크 닥터 — 3단 판정', () => {
  it('로그인·결제·API 키 입력이 없고 시뮬레이션·예시 데이터 표기가 있으면 체험 가능', () => {
    const a = analyzeUrlProbe(mkProbe({ html: OK_HTML }));
    expect(a.verdict).toBe('체험 가능');
    expect(a.tone).toBe('ok');
    expect(a.checks.filter((c) => c.status === 'fail')).toHaveLength(0);
    expect(a.checks.filter((c) => c.status === 'warn')).toHaveLength(0);
    expect(a.flags.simulationNotice).toBe(true);
    expect(a.flags.exampleDataNotice).toBe(true);
    expect(a.summary).toContain('체험 가능');
  });

  it('비밀번호 입력 필드(로그인 벽)가 있으면 체험 불가', () => {
    const a = analyzeUrlProbe(mkProbe({ html: LOGIN_HTML }));
    expect(a.verdict).toBe('체험 불가');
    expect(a.flags.loginWall).toBe(true);
    expect(a.flags.passwordField).toBe(true);
    expect(a.summary).toContain('비밀번호 입력 필드');
    expect(a.guidance.join(' ')).toContain('데모 모드');
  });

  it('첫 화면이 로그인을 요구하는 짧은 페이지도 로그인 벽으로 본다', () => {
    const html = '<html><body><h1>로그인</h1><p>로그인이 필요합니다. 계속하려면 로그인하세요.</p><button>로그인</button></body></html>';
    const a = analyzeUrlProbe(mkProbe({ html }));
    expect(a.verdict).toBe('체험 불가');
    expect(a.flags.loginWall).toBe(true);
  });

  it('결제·카드 입력 필드가 있으면 체험 불가', () => {
    const a = analyzeUrlProbe(mkProbe({ html: PAYMENT_HTML }));
    expect(a.verdict).toBe('체험 불가');
    expect(a.flags.paymentField).toBe(true);
    expect(a.summary).toContain('결제');
    expect(a.checks.find((c) => c.id === 'payment')!.status).toBe('fail');
  });

  it('개인 API 키·토큰 입력 필드가 있으면 체험 불가', () => {
    const a = analyzeUrlProbe(mkProbe({ html: APIKEY_HTML }));
    expect(a.verdict).toBe('체험 불가');
    expect(a.flags.apiKeyField).toBe(true);
    expect(a.summary).toContain('API 키');
    expect(a.checks.find((c) => c.id === 'apikey')!.status).toBe('fail');
  });

  it('404 응답은 체험 불가', () => {
    const a = analyzeUrlProbe(
      mkProbe({ ok: false, status: 404, statusText: 'Not Found', html: '<html><head><title>Page not found</title></head><body><h1>404</h1></body></html>' }),
    );
    expect(a.verdict).toBe('체험 불가');
    expect(a.flags.errorPage).toBe(true);
    expect(a.checks.find((c) => c.id === 'http')!.detail).toContain('404');
  });

  it('접속 자체를 못 하면(타임아웃·네트워크 오류) 체험 불가로 알린다', () => {
    const a = analyzeUrlProbe(mkProbe({ ok: false, status: null, html: null, error: '15초 안에 응답이 없습니다(타임아웃)' }));
    expect(a.verdict).toBe('체험 불가');
    expect(a.checks.find((c) => c.id === 'http')!.detail).toContain('타임아웃');
  });

  it('접속은 되지만 시뮬레이션·예시 데이터 표기가 없으면 주의', () => {
    const a = analyzeUrlProbe(mkProbe({ html: PLAIN_HTML }));
    expect(a.verdict).toBe('주의');
    expect(a.tone).toBe('warn');
    expect(a.flags.simulationNotice).toBe(false);
    expect(a.flags.exampleDataNotice).toBe(false);
    expect(a.guidance.join(' ')).toContain('시뮬레이션 범위');
    expect(a.guidance.join(' ')).toContain('예시 데이터');
  });

  it('응답이 3초를 넘으면 주의', () => {
    const a = analyzeUrlProbe(mkProbe({ html: OK_HTML, responseTimeMs: 4200 }));
    expect(a.verdict).toBe('주의');
    expect(a.flags.slow).toBe(true);
    expect(a.summary).toContain('3초');
  });

  it('HTML 페이지가 아니면(파일 다운로드 등) 체험 불가', () => {
    const a = analyzeUrlProbe(mkProbe({ html: null, contentType: 'application/pdf' }));
    expect(a.verdict).toBe('체험 불가');
    expect(a.flags.nonHtml).toBe(true);
    expect(a.summary).toContain('HTML 페이지가 아닙니다');
  });

  it('http(비보안) 주소는 주의로 표시한다', () => {
    const a = analyzeUrlProbe(mkProbe({ requestedUrl: 'http://demo.example.com/', finalUrl: 'http://demo.example.com/', html: OK_HTML }));
    expect(a.verdict).toBe('주의');
    expect(a.flags.https).toBe(false);
    expect(a.checks.find((c) => c.id === 'https')!.status).toBe('warn');
  });
});

describe('링크 닥터 — 폴백 예시 데이터(규칙+시뮬레이션 범위)', () => {
  it('프리셋 주소마다 예상 판정이 나온다', () => {
    const now = '2026-12-19T05:00:00.000Z';
    expect(fallbackForUrl('https://submitcheck-app.pages.dev/', now).analysis.verdict).toBe('체험 가능');
    expect(fallbackForUrl('https://github.com/login', now).analysis.verdict).toBe('체험 불가');
    expect(fallbackForUrl('https://submitcheck-app.pages.dev/this-page-does-not-exist', now).analysis.verdict).toBe('체험 불가');
    expect(fallbackForUrl('https://example.com/', now).analysis.verdict).toBe('주의');
    const generic = fallbackForUrl('https://my-app.vercel.app/', now);
    expect(generic.matchedPreset).toBe(false);
    expect(generic.analysis.verdict).toBe('주의');
    expect(generic.analysis.summary).toContain('직접 열어 확인');
    expect(generic.probe.probeKind).toBe('fallback-example');
  });
});
