/**
 * 링크 닥터 — URL 체험 조건 판정 로직 (공통 모듈)
 *
 * Cloudflare Pages Function(functions/api/check-url.ts)이 실제 HTTP 검사를 수행한 뒤
 * 이 모듈의 analyzeUrlProbe()로 판정하고, 브라우저(클라이언트)도 같은 로직을 사용한다.
 * 이런이도 읽기 쉬운 구조 판정만 담당하며, 서버·브라우저 어느 쪽에서도 동작하도록
 * Node/브라우저 전용 API를 쓰지 않는다.
 */

export interface UrlProbe {
  requestedUrl: string;
  finalUrl: string | null;
  ok: boolean;
  status: number | null;
  statusText?: string | null;
  responseTimeMs: number | null;
  redirects: string[];
  contentType: string | null;
  html: string | null;
  error?: string;
  checkedAt: string;
  probeKind: 'live' | 'fallback-example';
}

export type UrlCheckStatus = 'pass' | 'warn' | 'fail';
export interface UrlCheckRow {
  id: string;
  label: string;
  status: UrlCheckStatus;
  detail: string;
}
export type UrlVerdict = '체험 가능' | '주의' | '체험 불가';

export interface UrlFlags {
  loginWall: boolean;
  passwordField: boolean;
  paymentField: boolean;
  apiKeyField: boolean;
  simulationNotice: boolean;
  exampleDataNotice: boolean;
  errorPage: boolean;
  coreContent: boolean;
  https: boolean;
  slow: boolean;
  nonHtml: boolean;
}

export interface UrlEvidence {
  title: string;
  description: string;
  textSnippet: string;
  fields: string[];
  textLength: number;
  interactiveCount: number;
}

export interface UrlAnalysis {
  verdict: UrlVerdict;
  tone: 'ok' | 'warn' | 'danger';
  summary: string;
  checks: UrlCheckRow[];
  guidance: string[];
  evidence: UrlEvidence;
  flags: UrlFlags;
}

const MAX_TEXT_SNIPPET = 420;

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/');
}

export function htmlToText(html: string): string {
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, ' ')
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr|button|label|noscript)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(cleaned)
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

export interface HtmlInsights {
  title: string;
  description: string;
  text: string;
  heading: string;
  fields: string[];
  passwordField: boolean;
  paymentField: boolean;
  apiKeyField: boolean;
  simulationNotice: boolean;
  exampleDataNotice: boolean;
  interactiveCount: number;
}

function readAttr(tag: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = re.exec(tag);
  if (!m) return '';
  return decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
}

export function inspectHtml(html: string): HtmlInsights {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? htmlToText(titleMatch[1]).replace(/\n+/g, ' ').trim() : '';
  const descMatch = /<meta[^>]+name\s*=\s*["']description["'][^>]*>/i.exec(html);
  const description = descMatch ? readAttr(descMatch[0], 'content').trim() : '';
  const headingMatch = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const heading = headingMatch ? htmlToText(headingMatch[1]).replace(/\n+/g, ' ').trim() : '';

  const inputTags = html.match(/<(input|textarea|select)\b[^>]*>/gi) ?? [];
  const fields: string[] = [];
  let passwordField = false;
  let paymentField = false;
  let apiKeyField = false;

  for (const tag of inputTags) {
    const type = readAttr(tag, 'type').toLowerCase();
    const name = readAttr(tag, 'name');
    const id = readAttr(tag, 'id');
    const placeholder = readAttr(tag, 'placeholder');
    const aria = readAttr(tag, 'aria-label');
    const autoc = readAttr(tag, 'autocomplete');
    if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'checkbox' || type === 'radio') {
      // 버튼/숨김 필드는 입력 필드로 세지 않지만, 결제 체크박스 등은 아래 문구 검사로 잡는다.
      continue;
    }
    const descriptor = [type, name, id, placeholder, aria, autoc].filter(Boolean).join(' ');
    const label = [name, id, placeholder, aria].filter(Boolean).join(' / ') || type || 'input';
    fields.push(label.slice(0, 70));

    if (type === 'password') passwordField = true;
    if (
      /(^|[^a-z])(card[-_ ]?number|cardnumber|cc[-_]?num|ccnum|cvc|cvv|card[-_]?cvc|exp(iry|_?month|_?year)?|billing[-_]?card)/i.test(
        descriptor,
      ) ||
      /(카드\s*번호|카드번호|결제\s*수단|결제\s*정보)/.test(descriptor)
    ) {
      paymentField = true;
    }
    if (
      /(api[-_ ]?key|apikey|api_key|access[-_]?token|bearer|secret[-_]?key|private[-_]?key)/i.test(descriptor) ||
      /(api\s*키|Api\s*키|토큰\s*입력)/.test(descriptor)
    ) {
      apiKeyField = true;
    }
  }

  const text = htmlToText(html);
  const combined = `${title}\n${heading}\n${text}`;

  if (
    /(api\s*키|api\s*key|액세스\s*토큰|bearer\s*토큰)[^.\n]{0,14}(입력하세요|입력해\s*주세요|입력\s*후|발급\s*후|발급받|등록하세요|등록\s*후)/i.test(
      text,
    )
  ) {
    apiKeyField = true;
  }
  if (/(카드\s*번호를?\s*입력|결제\s*정보를?\s*입력|카드\s*정보를?\s*입력)/.test(text)) {
    paymentField = true;
  }

  const simulationNotice =
    /시뮬레이션\s*범위/.test(combined) ||
    /(시뮬레이션)[^.\n]{0,24}(범위|명시|표기|표시)/.test(combined) ||
    /(명시|표기)[^.\n]{0,12}시뮬레이션/.test(combined) ||
    /simulation\s*(scope|notice|data|mode\s*notice)/i.test(combined);

  const exampleDataNotice = /(예시\s*데이터|샘플\s*데이터|데모\s*데이터|가상\s*데이터|예시\s*결과|demo\s*data|sample\s*data)/i.test(
    combined,
  );

  const interactiveCount =
    (html.match(/<(button|a\b|input|select|textarea)\b/gi) ?? []).length;

  return {
    title,
    description,
    text,
    heading,
    fields,
    passwordField,
    paymentField,
    apiKeyField,
    simulationNotice,
    exampleDataNotice,
    interactiveCount,
  };
}

const ERROR_TITLE_RE = /^(404\b|not\s*found\b|page\s*not\s*found\b|오류|에러|error\b|찾을\s*수\s*없|존재하지\s*않)/i;

export function analyzeUrlProbe(probe: UrlProbe): UrlAnalysis {
  const info = probe.html ? inspectHtml(probe.html) : null;
  const checks: UrlCheckRow[] = [];
  const guidance: string[] = [];

  const https = !!probe.finalUrl && probe.finalUrl.toLowerCase().startsWith('https://');
  const responseTimeMs = probe.responseTimeMs;
  const slow = responseTimeMs != null && responseTimeMs > 3000;
  const statusOk = probe.ok && probe.status != null && probe.status >= 200 && probe.status < 400;
  const ctype = (probe.contentType ?? '').toLowerCase();
  const isHtmlContentType =
    ctype === '' || ctype.includes('text/html') || ctype.includes('application/xhtml+xml');
  const nonHtml = probe.ok && probe.html == null && !isHtmlContentType;

  const titleText = info ? `${info.title} ${info.heading}` : '';
  const errorPage =
    !probe.ok ||
    (probe.status != null && probe.status >= 400) ||
    (info != null && (ERROR_TITLE_RE.test(titleText.trim()) || /page not found|페이지를 찾을 수 없/i.test(info.text.slice(0, 400))));

  const passwordField = info?.passwordField ?? false;
  const paymentField = info?.paymentField ?? false;
  const apiKeyField = info?.apiKeyField ?? false;

  const loginWall =
    passwordField ||
    (info != null &&
      /(로그인|회원가입|sign\s*in|log\s*in)\s*(이|을)?\s*(필요|해야|후에|후\s)/i.test(info.text) &&
      info.text.length < 1200);

  const simulationNotice = info?.simulationNotice ?? false;
  const exampleDataNotice = info?.exampleDataNotice ?? false;
  const textLength = info ? info.text.length : 0;
  const interactiveCount = info?.interactiveCount ?? 0;
  const coreContent = info != null && (textLength >= 100 || (textLength >= 30 && interactiveCount >= 2));

  // 1) 접속 상태
  if (probe.ok && statusOk) {
    checks.push({
      id: 'http',
      label: '접속 상태',
      status: 'pass',
      detail: `HTTP ${probe.status}${probe.statusText ? ` ${probe.statusText}` : ''}`,
    });
  } else if (probe.status != null && probe.status >= 400) {
    checks.push({
      id: 'http',
      label: '접속 상태',
      status: 'fail',
      detail: `HTTP ${probe.status}${probe.statusText ? ` ${probe.statusText}` : ''} — 오류 페이지`,
    });
    guidance.push('링크가 운영 주소가 맞는지 확인하고, 배포가 살아 있는지 다시 확인하세요.');
  } else {
    checks.push({
      id: 'http',
      label: '접속 상태',
      status: 'fail',
      detail: probe.error ? `접속 실패 — ${probe.error}` : '접속 실패 — 응답을 받지 못했습니다',
    });
    guidance.push('URL 오타·배포 상태·방화벽 설정을 확인한 뒤 다시 검증하세요. (자동 검사가 차단된 경우 직접 열어 확인)');
  }

  // 2) HTTPS
  if (https) {
    checks.push({ id: 'https', label: 'HTTPS 보안 연결', status: 'pass', detail: 'https 사용' });
  } else if (probe.ok) {
    checks.push({ id: 'https', label: 'HTTPS 보안 연결', status: 'warn', detail: 'http(비보안) 주소 — 브라우저 경고가 뜰 수 있습니다' });
    guidance.push('https 주소로 배포하고 그 링크를 제출하세요.');
  } else {
    checks.push({ id: 'https', label: 'HTTPS 보안 연결', status: 'warn', detail: '확인 불가' });
  }

  // 3) 응답 시간
  if (responseTimeMs == null) {
    checks.push({ id: 'speed', label: '응답 시간', status: 'warn', detail: '측정하지 못했습니다' });
  } else if (slow) {
    checks.push({ id: 'speed', label: '응답 시간', status: 'warn', detail: `${responseTimeMs}ms — 3초 이상(콜드스타트·지연 확인)` });
    guidance.push('응답이 3초를 넘습니다. 콜드스타트를 줄이거나 주기적 헬스체크를 설정하세요.');
  } else {
    checks.push({ id: 'speed', label: '응답 시간', status: 'pass', detail: `${responseTimeMs}ms (3초 이내)` });
  }

  // 4) 리다이렉트
  if (probe.redirects.length > 0) {
    checks.push({
      id: 'redirect',
      label: '리다이렉트',
      status: 'pass',
      detail: `${probe.redirects.length}회 이동 후 최종 주소 ${probe.finalUrl ?? ''}`,
    });
  } else {
    checks.push({ id: 'redirect', label: '리다이렉트', status: 'pass', detail: '없음' });
  }

  // 5) HTML 여부
  if (!probe.ok && probe.html == null) {
    checks.push({ id: 'html', label: 'HTML 페이지', status: 'fail', detail: '응답이 없어 확인하지 못했습니다' });
  } else if (nonHtml) {
    checks.push({ id: 'html', label: 'HTML 페이지', status: 'fail', detail: `HTML 문서가 아닙니다 (Content-Type: ${probe.contentType ?? '알 수 없음'})` });
    guidance.push('브라우저에서 바로 열리는 HTML 페이지(배포 URL)를 제출하세요. 파일 다운로드 링크는 심사위원이 체험할 수 없습니다.');
  } else {
    checks.push({ id: 'html', label: 'HTML 페이지', status: 'pass', detail: 'HTML 문서 확인' });
  }

  // 6) 로그인 벽
  if (!info) {
    checks.push({ id: 'login', label: '로그인 벽', status: 'fail', detail: '화면을 확인하지 못해 판정할 수 없습니다' });
  } else if (loginWall) {
    checks.push({
      id: 'login',
      label: '로그인 벽',
      status: 'fail',
      detail: passwordField ? '비밀번호 입력 필드 감지 — 로그인 후에만 들어갈 수 있습니다' : '로그인을 요구하는 첫 화면 — 로그인 없이 체험할 수 없습니다',
    });
    guidance.push('로그인 없이 바로 들어가는 데모 모드(예: 첫 화면의 "체험하기")를 기본으로 열리게 하세요.');
  } else {
    checks.push({ id: 'login', label: '로그인 벽', status: 'pass', detail: '로그인·회원가입 입력 필드 감지 안 됨' });
  }

  // 7) 결제
  if (!info) {
    checks.push({ id: 'payment', label: '결제·카드 입력', status: 'warn', detail: '확인하지 못했습니다' });
  } else if (paymentField) {
    checks.push({ id: 'payment', label: '결제·카드 입력', status: 'fail', detail: '결제·카드 정보 입력 필드 감지' });
    guidance.push('심사위원이 결제 정보를 입력하지 않아도 모든 핵심 기능을 체험하는 무료·가상 결제 모드를 기본으로 두세요.');
  } else {
    checks.push({ id: 'payment', label: '결제·카드 입력', status: 'pass', detail: '결제 입력 필드 감지 안 됨' });
  }

  // 8) API 키 입력
  if (!info) {
    checks.push({ id: 'apikey', label: '개인 API 키 입력', status: 'warn', detail: '확인하지 못했습니다' });
  } else if (apiKeyField) {
    checks.push({ id: 'apikey', label: '개인 API 키 입력', status: 'fail', detail: 'API 키·토큰 입력 필드 또는 입력 안내 감지' });
    guidance.push('개인 API 키를 입력하지 않아도 동작하도록 서버 측 키와 데모 모드를 제공하세요.');
  } else {
    checks.push({ id: 'apikey', label: '개인 API 키 입력', status: 'pass', detail: 'API 키 입력 필드 감지 안 됨' });
  }

  // 9) 시뮬레이션 표기
  if (!info) {
    checks.push({ id: 'simulation', label: '시뮬레이션 범위 표기', status: 'warn', detail: '확인하지 못했습니다' });
  } else if (simulationNotice) {
    checks.push({ id: 'simulation', label: '시뮬레이션 범위 표기', status: 'pass', detail: '시뮬레이션 범위 표기 감지' });
  } else {
    checks.push({ id: 'simulation', label: '시뮬레이션 범위 표기', status: 'warn', detail: '표기 감지 안 됨 — 시뮬레이션하는 경우 그 범위를 화면에 명시해야 합니다' });
    guidance.push('화면 상단에 "시뮬레이션 범위" 안내를 표시하세요. AI 응답·일부 처리를 시뮬레이션하면 그 범위를 명시해야 합니다.');
  }

  // 10) 예시 데이터 표기
  if (!info) {
    checks.push({ id: 'example', label: '예시 데이터 구분 표기', status: 'warn', detail: '확인하지 못했습니다' });
  } else if (exampleDataNotice) {
    checks.push({ id: 'example', label: '예시 데이터 구분 표기', status: 'pass', detail: '예시 데이터 표기 감지' });
  } else {
    checks.push({ id: 'example', label: '예시 데이터 구분 표기', status: 'warn', detail: '표기 감지 안 됨 — 예시 데이터는 실제 데이터와 구분해 표시해야 합니다' });
    guidance.push('데모에 "예시 데이터" 배지를 붙여 실제 데이터와 구분해 표시하세요.');
  }

  // 11) 핵심 콘텐츠
  if (!info) {
    checks.push({ id: 'core', label: '첫 화면 콘텐츠·조작 요소', status: 'warn', detail: '확인하지 못했습니다' });
  } else if (coreContent) {
    checks.push({
      id: 'core',
      label: '첫 화면 콘텐츠·조작 요소',
      status: 'pass',
      detail: `본문 ${textLength}자 · 버튼/링크/입력 ${interactiveCount}개`,
    });
  } else {
    checks.push({
      id: 'core',
      label: '첫 화면 콘텐츠·조작 요소',
      status: 'warn',
      detail: `본문 ${textLength}자 · 조작 요소 ${interactiveCount}개 — 첫 화면이 비어 보일 수 있습니다`,
    });
    guidance.push('첫 화면에 핵심 기능과 "체험하기" 버튼이 바로 보이도록 구성하세요. (JavaScript 렌더링 전 정적 HTML 기준 검사)');
  }

  // 종합 판정
  const fails = checks.filter((c) => c.status === 'fail');
  const warns = checks.filter((c) => c.status === 'warn');

  let verdict: UrlVerdict;
  let tone: 'ok' | 'warn' | 'danger';
  let summary: string;

  if (fails.length > 0) {
    verdict = '체험 불가';
    tone = 'danger';
    if (!probe.ok && probe.error && probe.status == null) {
      summary = `체험 불가 — ${probe.error}`;
    } else if (!probe.ok || (probe.status != null && probe.status >= 400)) {
      summary = '체험 불가 — 접속할 수 없거나 오류 페이지가 반환됩니다.';
    } else if (nonHtml) {
      summary = '체험 불가 — 브라우저에서 열리는 HTML 페이지가 아닙니다.';
    } else if (loginWall && passwordField) {
      summary = '체험 불가 — 비밀번호 입력 필드가 감지되어 심사위원이 로그인 후에만 접근할 수 있습니다.';
    } else if (loginWall) {
      summary = '체험 불가 — 첫 화면이 로그인을 요구해 로그인 없이 체험할 수 없습니다.';
    } else if (paymentField) {
      summary = '체험 불가 — 결제·카드 정보 입력 필드가 감지되었습니다.';
    } else if (apiKeyField) {
      summary = '체험 불가 — 개인 API 키·토큰 입력 필드가 감지되었습니다.';
    } else {
      summary = '체험 불가 — 체험 조건을 충족하지 못하는 항목이 있습니다.';
    }
  } else if (warns.length > 0) {
    verdict = '주의';
    tone = 'warn';
    if (!simulationNotice && !exampleDataNotice) {
      summary = '주의 — 접속은 되지만 시뮬레이션 범위·예시 데이터 표기가 감지되지 않았습니다.';
    } else if (!simulationNotice) {
      summary = '주의 — 시뮬레이션 범위 표기가 감지되지 않았습니다.';
    } else if (!exampleDataNotice) {
      summary = '주의 — 예시 데이터 구분 표기가 감지되지 않았습니다.';
    } else if (slow) {
      summary = '주의 — 접속은 되지만 응답이 3초를 넘습니다.';
    } else {
      summary = '주의 — 접속은 되지만 확인이 필요한 항목이 있습니다.';
    }
  } else {
    verdict = '체험 가능';
    tone = 'ok';
    summary = '체험 가능 — 별도 설치·로그인·결제·개인 API 키 입력 없이 접속해 핵심 기능을 체험할 수 있습니다.';
  }

  const flags: UrlFlags = {
    loginWall,
    passwordField,
    paymentField,
    apiKeyField,
    simulationNotice,
    exampleDataNotice,
    errorPage,
    coreContent,
    https,
    slow,
    nonHtml,
  };

  const evidence: UrlEvidence = {
    title: info?.title ?? '',
    description: info?.description ?? '',
    textSnippet: info ? info.text.replace(/\s+/g, ' ').slice(0, MAX_TEXT_SNIPPET) : '',
    fields: info?.fields.slice(0, 12) ?? [],
    textLength,
    interactiveCount,
  };

  return { verdict, tone, summary, checks, guidance, evidence, flags };
}

/** 빠른 테스트용 프리셋 (실제 배포 도메인 기준) */
export interface UrlPreset {
  label: string;
  url: string;
  expectation: string;
}
export const URL_PRESETS: UrlPreset[] = [
  { label: '정상 예시 · 서밋체커', url: 'https://submitcheck-app.pages.dev/', expectation: '체험 가능 예상' },
  { label: '로그인 벽 예시 · GitHub 로그인', url: 'https://github.com/login', expectation: '체험 불가 예상' },
  { label: '404 예시 · 없는 주소', url: 'https://submitcheck-app.pages.dev/this-page-does-not-exist', expectation: '체험 불가 예상' },
  { label: '표기 없음 예시 · example.com', url: 'https://example.com/', expectation: '주의 예상' },
];
