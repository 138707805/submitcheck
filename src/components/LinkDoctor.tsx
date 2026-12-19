import { useState } from 'react';
import type { FormEvent } from 'react';
import { URL_PRESETS, type UrlAnalysis, type UrlProbe } from '../../shared/urlLogic';
import { fallbackForUrl } from '../lib/urlFallback';
import { Badge, VerdictPill } from './ui';

interface LinkResult {
  probe: UrlProbe;
  analysis: UrlAnalysis;
  fallback: boolean;
  matchedPreset?: boolean;
}

export default function LinkDoctor() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LinkResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runCheck = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setError('검사할 URL을 입력해 주세요.');
      return;
    }
    const target = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    setUrl(target);
    setError(null);
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch(`/api/check-url?url=${encodeURIComponent(target)}`);
      const ct = res.headers.get('content-type') ?? '';
      if (!ct.includes('application/json')) throw new Error('api-unavailable');
      const data = (await res.json()) as {
        ok: boolean;
        error?: string;
        probe?: UrlProbe;
        analysis?: UrlAnalysis;
      };
      if (!data.ok || !data.probe || !data.analysis) {
        setError(data.error ?? 'URL을 검사하지 못했습니다.');
        return;
      }
      setResult({ probe: data.probe, analysis: data.analysis, fallback: false });
    } catch {
      // 서버 검사 API를 쓸 수 없을 때의 깔끔한 폴백 — 예시 데이터임을 화면에 명확히 표시한다.
      const fb = fallbackForUrl(target, new Date().toISOString());
      setResult({ probe: fb.probe, analysis: fb.analysis, fallback: true, matchedPreset: fb.matchedPreset });
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runCheck(url);
  };

  return (
    <section className="linkdoctor" aria-label="링크 닥터 — 프로토타입 URL 자동 검증">
      <div className="hero card">
        <div className="hero-eyebrow">
          <Badge tone="engine">실제 HTTP 검사 · Pages Function /api/check-url</Badge>
          <Badge tone="sim">HTML 텍스트 기반 · 스크린샷은 규칙+시뮬레이션 범위</Badge>
        </div>
        <h1>프로토타입 URL, 심사위원이 정말 체험할 수 있나요?</h1>
        <p className="hero-sub">
          배포 URL을 실제로 접속해 <b>상태 코드·응답 시간·리다이렉트</b>를 확인하고, HTML에서{' '}
          <b>로그인 벽·결제 입력·개인 API 키 입력·시뮬레이션/예시 데이터 표기</b>를 찾아{' '}
          <b>체험 가능 / 주의 / 체험 불가</b>로 판정합니다.
        </p>
      </div>

      <form className="card url-form" onSubmit={onSubmit}>
        <label htmlFor="url-input" className="sr-only">
          검증할 프로토타입 URL
        </label>
        <div className="url-input-row">
          <input
            id="url-input"
            type="url"
            inputMode="url"
            className="url-input"
            data-testid="url-input"
            placeholder="https://내-프로토타입.pages.dev"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            autoComplete="off"
          />
          <button type="submit" className="btn btn-primary btn-lg" data-testid="check-url-btn" disabled={loading}>
            {loading ? '검사 중…' : 'URL 검증'}
          </button>
        </div>
        <div className="preset-row">
          <span className="muted small">빠른 테스트 프리셋:</span>
          {URL_PRESETS.map((p, i) => (
            <button
              key={p.url}
              type="button"
              className="chip preset-chip"
              data-testid={`preset-url-${i}`}
              disabled={loading}
              onClick={() => void runCheck(p.url)}
              title={`${p.url} — ${p.expectation}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {error && (
          <div className="alert alert-danger" role="alert" data-testid="url-error">
            {error}
          </div>
        )}
        <p className="muted small">
          안전장치 — http/https만 검사, 사설 IP·로컬호스트 차단, 리다이렉트 5회 제한, 15초 타임아웃, HTML 300KB까지만 읽음.
        </p>
      </form>

      {loading && (
        <div className="card checking-card" data-testid="url-checking" aria-live="polite">
          <div className="spinner" aria-hidden="true" />
          <h2>URL에 접속해 HTML을 확인하고 있습니다…</h2>
          <p className="muted">상태 코드 · 응답 시간 · 리다이렉트 · 로그인/결제/API 키 입력 필드 · 시뮬레이션 표기</p>
        </div>
      )}

      {result && (
        <div className="card url-result" data-testid="url-result" data-verdict={result.analysis.verdict}>
          {result.fallback && (
            <div className="alert alert-warn" role="status" data-testid="fallback-banner">
              서버 검사 API에 연결할 수 없어 <b>예시 데이터(규칙+시뮬레이션 범위)</b>로 표시합니다.
              {result.matchedPreset ? ' 프리셋 주소의 예시 결과입니다.' : ''} 배포된 https://submitcheck-app.pages.dev 에서는 실제 HTTP
              검사가 동작합니다.
            </div>
          )}
          <div className={`verdict-card verdict-${result.analysis.tone}`}>
            <div className="verdict-top">
              <VerdictPill verdict={result.analysis.verdict} />
              <div className="verdict-badges">
                {result.fallback ? (
                  <Badge tone="example">예시 데이터 · 규칙+시뮬레이션 범위</Badge>
                ) : (
                  <Badge tone="engine">실제 HTTP 검사 · {new Date(result.probe.checkedAt).toLocaleString('ko-KR')}</Badge>
                )}
              </div>
            </div>
            <h2>{result.analysis.summary}</h2>
            <dl className="url-meta">
              <div>
                <dt>최종 URL</dt>
                <dd data-testid="url-final">{result.probe.finalUrl ?? result.probe.requestedUrl}</dd>
              </div>
              <div>
                <dt>HTTP 상태</dt>
                <dd>{result.probe.status != null ? `${result.probe.status} ${result.probe.statusText ?? ''}` : '확인 불가'}</dd>
              </div>
              <div>
                <dt>응답 시간</dt>
                <dd>{result.probe.responseTimeMs != null ? `${result.probe.responseTimeMs}ms` : '확인 불가'}</dd>
              </div>
              <div>
                <dt>리다이렉트</dt>
                <dd>{result.probe.redirects.length > 0 ? `${result.probe.redirects.length}회` : '없음'}</dd>
              </div>
            </dl>
          </div>

          <div className="url-result-grid">
            <div>
              <h3>검사 항목별 결과</h3>
              <ul className="url-checks" data-testid="url-checks">
                {result.analysis.checks.map((c) => (
                  <li key={c.id} className={`url-check ${c.status}`} data-status={c.status}>
                    <span className="url-check-icon" aria-hidden="true">
                      {c.status === 'pass' ? '✓' : c.status === 'warn' ? '!' : '▲'}
                    </span>
                    <div>
                      <b>{c.label}</b>
                      <small>{c.detail}</small>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3>증거 — HTML 텍스트에서 확인한 내용</h3>
              <div className="evidence-box">
                {result.analysis.evidence.title && (
                  <p>
                    <span className="ev-k">title</span> {result.analysis.evidence.title}
                  </p>
                )}
                {result.analysis.evidence.description && (
                  <p>
                    <span className="ev-k">description</span> {result.analysis.evidence.description}
                  </p>
                )}
                {result.analysis.evidence.fields.length > 0 && (
                  <div className="ev-fields">
                    <span className="ev-k">입력 필드</span>
                    {result.analysis.evidence.fields.map((f, i) => (
                      <span key={`${f}-${i}`} className="rule-chip">
                        {f}
                      </span>
                    ))}
                  </div>
                )}
                {result.analysis.evidence.textSnippet && (
                  <pre className="evidence-text">{result.analysis.evidence.textSnippet}</pre>
                )}
                {!result.analysis.evidence.title &&
                  !result.analysis.evidence.textSnippet &&
                  result.analysis.evidence.fields.length === 0 && <p className="muted small">표시할 HTML 증거가 없습니다.</p>}
              </div>

              {result.analysis.guidance.length > 0 && (
                <div className="guidance-box" data-testid="url-guidance">
                  <h3>고치는 방법</h3>
                  <ol>
                    {result.analysis.guidance.map((g) => (
                      <li key={g}>{g}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </div>
          <p className="muted small">
            검사 범위: HTML 텍스트 기반(JavaScript 렌더링 전). 실제 브라우저 스크린샷·모바일 렌더링·LLM 의미 판단은 이 체험판에서
            시뮬레이션 범위로 표시하며, 판정은 참고 자료입니다. 최종 제출 판단은 참가자의 몫입니다.
          </p>
        </div>
      )}
    </section>
  );
}
