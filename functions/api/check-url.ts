/**
 * 링크 닥터 — Cloudflare Pages Function  GET/POST /api/check-url
 *
 * 실제 HTTP/HTTPS 접속으로 상태 코드·응답 시간·리다이렉트·HTML 텍스트를 검사한다.
 * (로그인 벽·결제·API 키 입력 필드·시뮬레이션/예시 데이터 표기 여부는 HTML 기반)
 *
 * 안전장치: http/https만 허용, 사설 IP·로컬호스트·클라우드 메타데이터 차단(DoH 조회 포함),
 *           리다이렉트 최대 5회, 본문 최대 300KB만 읽음, 파일 다운로드 없음, 15초 타임아웃.
 */

import { analyzeUrlProbe, type UrlProbe } from '../../shared/urlLogic';

interface PagesContext {
  request: Request;
}

const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 13000;
const MAX_BODY_BYTES = 300 * 1024;
const USER_AGENT = 'SubmitCheck-LinkDoctor/1.0 (+https://submitcheck-app.pages.dev)';

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function isPrivateIpv4(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if ([a, b, Number(m[3]), Number(m[4])].some((n) => n < 0 || n > 255)) return false;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === 'metadata.google.internal' || h === 'instance-data') return true;
  if (h === '::1' || h === '::' || h === '0:0:0:0:0:0:0:1') return true;
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:127.')) return true;
  if (isPrivateIpv4(h)) return true;
  return false;
}

async function resolveIps(host: string): Promise<string[]> {
  try {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`, {
      headers: { accept: 'application/dns-json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { Answer?: { data: string; type: number }[] };
    return (data.Answer ?? []).filter((a) => a.type === 1 || a.type === 28).map((a) => a.data);
  } catch {
    return [];
  }
}

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) {
    const text = await res.text();
    return text.slice(0, maxBytes);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  try {
    await reader.cancel();
  } catch {
    /* 이미 닫힌 스트림 */
  }
  const out = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const room = Math.min(chunk.byteLength, maxBytes - offset);
    if (room <= 0) break;
    out.set(chunk.subarray(0, room), offset);
    offset += room;
  }
  return new TextDecoder('utf-8').decode(out);
}

class BlockedUrlError extends Error {}

async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedUrlError('URL 형식이 올바르지 않습니다.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BlockedUrlError('http 또는 https 주소만 검사할 수 있습니다.');
  }
  if (url.username || url.password) {
    throw new BlockedUrlError('로그인이 포함된 주소는 검사할 수 없습니다.');
  }
  if (isPrivateHost(url.hostname)) {
    throw new BlockedUrlError('사설망·로컬 주소는 검사할 수 없습니다.');
  }
  // 도메인 이름이면 DNS 응답이 사설 IP인지 확인한다(SSRF 방지). DoH 조회 실패 시에는 호스트 이름 검사만 적용한다.
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname) && !url.hostname.includes(':')) {
    const ips = await resolveIps(url.hostname);
    for (const ip of ips) {
      if (isPrivateIpv4(ip) || ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80')) {
        throw new BlockedUrlError('사설망 주소로 연결되는 도메인은 검사할 수 없습니다.');
      }
    }
  }
  return url;
}

async function probeUrl(rawUrl: string): Promise<UrlProbe> {
  const started = performance.now();
  const checkedAt = new Date().toISOString();
  const requestedUrl = rawUrl;
  let current: URL;
  try {
    current = await assertPublicUrl(rawUrl);
  } catch (e) {
    return {
      requestedUrl,
      finalUrl: null,
      ok: false,
      status: null,
      responseTimeMs: Math.round(performance.now() - started),
      redirects: [],
      contentType: null,
      html: null,
      error: e instanceof Error ? e.message : '검사할 수 없는 주소입니다.',
      checkedAt,
      probeKind: 'live',
    };
  }

  const redirects: string[] = [];
  let status: number | null = null;
  let statusText = '';
  let contentType: string | null = null;
  let html: string | null = null;
  let error: string | undefined;
  let ok = false;
  let finalUrl = current.toString();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'accept-language': 'ko-KR,ko;q=0.9,en;q=0.5',
        },
        signal: controller.signal,
      });
    } catch (e) {
      const err = e as { name?: string; message?: string };
      error = err?.name === 'AbortError' ? '15초 안에 응답이 없습니다(타임아웃)' : '접속할 수 없습니다(네트워크 오류 또는 차단)';
      ok = false;
      break;
    } finally {
      clearTimeout(timer);
    }

    status = res.status;
    statusText = res.statusText;
    const location = res.headers.get('location');
    if (status >= 300 && status < 400 && location) {
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
      if (hop === MAX_REDIRECTS) {
        error = '리다이렉트가 5회를 넘습니다(순환 의심)';
        ok = false;
        break;
      }
      redirects.push(current.toString());
      let next: URL;
      try {
        next = new URL(location, current);
        next = await assertPublicUrl(next.toString());
      } catch (e) {
        error = e instanceof Error ? e.message : '리다이렉트 대상 주소를 검사할 수 없습니다.';
        ok = false;
        break;
      }
      current = next;
      finalUrl = current.toString();
      continue;
    }

    finalUrl = current.toString();
    contentType = res.headers.get('content-type');
    info: {
      const ct = (contentType ?? '').toLowerCase();
      ok = status >= 200 && status < 400;
      if (ok && (ct.includes('text/html') || ct.includes('application/xhtml+xml') || ct === '')) {
        try {
          html = await readLimited(res, MAX_BODY_BYTES);
        } catch {
          html = null;
          error = '응답 본문을 읽지 못했습니다.';
        }
      } else {
        try {
          await res.body?.cancel();
        } catch {
          /* ignore */
        }
      }
    }
    break;
  }

  return {
    requestedUrl,
    finalUrl: error && !ok ? null : finalUrl,
    ok,
    status,
    statusText,
    responseTimeMs: Math.round(performance.now() - started),
    redirects,
    contentType,
    html,
    error,
    checkedAt,
    probeKind: 'live',
  };
}

async function handle(rawUrl: string | null | undefined): Promise<Response> {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) {
    return json({ ok: false, error: '검사할 URL을 입력해 주세요.' }, 400);
  }
  if (trimmed.length > 500) {
    return json({ ok: false, error: 'URL이 너무 깁니다(500자 이하).' }, 400);
  }
  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;
  try {
    const probe = await probeUrl(normalized);
    const analysis = analyzeUrlProbe(probe);
    return json({ ok: true, probe, analysis });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : '검사 중 오류가 발생했습니다.' }, 500);
  }
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  return handle(url.searchParams.get('url'));
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  try {
    const body = (await context.request.json()) as { url?: string };
    return handle(body?.url);
  } catch {
    return json({ ok: false, error: '요청 본문이 올바르지 않습니다.' }, 400);
  }
}
