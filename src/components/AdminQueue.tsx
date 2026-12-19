import { useMemo, useState } from 'react';
import {
  EXAMPLE_SUBMISSIONS,
  buildNoticeDraft,
  loadAdminState,
  loadOwnQueue,
  saveAdminState,
  type AdminState,
  type QueueSubmission,
} from '../lib/admin';
import { runAiNotice } from '../lib/ai';
import { Badge, downloadText } from './ui';

type StatusFilter = 'all' | '확인 필요' | '통과 추정' | '승인' | '제외';
type IssueFilter = 'all' | '용량·쪽수' | '구성 누락' | '세부 요구' | '금지 문구' | 'URL 오류';

interface AiNoticeState {
  status: 'loading' | 'ok' | 'fallback';
  text?: string;
  modelLabel?: string;
  latencyMs?: number;
  error?: string;
}

const ISSUE_FILTERS: IssueFilter[] = ['all', '용량·쪽수', '구성 누락', '세부 요구', '금지 문구', 'URL 오류'];

function issueCategory(sub: QueueSubmission): IssueFilter {
  switch (sub.issueType) {
    case '용량 초과':
    case '쪽수 초과':
      return '용량·쪽수';
    case '필수 구성 누락':
      return '구성 누락';
    case '세부 요구 누락':
      return '세부 요구';
    case '금지 문구 의심':
      return '금지 문구';
    case 'URL 오류':
      return 'URL 오류';
    default:
      return 'all';
  }
}

export default function AdminQueue() {
  const [adminState, setAdminState] = useState<AdminState>(() => loadAdminState());
  const [ownQueue] = useState<QueueSubmission[]>(() => loadOwnQueue());
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('확인 필요');
  const [issueFilter, setIssueFilter] = useState<IssueFilter>('all');
  const [aiNotices, setAiNotices] = useState<Record<string, AiNoticeState>>({});
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const ownConfirmed = loadOwnQueue().find((s) => s.status === '확인 필요');
    return ownConfirmed?.id ?? EXAMPLE_SUBMISSIONS.find((s) => s.status === '확인 필요')?.id ?? null;
  });

  const all = useMemo(() => [...ownQueue, ...EXAMPLE_SUBMISSIONS], [ownQueue]);

  const stats = useMemo(() => {
    let pass = 0;
    let need = 0;
    let approved = 0;
    let excluded = 0;
    for (const s of all) {
      const d = adminState[s.id]?.decision;
      if (d === 'approved') approved++;
      else if (d === 'excluded') excluded++;
      else if (s.status === '확인 필요') need++;
      else pass++;
    }
    return { total: all.length, pass, need, approved, excluded };
  }, [all, adminState]);

  const filtered = useMemo(() => {
    return all.filter((s) => {
      const d = adminState[s.id]?.decision;
      if (statusFilter === '승인' && d !== 'approved') return false;
      if (statusFilter === '제외' && d !== 'excluded') return false;
      if (statusFilter === '확인 필요' && !(d == null && s.status === '확인 필요')) return false;
      if (statusFilter === '통과 추정' && !(d == null && s.status === '통과 추정')) return false;
      if (issueFilter !== 'all' && issueCategory(s) !== issueFilter) return false;
      return true;
    });
  }, [all, adminState, statusFilter, issueFilter]);

  const selected = selectedId ? all.find((s) => s.id === selectedId) ?? null : null;
  const selectedDecision = selected ? adminState[selected.id] : undefined;

  const decide = (id: string, kind: 'approved' | 'excluded') => {
    setAdminState((prev) => {
      const next: AdminState = {
        ...prev,
        [id]: { ...prev[id], decision: kind, decidedAt: new Date().toISOString() },
      };
      saveAdminState(next);
      return next;
    });
  };

  const updateDraft = (id: string, text: string) => {
    setAdminState((prev) => {
      const next: AdminState = { ...prev, [id]: { ...prev[id], decision: prev[id]?.decision ?? 'approved', decidedAt: prev[id]?.decidedAt ?? new Date().toISOString(), draft: text } };
      saveAdminState(next);
      return next;
    });
  };

  /** 운영진이 [승인]한 건에 대해서만 호출된다 — Workers AI 맞춤 보완 안내 문안 초안 */
  const generateAiNotice = (sub: QueueSubmission) => {
    setAiNotices((prev) => ({ ...prev, [sub.id]: { status: 'loading' } }));
    void runAiNotice(sub).then((res) => {
      setAiNotices((prev) => ({
        ...prev,
        [sub.id]:
          res.ok && res.source === 'workers-ai' && res.data && 'notice' in res.data
            ? { status: 'ok', text: res.data.notice, modelLabel: res.modelLabel, latencyMs: res.latencyMs }
            : { status: 'fallback', error: res.error ?? 'Workers AI 호출에 실패했습니다. 규칙 엔진 초안을 사용하세요.' },
      }));
    });
  };

  const approvedList = all.filter((s) => adminState[s.id]?.decision === 'approved');

  const draftValue = (sub: QueueSubmission): string => adminState[sub.id]?.draft ?? buildNoticeDraft(sub);

  const exportApproved = () => {
    if (approvedList.length === 0) return;
    const lines: string[] = [];
    lines.push('# 서밋체커 운영진 승인 목록 — 보완 안내 문안 초안');
    lines.push('');
    lines.push(`- 승인 ${approvedList.length}건 · ${new Date().toLocaleString('ko-KR')}`);
    lines.push('- 운영진이 승인한 건에 대해서만 문안이 포함됩니다. 발송은 운영진이 직접 확정하며 서밋체커는 자동 발송하지 않습니다.');
    lines.push('');
    for (const s of approvedList) {
      lines.push(`## ${s.id} · ${s.alias} · ${s.stage} ${s.isExample ? '(예시 데이터)' : '(실제 진단 결과)'}`);
      lines.push('');
      lines.push('```text');
      lines.push(draftValue(s));
      lines.push('```');
      lines.push('');
    }
    downloadText('서밋체커_승인목록_보완안내_초안.md', lines.join('\n'));
  };

  return (
    <section className="adminqueue" aria-label="운영진 모드 — 형식 검수 보조">
      <div className="hero card">
        <div className="hero-eyebrow">
          <Badge tone="example">예시 데이터 · 가상 제출물 40건</Badge>
          <Badge tone="sim">규칙+시뮬레이션 범위</Badge>
          <Badge tone="ai">Workers AI 맞춤 문안 실호출 · 승인 후에만</Badge>
          <Badge tone="hitl">사람이 승인한 건만 안내 초안 활성화</Badge>
        </div>
        <h1>운영진 형식 검수 보조 — 형식 미달 건만 골라, 사람이 승인합니다</h1>
        <p className="hero-sub">
          제출물을 자동 분류해 <b>형식 통과 추정</b>과 <b>확인 필요</b>로 나눈 큐입니다. 각 건의 근거(쪽 인용·URL 오류)를
          확인하고 <b>[승인]</b> 또는 <b>[제외]</b>를 누르면, <b>승인한 건에 대해서만</b> 보완 안내 문안 초안이 활성화됩니다.
          사람이 승인하지 않은 건은 어떤 안내도 나가지 않습니다.
        </p>
        <p className="muted small">
          이 큐의 40건은 예시 데이터(가상 제출물)입니다. 참가자 모드에서 실제로 진단한 문서는 &lsquo;내 진단&rsquo;으로 맨 위에 함께 표시됩니다(실동작).
        </p>
      </div>

      <div className="stat-row" data-testid="admin-stats">
        <div className="stat-card">
          <small>전체</small>
          <b>{stats.total}</b>
        </div>
        <div className="stat-card stat-ok">
          <small>통과 추정</small>
          <b>{stats.pass}</b>
        </div>
        <div className="stat-card stat-warn">
          <small>확인 필요</small>
          <b data-testid="stat-need">{stats.need}</b>
        </div>
        <div className="stat-card stat-approved">
          <small>승인</small>
          <b data-testid="stat-approved">{stats.approved}</b>
        </div>
        <div className="stat-card">
          <small>제외</small>
          <b data-testid="stat-excluded">{stats.excluded}</b>
        </div>
      </div>

      <div className="filter-rows">
        <div className="filter-row" role="tablist" aria-label="처리 상태 필터">
          {(['all', '확인 필요', '통과 추정', '승인', '제외'] as StatusFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={statusFilter === f}
              className={`chip ${statusFilter === f ? 'on' : ''}`}
              data-testid={`admin-status-${f}`}
              onClick={() => setStatusFilter(f)}
            >
              {f === 'all' ? '전체' : f}
            </button>
          ))}
        </div>
        <div className="filter-row" role="tablist" aria-label="사유 필터">
          {ISSUE_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={issueFilter === f}
              className={`chip chip-sub ${issueFilter === f ? 'on' : ''}`}
              data-testid={`admin-issue-${f}`}
              onClick={() => setIssueFilter(f)}
            >
              {f === 'all' ? '사유 전체' : f}
            </button>
          ))}
        </div>
      </div>

      <div className="admin-grid">
        <div className="queue-list" data-testid="queue-list">
          {filtered.length === 0 && (
            <div className="card empty-card">
              <p className="muted">조건에 맞는 제출물이 없습니다.</p>
              <button type="button" className="btn btn-ghost" onClick={() => { setStatusFilter('all'); setIssueFilter('all'); }}>
                필터 초기화
              </button>
            </div>
          )}
          {filtered.map((sub) => {
            const d = adminState[sub.id]?.decision;
            const active = selectedId === sub.id;
            return (
              <button
                key={sub.id}
                type="button"
                className={`queue-row ${active ? 'on' : ''} ${d === 'excluded' ? 'excluded' : ''}`}
                data-testid={`admin-row`}
                data-id={sub.id}
                onClick={() => setSelectedId(sub.id)}
              >
                <div className="queue-row-top">
                  <b className="queue-id">{sub.id}</b>
                  <span className="muted small">{sub.alias}</span>
                  {d === 'approved' && <span className="dec-chip dec-applied">승인됨</span>}
                  {d === 'excluded' && <span className="dec-chip dec-held">제외됨</span>}
                  {!d && (
                    <span className={`status-tag ${sub.status === '확인 필요' ? 'need' : 'pass'}`}>{sub.status}</span>
                  )}
                </div>
                <div className="queue-row-mid">
                  <span className="muted small">{sub.stage}</span>
                  {!sub.isExample && <Badge tone="engine">실제 진단 결과</Badge>}
                  {sub.isExample && <Badge tone="example">예시 데이터</Badge>}
                  {sub.issueType && <span className="issue-tag">{sub.issueType}</span>}
                </div>
                <p className="queue-summary">{sub.summary}</p>
              </button>
            );
          })}
        </div>

        <aside className="card queue-detail" data-testid="queue-detail" aria-live="polite">
          {!selected ? (
            <p className="muted">왼쪽 큐에서 제출물을 선택하세요.</p>
          ) : (
            <>
              <div className="detail-top">
                <div>
                  <div className="eyebrow-row">
                    <span className="queue-id-big">{selected.id}</span>
                    <Badge tone={selected.isExample ? 'example' : 'engine'}>
                      {selected.isExample ? '예시 데이터' : '실제 진단 결과(실동작)'}
                    </Badge>
                    {selected.isExample && <Badge tone="sim">규칙+시뮬레이션 범위</Badge>}
                  </div>
                  <p className="muted small">
                    {selected.alias} · {selected.stage}
                  </p>
                </div>
                {selectedDecision && (
                  <span
                    className={`dec-chip ${selectedDecision.decision === 'approved' ? 'dec-applied' : 'dec-held'}`}
                    data-testid="selected-decision"
                  >
                    {selectedDecision.decision === 'approved' ? '승인됨' : '제외됨'}
                  </span>
                )}
              </div>

              <div className={`detail-status ${selected.status === '확인 필요' ? 'need' : 'pass'}`}>
                {selected.status === '확인 필요' ? '확인 필요' : '형식 통과 추정'}
                {selected.issueType ? ` · ${selected.issueType}` : ''}
              </div>
              <p className="detail-summary">{selected.summary}</p>

              <h3>근거</h3>
              <ul className="evidence-list" data-testid="queue-evidence">
                {selected.evidence.map((ev, i) => (
                  <li key={i}>
                    {ev.page != null && <span className="page-tag">{ev.page}쪽</span>}
                    {ev.url && <span className="page-tag">{ev.url}</span>}
                    {ev.quote && <blockquote>{ev.quote}</blockquote>}
                  </li>
                ))}
              </ul>

              <div className="decision-buttons">
                <button
                  type="button"
                  className={`btn ${selectedDecision?.decision === 'approved' ? 'btn-primary' : 'btn-secondary'}`}
                  data-testid="approve-btn"
                  onClick={() => decide(selected.id, 'approved')}
                >
                  승인
                </button>
                <button
                  type="button"
                  className={`btn ${selectedDecision?.decision === 'excluded' ? 'btn-danger-ghost' : 'btn-ghost'}`}
                  data-testid="exclude-btn"
                  onClick={() => decide(selected.id, 'excluded')}
                >
                  제외
                </button>
                <span className="muted small">사람의 결정 — 자동 반려·자동 발송 없음</span>
              </div>

              <div className="draft-box">
                <h3>보완 안내 문안 초안</h3>
                {selectedDecision?.decision === 'approved' ? (
                  <>
                    <textarea
                      className="draft-input"
                      data-testid="notice-draft"
                      value={draftValue(selected)}
                      rows={10}
                      onChange={(e) => updateDraft(selected.id, e.target.value)}
                    />
                    <div className="draft-actions">
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          void navigator.clipboard?.writeText(draftValue(selected));
                        }}
                      >
                        초안 복사
                      </button>
                      <span className="muted small">문안 수정 가능 · 발송 확정은 운영진이 직접 합니다</span>
                    </div>

                    <div className="ai-notice-box" data-testid="ai-notice-box">
                      <div className="ai-fix-top">
                        <Badge tone="ai">Workers AI 실호출</Badge>
                        <span className="muted small">승인한 이 건에 대해서만, 누를 때 맞춤 문안을 생성합니다</span>
                      </div>
                      {aiNotices[selected.id]?.status === 'loading' && (
                        <p className="muted small" data-testid="ai-notice-loading">
                          Workers AI 무료 모델이 맞춤 문안을 쓰는 중…
                        </p>
                      )}
                      {aiNotices[selected.id]?.status === 'ok' && aiNotices[selected.id]?.text && (
                        <>
                          <pre className="sug-text ai-notice-text" data-testid="ai-notice-text">
                            {aiNotices[selected.id].text}
                          </pre>
                          <div className="draft-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              data-testid="ai-notice-apply"
                              onClick={() => updateDraft(selected.id, aiNotices[selected.id].text ?? '')}
                            >
                              초안에 적용
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              data-testid="ai-notice-regen"
                              onClick={() => generateAiNotice(selected)}
                            >
                              다시 생성
                            </button>
                            <span className="muted small">
                              {aiNotices[selected.id].modelLabel ?? 'Workers AI 무료 모델'} · {aiNotices[selected.id].latencyMs ?? 0}ms ·
                              사람이 검토·수정 후 직접 발송
                            </span>
                          </div>
                        </>
                      )}
                      {aiNotices[selected.id]?.status === 'fallback' && (
                        <div className="alert alert-warn" role="status" data-testid="ai-notice-fallback">
                          <b>규칙 엔진 폴백:</b> {aiNotices[selected.id].error} 위 규칙 엔진 초안을 그대로 사용할 수 있습니다.
                        </div>
                      )}
                      {!aiNotices[selected.id] && (
                        <div className="draft-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            data-testid="ai-notice-btn"
                            onClick={() => generateAiNotice(selected)}
                          >
                            Workers AI 맞춤 문안 생성
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="draft-locked" data-testid="draft-locked">
                    <span aria-hidden="true">🔒</span>
                    <p className="muted small">
                      승인한 건에 대해서만 보완 안내 문안 초안과 Workers AI 맞춤 문안이 활성화됩니다. 승인하지 않은 건은 어떤
                      안내도 나가지 않습니다.
                    </p>
                    <pre className="sug-text draft-preview" aria-hidden="true">
                      {buildNoticeDraft(selected)}
                    </pre>
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
      </div>

      <div className="card approved-card">
        <div className="checklist-head">
          <div>
            <h2>승인 목록 · 보완 안내 문안</h2>
            <p className="muted small" data-testid="approved-summary">
              승인한 <b>{approvedList.length}</b>건에 대해서만 안내가 발송됩니다. 발송은 운영진이 직접 확정하며 서밋체커는 자동 발송하지
              않습니다. {approvedList.length > 0 ? `승인 ${approvedList.length}건 준비됨.` : '아직 승인한 건이 없습니다.'}
            </p>
          </div>
          <button type="button" className="btn btn-secondary" data-testid="export-approved" disabled={approvedList.length === 0} onClick={exportApproved}>
            승인 목록 내보내기 (.md)
          </button>
        </div>
        {approvedList.length > 0 && (
          <ul className="checklist-list">
            {approvedList.map((s) => (
              <li key={s.id}>
                <span className="checklist-title">
                  {s.id} · {s.stage} — {s.summary}
                </span>
                <span className="dec-chip dec-applied">승인</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="foot-note">
        운영진 큐 40건과 승인·제외 상태는 예시 데이터(규칙+시뮬레이션 범위)이며 브라우저에 저장됩니다. 실제 업무에서는 운영진이 자기 권한으로
        받은 제출물만 처리합니다.
      </p>
    </section>
  );
}
