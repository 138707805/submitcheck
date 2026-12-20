import { useState } from 'react';
import AdminQueue from './components/AdminQueue';
import DocDoctor from './components/DocDoctor';
import LinkDoctor from './components/LinkDoctor';

type Mode = 'participant' | 'admin';
type Tool = 'doc' | 'link';

export default function App() {
  const [mode, setMode] = useState<Mode>('participant');
  const [tool, setTool] = useState<Tool>('doc');

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-inner">
          <button
            type="button"
            className="brand"
            onClick={() => {
              setMode('participant');
              setTool('doc');
            }}
            aria-label="서밋체커 처음으로"
          >
            <span className="brand-mark" aria-hidden="true">
              ✓
            </span>
            <span className="brand-text">
              <b>서밋체커</b>
              <small>SubmitCheck · 제출 전 AI 규정·누락·감점 사전 점검기</small>
            </span>
          </button>
          <div className="mode-switch" role="tablist" aria-label="모드 전환">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'participant'}
              className={mode === 'participant' ? 'on' : ''}
              data-testid="mode-participant"
              onClick={() => setMode('participant')}
            >
              참가자 모드
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'admin'}
              className={mode === 'admin' ? 'on' : ''}
              data-testid="mode-admin"
              onClick={() => setMode('admin')}
            >
              운영진 모드
            </button>
          </div>
        </div>
      </header>

      <nav className="tool-tabs" aria-label="핵심 기능" hidden={mode !== 'participant'}>
        <div className="tool-tabs-inner">
          <button
            type="button"
            className={tool === 'doc' ? 'on' : ''}
            data-testid="tool-doc"
            onClick={() => setTool('doc')}
          >
            <b>① 문서 닥터</b>
            <small>기획서 PDF 사전 진단 · 보완 제안</small>
          </button>
          <button
            type="button"
            className={tool === 'link' ? 'on' : ''}
            data-testid="tool-link"
            onClick={() => setTool('link')}
          >
            <b>② 링크 닥터</b>
            <small>프로토타입 URL 체험 조건 검증</small>
          </button>
          <button type="button" data-testid="tool-admin-queue" onClick={() => setMode('admin')}>
            <b>③ 픽스 &amp; 큐</b>
            <small>운영진 형식 검수 큐 · 승인 후 안내 문안</small>
          </button>
        </div>
      </nav>

      <main className="main">
        <div style={{ display: mode === 'participant' && tool === 'doc' ? undefined : 'none' }}>
          <DocDoctor />
        </div>
        <div style={{ display: mode === 'participant' && tool === 'link' ? undefined : 'none' }}>
          <LinkDoctor />
        </div>
        {mode === 'admin' && <AdminQueue />}
      </main>

      <footer className="app-footer">
        <div className="footer-inner">
          <span>서밋체커 (SubmitCheck) — DACON 월간 해커톤: HUMAN IN THE LOOP 체험판</span>
          <span>로그인·설치·결제·개인 API 키 입력 없이 체험 · 예시 데이터와 시뮬레이션 범위는 화면에 표시됩니다</span>
        </div>
      </footer>
    </div>
  );
}
