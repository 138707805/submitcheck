import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AdminQueue from '../components/AdminQueue';

describe('운영진 모드 — 사람이 승인한 건만 문안 초안 활성화', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('승인 전에는 문안이 잠겨 있고, [승인]을 누르면 초안이 열린다. [제외]하면 다시 잠긴다', () => {
    render(<AdminQueue />);

    // 첫 확인 필요 항목이 선택되고, 문안은 잠겨 있다
    expect(screen.getByTestId('queue-detail').textContent).toContain('제출 042');
    expect(screen.getByTestId('draft-locked')).toBeInTheDocument();
    expect(screen.queryByTestId('notice-draft')).not.toBeInTheDocument();
    expect(screen.getByTestId('stat-approved').textContent).toBe('0');

    fireEvent.click(screen.getByTestId('approve-btn'));

    const draft = screen.getByTestId('notice-draft') as HTMLTextAreaElement;
    expect(draft.value).toContain('[서밋체커] 1차 기획서 형식 사전 점검 결과');
    expect(draft.value).toContain('제출 042');
    expect(draft.value).toContain('파일 용량 23.4MB');
    expect(screen.getByTestId('stat-approved').textContent).toBe('1');
    expect(screen.getByTestId('approved-summary').textContent).toContain('승인한 1건에 대해서만');

    fireEvent.click(screen.getByTestId('exclude-btn'));
    expect(screen.queryByTestId('notice-draft')).not.toBeInTheDocument();
    expect(screen.getByTestId('draft-locked')).toBeInTheDocument();
    expect(screen.getByTestId('stat-approved').textContent).toBe('0');
    expect(screen.getByTestId('stat-excluded').textContent).toBe('1');
  });

  it('운영진 큐는 예시 데이터 배지로 표시된다', () => {
    render(<AdminQueue />);
    expect(screen.getAllByText('예시 데이터').length).toBeGreaterThan(0);
    expect(screen.getAllByText('규칙+시뮬레이션 범위').length).toBeGreaterThan(0);
    expect(screen.getByTestId('admin-stats').textContent).toContain('40');
  });
});
