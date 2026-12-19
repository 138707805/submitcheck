import type { ReactNode } from 'react';

export type PillKind = 'ok' | 'warn' | 'danger' | 'info' | 'muted';

interface PillMeta {
  kind: PillKind;
  icon: string;
  label: string;
}

export const VERDICT_META: Record<string, PillMeta> = {
  pass: { kind: 'ok', icon: '✓', label: '통과' },
  warn: { kind: 'warn', icon: '!', label: '주의' },
  danger: { kind: 'danger', icon: '▲', label: '위험' },
  info: { kind: 'info', icon: 'i', label: '참고' },
  '체험 가능': { kind: 'ok', icon: '✓', label: '체험 가능' },
  주의: { kind: 'warn', icon: '!', label: '주의' },
  '체험 불가': { kind: 'danger', icon: '▲', label: '체험 불가' },
};

export function VerdictPill({ verdict, label }: { verdict: string; label?: string }) {
  const m = VERDICT_META[verdict] ?? { kind: 'info' as PillKind, icon: 'i', label: verdict };
  return (
    <span className={`pill pill-${m.kind}`} data-verdict={verdict}>
      <span className="pill-icon" aria-hidden="true">
        {m.icon}
      </span>
      {label ?? m.label}
    </span>
  );
}

export function Badge({
  children,
  tone = 'info',
  title,
}: {
  children: ReactNode;
  tone?: 'info' | 'sim' | 'example' | 'engine' | 'neutral' | 'hitl' | 'ai';
  title?: string;
}) {
  return (
    <span className={`badge badge-${tone}`} title={title}>
      {children}
    </span>
  );
}

export function downloadText(filename: string, text: string, mime = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
