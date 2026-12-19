import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { diagnoseDocument, type DiffResult } from '../lib/engine';
import {
  buildChecklistMarkdown,
  clearSavedDecisions,
  diffWithNewReport,
  loadDecisions,
  recordAppliedDecision,
  recordHeldDecision,
  revalidate,
  saveDecisions,
  type DecisionMap,
} from '../lib/hitl';
import { parsePdfFile } from '../lib/pdf';
import { loadSampleFile, SAMPLES, type SampleDef } from '../lib/samples';
import { addOwnSubmission, submissionFromReport } from '../lib/admin';
import { STAGE_LIST, getStage } from '../lib/templates';
import type { DiagnosisReport, ReportItem, StageId } from '../lib/types';
import { Badge, downloadText, sleep, VerdictPill } from './ui';

type Phase = 'idle' | 'checking' | 'report';
type Filter = 'all' | 'danger' | 'warn' | 'pass';

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

const CHECK_STEPS = [
  { title: '규칙 검사', desc: 'PDF 메타(용량·쪽수·텍스트 레이어) · 필수 구성 매칭' },
  { title: '의미 진단', desc: '세부 요구 충족도 · 금지 규칙(규칙+시뮬레이션 범위)' },
  { title: '근거 대조', desc: '원문 몇 쪽 · 실제 인용 문장 확인' },
];

export default function DocDoctor() {
  const [stageId, setStageId] = useState<StageId>('proposal1');
  const [phase, setPhase] = useState<Phase>('idle');
  const [checkStep, setCheckStep] = useState(0);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [report, setReport] = useState<DiagnosisReport | null>(null);
  const [decisions, setDecisions] = useState<DecisionMap>(() => loadDecisions());
  const [diffResult, setDiffResult] = useState<DiffResult | null>(null);
  const [diffSource, setDiffSource] = useState<'revalidate' | 'reupload' | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Record<string, 'A' | 'B' | 'C'>>({});
  const [manual, setManual] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busySample, setBusySample] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const reuploadRef = useRef<HTMLInputElement>(null);
  const revalRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const template = getStage(stageId);

  const finalize = (created: DiagnosisReport) => {
    setReport(created);
    setDecisions({});
    clearSavedDecisions();
    setDiffResult(null);
    setDiffSource(null);
    setChosen({});
    setManual({});
    setFilter('all');
    const firstIssue =
      created.items.find((i) => i.verdict === 'danger') ?? created.items.find((i) => i.verdict === 'warn');
    setExpanded(firstIssue ? firstIssue.key : null);
    addOwnSubmission(submissionFromReport(created));
    setPhase('report');
    setTimeout(() => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const runFile = async (file: File, stage: StageId) => {
    setError(null);
    setPendingFile(file);
    setPhase('checking');
    setCheckStep(0);
    try {
      await sleep(200);
      setCheckStep(1);
      const doc = await parsePdfFile(file);
      await sleep(240);
      setCheckStep(2);
      const created = diagnoseDocument(doc, getStage(stage));
      await sleep(240);
      setCheckStep(3);
      finalize(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'PDF를 진단하지 못했습니다.');
      setPhase('idle');
    }
  };

  const runSample = async (sample: SampleDef) => {
    if (busySample) return;
    setBusySample(sample.id);
    setStageId('proposal1');
    setError(null);
    try {
      const file = await loadSampleFile(sample);
      await runFile(file, 'proposal1');
    } catch (e) {
      setError(e instanceof Error ? e.message : '샘플을 불러오지 못했습니다.');
      setPhase('idle');
    } finally {
      setBusySample(null);
    }
  };

  const onPickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    if (f) {
      setPendingFile(f);
      setError(null);
    }
    e.target.value = '';
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0] ?? null;
    if (f) {
      setPendingFile(f);
      setError(null);
    }
  };

  const onReupload = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || !report) return;
    const prev = report;
    setError(null);
    setPhase('checking');
    setCheckStep(0);
    try {
      await sleep(160);
      setCheckStep(1);
      const doc = await parsePdfFile(f);
      await sleep(200);
      setCheckStep(2);
      const created = diagnoseDocument(doc, getStage(prev.stage));
      await sleep(200);
      setCheckStep(3);
      const d = diffWithNewReport(prev, created);
      setReport(created);
      setDecisions({});
      clearSavedDecisions();
      setDiffResult(d);
      setDiffSource('reupload');
      setChosen({});
      setManual({});
      setFilter('all');
      const firstIssue =
        created.items.find((i) => i.verdict === 'danger') ?? created.items.find((i) => i.verdict === 'warn');
      setExpanded(firstIssue ? firstIssue.key : null);
      addOwnSubmission(submissionFromReport(created));
      setPhase('report');
    } catch (err) {
      setError(err instanceof Error ? err.message : '수정본 PDF를 진단하지 못했습니다.');
      setPhase('report');
    }
  };

  const invalidateReval = () => {
    if (diffSource === 'revalidate') {
      setDiffResult(null);
      setDiffSource(null);
    }
  };

  const applyDecision = (item: ReportItem) => {
    const sid = chosen[item.key] ?? 'A';
    const sug = item.suggestions.find((s) => s.id === sid);
    if (!sug) return;
    if (sid === 'C' && !(manual[item.key] ?? '').trim()) {
      setError('직접 수정할 문안을 먼저 입력해 주세요.');
      return;
    }
    const next = recordAppliedDecision(decisions, item, sug, manual[item.key] ?? '');
    setDecisions(next);
    saveDecisions(next);
    setError(null);
    invalidateReval();
  };

  const holdDecision = (item: ReportItem) => {
    const next = recordHeldDecision(decisions, item.key);
    setDecisions(next);
    saveDecisions(next);
    setError(null);
    invalidateReval();
  };

  const runRevalidate = () => {
    if (!report) return;
    const res = revalidate(report, decisions);
    setDiffResult(res.diff);
    setDiffSource('revalidate');
    setTimeout(() => revalRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };

  const exportChecklist = () => {
    if (!report) return;
    const md = buildChecklistMarkdown(report, decisions, diffResult);
    downloadText(`서밋체커_점검기록_${report.fileName.replace(/\.pdf$/i, '')}.md`, md);
  };

  const appliedCount = useMemo(
    () => Object.values(decisions).filter((d) => d.status !== 'held' && d.apply).length,
    [decisions],
  );
  const heldCount = useMemo(() => Object.values(decisions).filter((d) => d.status === 'held').length, [decisions]);

  const visibleItems = useMemo(() => {
    if (!report) return [];
    return report.items.filter((it) => {
      if (filter === 'all') return true;
      if (filter === 'pass') return it.verdict === 'pass';
      return it.verdict === filter;
    });
  }, [report, filter]);

  // ------------------------------------------------------------------ S1
  if (phase === 'idle') {
    return (
      <section className="docdoctor" aria-label="문서 닥터 — 기획서 PDF 사전 진단">
        <div className="hero card">
          <div className="hero-eyebrow">
            <Badge tone="engine">규칙 엔진 실동작</Badge>
            <Badge tone="sim">AI 의미 진단 = 규칙+시뮬레이션 범위</Badge>
            <Badge tone="info">로그인·설치·결제·API 키 입력 없음</Badge>
          </div>
          <h1>
            제출 버튼을 누르기 전,
            <br />
            심사위원의 눈으로 먼저 검수합니다.
          </h1>
          <p className="hero-sub">
            기획서 PDF를 올리면 대회 요강 기준으로 <b>용량·쪽수·텍스트 레이어</b>를 규칙 엔진이 확인하고,
            필수 구성 8개 항목과 세부 요구·금지 문구를 <b>원문 몇 쪽 · 실제 인용 문장</b>과 함께 판정합니다.
            AI는 후보와 근거만 제시하고, 최종 판단(반영·제출)은 참가자가 합니다.
          </p>
        </div>

        <div className="card step-card">
          <div className="step-head">
            <span className="step-no">1</span>
            <div>
              <h2>진단 단계 선택</h2>
              <p className="muted">단계마다 필수 구성 항목과 요구가 다릅니다. 요강 템플릿 {template.version}</p>
            </div>
          </div>
          <div className="chip-row" role="tablist" aria-label="진단 단계">
            {STAGE_LIST.map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={stageId === s.id}
                className={`chip ${stageId === s.id ? 'on' : ''}`}
                data-testid={`stage-chip-${s.id}`}
                onClick={() => setStageId(s.id)}
              >
                {s.shortLabel}
              </button>
            ))}
          </div>
          <p className="muted small">
            {template.sourceNote} · 기본 점검 기준 {template.maxPages}쪽·{template.maxMB}MB 이내
          </p>
        </div>

        <div className="card step-card">
          <div className="step-head">
            <span className="step-no">2</span>
            <div>
              <h2>PDF 올리기</h2>
              <p className="muted">PDF를 여기로 끌어다 놓으세요. 20쪽·20MB는 자동으로 확인합니다.</p>
            </div>
          </div>
          <div
            className={`dropzone ${pendingFile ? 'has-file' : ''}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
            aria-label="PDF 파일 선택 또는 끌어다 놓기"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              data-testid="file-input"
              onChange={onPickFile}
            />
            {pendingFile ? (
              <div className="dropzone-file">
                <span className="file-icon" aria-hidden="true">
                  PDF
                </span>
                <div>
                  <b>{pendingFile.name}</b>
                  <div className="muted small">{formatBytes(pendingFile.size)} · 클릭해서 다른 파일 선택</div>
                </div>
              </div>
            ) : (
              <div className="dropzone-empty">
                <span className="dropzone-icon" aria-hidden="true">
                  ⇩
                </span>
                <b>PDF를 여기로 끌어다 놓거나 눌러서 선택</b>
                <small>브라우저 안에서만 파싱합니다 · 서버에 저장하지 않음 · 로그인 없음</small>
              </div>
            )}
          </div>
          {error && (
            <div className="alert alert-danger" role="alert" data-testid="error-box">
              {error}
            </div>
          )}
          <div className="row-end">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              data-testid="start-btn"
              disabled={!pendingFile}
              onClick={() => pendingFile && runFile(pendingFile, stageId)}
            >
              진단 시작
            </button>
          </div>
        </div>

        <div className="card step-card">
          <div className="step-head">
            <span className="step-no">3</span>
            <div>
              <h2>예시 기획서로 바로 체험하기</h2>
              <p className="muted">
                PDF 파일이 없어도 괜찮습니다. 실제 배포된 샘플 PDF를 pdf.js로 파싱해 같은 진단 흐름을 실행합니다.
              </p>
            </div>
          </div>
          <div className="sample-grid">
            {SAMPLES.map((s) => (
              <div key={s.id} className={`sample-card ${s.id === 'full' ? 'sample-full' : ''}`}>
                <div className="sample-top">
                  <Badge tone={s.id === 'full' ? 'engine' : 'example'}>
                    {s.id === 'full' ? '실제 제출본 샘플' : s.id === 'missing' ? '비교 샘플 A' : '비교 샘플 B'}
                  </Badge>
                  <span className="sample-expect">{s.expectation}</span>
                </div>
                <h3>{s.title}</h3>
                <p className="muted small">{s.description}</p>
                <div className="sample-foot">
                  <span className="muted small">{s.badge}</span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    data-testid={`sample-btn-${s.id}`}
                    disabled={!!busySample}
                    onClick={() => runSample(s)}
                  >
                    {busySample === s.id ? '불러오는 중…' : '이 샘플로 진단'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="foot-note">
          체험판 범위 안내 — 규칙 엔진(PDF 파싱·용량·쪽수·텍스트 레이어·필수 구성 매칭·금지 문구 패턴)은 실제로 동작합니다.
          AI 의미 진단은 <b>규칙+시뮬레이션 범위</b>로 표시하며, 어떤 판정도 자동 제출·자동 수정하지 않습니다.
        </p>
      </section>
    );
  }

  // ------------------------------------------------------------------ S2
  if (phase === 'checking') {
    return (
      <section className="docdoctor" aria-label="검사 중">
        <div className="card checking-card" data-testid="checking-panel" aria-live="polite">
          <div className="spinner" aria-hidden="true" />
          <h2>검사 중…</h2>
          <p className="muted">
            {pendingFile?.name ?? 'PDF'} · {getStage(stageId).label}
          </p>
          <ol className="steps">
            {CHECK_STEPS.map((s, i) => {
              const state = checkStep > i ? 'done' : checkStep === i ? 'active' : 'todo';
              return (
                <li key={s.title} className={`check-step ${state}`}>
                  <span className="check-dot" aria-hidden="true">
                    {state === 'done' ? '✓' : i + 1}
                  </span>
                  <div>
                    <b>{s.title}</b>
                    <small>{s.desc}</small>
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="muted small">규칙을 확인했어요. 이제 내용을 읽고 있습니다 (약 1분).</p>
        </div>
      </section>
    );
  }

  // ------------------------------------------------------------------ S3~S5
  if (!report) return null;
  const counts = report.counts;
  const filterChips: { key: Filter; label: string; count: number }[] = [
    { key: 'all', label: '전체', count: report.items.filter((i) => i.verdict !== 'info').length },
    { key: 'danger', label: '위험', count: counts.danger },
    { key: 'warn', label: '주의', count: counts.warn },
    { key: 'pass', label: '통과', count: counts.pass },
  ];

  return (
    <section className="docdoctor report" aria-label="진단 결과 리포트" ref={topRef} data-testid="report-view">
      <div className="report-toolbar" data-testid="report-toolbar">
        <button
          type="button"
          className="btn btn-ghost"
          data-testid="new-diagnosis"
          onClick={() => {
            setPhase('idle');
            setReport(null);
            setPendingFile(null);
            setDiffResult(null);
                  setDiffSource(null);
            setError(null);
          }}
        >
          ← 다른 문서 진단
        </button>
        <div className="toolbar-right">
          <button type="button" className="btn btn-secondary" onClick={() => reuploadRef.current?.click()} data-testid="reupload-btn">
            수정본 PDF로 재검증
          </button>
          <input
            ref={reuploadRef}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            data-testid="reupload-input"
            onChange={onReupload}
          />
        </div>
      </div>

      <div className={`card banner ${report.overall === '제출 가능' ? 'banner-ok' : 'banner-danger'}`} data-testid="report-banner">
        <div className="banner-main">
          <div className="banner-verdict">
            <VerdictPill verdict={report.overall === '제출 가능' ? '체험 가능' : '위험'} label={report.overall} />
            <div className="banner-counts">
              <span className="cnt cnt-danger" data-testid="count-danger">
                위험 <b>{counts.danger}</b>
              </span>
              <span className="cnt cnt-warn" data-testid="count-warn">
                주의 <b>{counts.warn}</b>
              </span>
              <span className="cnt cnt-ok" data-testid="count-pass">
                통과 <b>{counts.pass}</b>
              </span>
            </div>
          </div>
          <div className="banner-meta">
            <span>
              {report.stageLabel} · {report.pageCount}쪽 · {(report.fileSizeBytes / (1024 * 1024)).toFixed(2)}MB ·{' '}
              {report.encrypted ? '암호화됨' : report.textLayerOk ? '텍스트 레이어 정상' : '스캔본 의심'}
            </span>
            <span className="muted small">
              {report.fileName} · {new Date(report.createdAt).toLocaleString('ko-KR')}
            </span>
          </div>
        </div>
        <div className="banner-badges">
          <Badge tone="hitl" title="AI는 후보와 근거만 제시하며 최종 판단은 사람이 합니다.">
            AI 참고 판정 · 최종 판단은 참가자
          </Badge>
          <Badge tone="sim" title="규칙 엔진은 실동작, AI 의미 진단은 규칙+시뮬레이션 범위입니다.">
            규칙+시뮬레이션 범위
          </Badge>
        </div>
      </div>

      {report.scanned && (
        <div className="alert alert-warn" role="status">
          스캔본(이미지 PDF)으로 감지되어 내용 진단은 수행하지 않았습니다. 규칙 검사(용량·쪽수) 결과만 제공합니다.
        </div>
      )}
      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      {diffResult && (
        <div className="card diff-card" ref={revalRef} data-testid="reval-panel">
          <div className="diff-head">
            <div>
              <div className="eyebrow-row">
                <Badge tone={diffSource === 'reupload' ? 'engine' : 'sim'}>
                  {diffSource === 'reupload' ? '수정본 PDF 재검증' : '재검증 · 규칙+시뮬레이션 범위'}
                </Badge>
                <span className="muted small">S5 · 전/후 비교</span>
              </div>
              <h2 data-testid="reval-summary">{diffResult.summary}</h2>
              <p className="muted">
                종합 판정: <b>{diffResult.overallBefore}</b> → <b>{diffResult.overallAfter}</b> · 해소 {diffResult.resolved.length} ·
                잔여 {diffResult.remaining.length}
                {diffResult.newlyFlagged.length > 0 ? ` · 신규 ${diffResult.newlyFlagged.length}` : ''}
              </p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="diff-table">
              <thead>
                <tr>
                  <th>항목</th>
                  <th>이전</th>
                  <th>이후</th>
                  <th>변화</th>
                </tr>
              </thead>
              <tbody>
                {diffResult.entries
                  .filter((e) => e.change !== 'unchanged')
                  .concat(diffResult.entries.filter((e) => e.change === 'unchanged'))
                  .map((e) => (
                    <tr key={e.key} className={`diff-row diff-${e.change}`} data-change={e.change}>
                      <td>{e.label}</td>
                      <td>
                        <VerdictPill verdict={e.before} />
                      </td>
                      <td>
                        <VerdictPill verdict={e.after} />
                      </td>
                      <td className="diff-note">{e.note || '변화 없음'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            반영한 보완안을 가상 수정본에 적용해 같은 규칙 엔진으로 다시 진단한 결과입니다. AI가 문서를 자동으로 고치거나 제출하지 않으며,
            실제 제출 전에는 수정본 PDF를 다시 올려 확인하세요.
          </p>
        </div>
      )}

      <div className="card checklist-card">
        <div className="checklist-head">
          <div>
            <h2>반영 체크리스트</h2>
            <p className="muted small">
              반영 <b>{appliedCount}</b>건 · 보류 <b>{heldCount}</b>건 — 선택은 브라우저에 저장됩니다. 제출 버튼은 참가자의 몫입니다.
            </p>
          </div>
          <div className="checklist-actions">
            <button type="button" className="btn btn-ghost" onClick={exportChecklist} data-testid="export-checklist">
              점검 기록 내보내기 (.md)
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="run-revalidate"
              disabled={appliedCount === 0}
              onClick={runRevalidate}
            >
              재검증 실행 {appliedCount > 0 ? `(${appliedCount}건 반영)` : ''}
            </button>
          </div>
        </div>
        {appliedCount === 0 && heldCount === 0 && (
          <p className="muted small">
            아래 <b>위험·주의</b> 항목을 열어 보완안을 고른 뒤 <b>[반영]</b>을 누르면 체크리스트에 기록되고 재검증할 수 있습니다.
          </p>
        )}
        {(appliedCount > 0 || heldCount > 0) && (
          <ul className="checklist-list">
            {report.items
              .filter((it) => decisions[it.key])
              .map((it) => {
                const d = decisions[it.key];
                return (
                  <li key={it.key}>
                    <span className="checklist-title">{it.title}</span>
                    <span className={`dec-chip dec-${d.status}`}>
                      {d.status === 'applied' ? '반영' : d.status === 'held' ? '보류' : '직접 수정'} · 보완안{' '}
                      {d.suggestionId === 'A' ? '1' : d.suggestionId === 'B' ? '2' : '3'}
                    </span>
                  </li>
                );
              })}
          </ul>
        )}
      </div>

      <div className="filter-row" role="tablist" aria-label="판정 필터">
        {filterChips.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={filter === f.key}
            className={`chip ${filter === f.key ? 'on' : ''}`}
            data-testid={`filter-${f.key}`}
            onClick={() => setFilter(f.key)}
          >
            {f.label} <span className="chip-count">{f.count}</span>
          </button>
        ))}
      </div>

      <div className="item-list">
        {visibleItems.map((item) => {
          const open = expanded === item.key;
          const decision = decisions[item.key];
          const sid = chosen[item.key] ?? 'A';
          const isIssue = item.verdict === 'danger' || item.verdict === 'warn';
          return (
            <article
              key={item.key}
              className={`card item-card item-${item.verdict} ${open ? 'open' : ''}`}
              data-testid={`item-${item.key}`}
              data-verdict={item.verdict}
            >
              <button
                type="button"
                className="item-head"
                aria-expanded={open}
                data-testid={`item-toggle-${item.key}`}
                onClick={() => setExpanded(open ? null : item.key)}
              >
                <div className="item-head-left">
                  <VerdictPill verdict={item.verdict} />
                  <span className="item-title">{item.title}</span>
                </div>
                <div className="item-head-right">
                  {item.page != null && (
                    <span className="page-tag">
                      {item.page}
                      {item.pageEnd && item.pageEnd !== item.page ? `~${item.pageEnd}` : ''}쪽
                    </span>
                  )}
                  {item.badge && <Badge tone="engine">{item.badge}</Badge>}
                  {decision && (
                    <span className={`dec-chip dec-${decision.status}`} data-testid={`decision-status-${item.key}`}>
                      {decision.status === 'applied' ? '반영' : decision.status === 'held' ? '보류' : '직접 수정'}
                    </span>
                  )}
                  <span className="chevron" aria-hidden="true">
                    {open ? '▴' : '▾'}
                  </span>
                </div>
              </button>
              {!open && <p className="item-summary muted">{item.summary}</p>}

              {open && (
                <div className="item-detail" data-testid={`item-detail-${item.key}`}>
                  <div className="detail-grid">
                    <div className="detail-left">
                      <p className="verdict-statement">{item.summary}</p>
                      <p className="action-line">{item.action}</p>
                      {item.missingPoints.length > 0 && isIssue && (
                        <div className="missing-box">
                          <b>빠진 요구</b>
                          <ul>
                            {item.missingPoints.map((m) => (
                              <li key={m}>{m}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {item.detailResults && (
                        <ul className="detail-checks">
                          {item.detailResults.map((d) => (
                            <li key={d.id} className={d.ok ? 'ok' : d.severity === 'danger' ? 'bad' : 'warn'}>
                              <span aria-hidden="true">{d.ok ? '✓' : d.severity === 'danger' ? '▲' : '!'}</span>
                              <span>
                                {d.label} <em>{d.ok ? '충족' : d.severity === 'danger' ? '누락(위험)' : '보완 권장'}</em>
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="rule-chips">
                        {item.ruleIds.map((r) => (
                          <span key={r} className="rule-chip">
                            요강 {r}
                          </span>
                        ))}
                        <Badge tone={item.kind === 'forbidden' ? 'engine' : 'engine'}>
                          {item.kind === 'forbidden' ? '규칙 패턴 스캔' : '규칙 엔진'}
                        </Badge>
                      </div>
                    </div>

                    <div className="detail-right">
                      {item.quote ? (
                        <div className="quote-box">
                          <div className="quote-head">
                            <span className="quote-page">{item.quote.page}쪽 · 원문</span>
                            <span className="quote-verified">✓ 원문 대조 통과</span>
                          </div>
                          <blockquote>{item.quote.text}</blockquote>
                        </div>
                      ) : (
                        <div className="quote-box quote-none">
                          <div className="quote-head">
                            <span className="quote-page">원문 근거</span>
                          </div>
                          <p className="muted small">
                            {item.kind === 'section'
                              ? '문서에서 해당 제목·문장을 찾지 못해 근거를 표시할 수 없습니다. 없는 판정은 만들지 않습니다.'
                              : '표시할 원문 인용이 없습니다.'}
                          </p>
                        </div>
                      )}

                      {isIssue && item.suggestions.length > 0 && (
                        <div className="suggestions" data-testid={`suggestions-${item.key}`}>
                          <h3>AI 보완 제안 — 사람이 고릅니다</h3>
                          <div className="sug-list" role="radiogroup" aria-label={`${item.title} 보완안`}>
                            {item.suggestions.map((s) => (
                              <div
                                key={s.id}
                                className={`sug-card ${sid === s.id ? 'on' : ''}`}
                                data-testid={`suggestion-${item.key}-${s.id}`}
                              >
                                <button
                                  type="button"
                                  className="sug-head"
                                  role="radio"
                                  aria-checked={sid === s.id}
                                  onClick={() => setChosen((prev) => ({ ...prev, [item.key]: s.id }))}
                                >
                                  <span className="sug-radio" aria-hidden="true">
                                    {sid === s.id ? '●' : '○'}
                                  </span>
                                  <span className="sug-label">{s.label}</span>
                                </button>
                                <p className="sug-desc">{s.description}</p>
                                {s.id !== 'C' && s.text && <pre className="sug-text">{s.text}</pre>}
                                {s.id === 'C' && (
                                  <textarea
                                    className="manual-input"
                                    data-testid={`manual-${item.key}`}
                                    placeholder="직접 작성할 문단을 입력하세요. [반영]을 누르면 해당 절 끝(또는 새 절)에 반영되어 재검증됩니다."
                                    value={manual[item.key] ?? ''}
                                    onChange={(e) => {
                                      setManual((prev) => ({ ...prev, [item.key]: e.target.value }));
                                      setChosen((prev) => ({ ...prev, [item.key]: 'C' }));
                                    }}
                                    rows={3}
                                  />
                                )}
                              </div>
                            ))}
                          </div>
                          <div className="sug-actions">
                            <button
                              type="button"
                              className="btn btn-primary"
                              data-testid={`apply-${item.key}`}
                              onClick={() => applyDecision(item)}
                            >
                              반영
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              data-testid={`hold-${item.key}`}
                              onClick={() => holdDecision(item)}
                            >
                              보류
                            </button>
                            {decision && (
                              <span className="dec-current muted small">
                                저장됨: {decision.status === 'applied' ? '반영' : decision.status === 'held' ? '보류' : '직접 수정'}
                              </span>
                            )}
                          </div>
                          <p className="muted small">
                            반영·보류·직접 수정은 참가자의 선택이며 브라우저에 저장됩니다. AI는 자동 수정·자동 제출하지 않습니다.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <p className="foot-note">
        요강 템플릿 {report.templateVersion} — {report.templateSource}. 판정은 참고 자료이며, 최종 제출 판단은 참가자의 몫입니다.
      </p>
    </section>
  );
}
