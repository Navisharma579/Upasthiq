import { describe, expect, it } from 'vitest';
import { historyQuery, historyRange } from './history';
describe('attendance filters', () => {
  it('uses company day across UTC midnight and year boundaries', () => {
    const now = new Date('2025-12-31T20:00:00Z');
    expect(historyRange('month', 'Asia/Kolkata', now)).toEqual({ from: '2026-01-01', to: '2026-01-01', status: '' });
    expect(historyRange('previous', 'Asia/Kolkata', now)).toEqual({ from: '2025-12-01', to: '2025-12-31', status: '' });
    expect(historyRange('week', 'Asia/Kolkata', now).from).toBe('2025-12-26');
  });
  it('rejects invalid dates, reversed ranges and unknown statuses', () => {
    for (const filter of [{ from: '2026-02-30', to: '2026-03-01', status: '' }, { from: '2026-03-02', to: '2026-03-01', status: '' }, { from: '2026-03-01', to: '2026-03-01', status: 'fake' }]) expect(() => historyQuery(filter, 1, 'me')).toThrow();
  });
  it('retains filters and employee scoping on subsequent pages', () => {
    const query = historyQuery({ from: '2026-02-01', to: '2026-02-28', status: 'late' }, 2, 'own-id');
    expect(query).toContain('employeeId=own-id'); expect(query).toContain('page=2'); expect(query).toContain('status=late');
  });
});
