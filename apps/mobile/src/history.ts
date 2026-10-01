export type HistoryFilter = { from: string; to: string; status: string };
export const attendanceStatuses = ['present', 'late', 'half_day', 'absent', 'on_leave'] as const;
export function dateInZone(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function historyRange(preset: 'month' | 'previous' | 'week', timezone: string, now = new Date()): HistoryFilter {
  const today = dateInZone(timezone, now);
  const [year, month] = today.split('-').map(Number);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (preset === 'previous') return { from: iso(new Date(Date.UTC(year, month - 2, 1))), to: iso(new Date(Date.UTC(year, month - 1, 0))), status: '' };
  if (preset === 'week') { const from = new Date(`${today}T12:00:00Z`); from.setUTCDate(from.getUTCDate() - 6); return { from: iso(from), to: today, status: '' }; }
  return { from: `${today.slice(0, 7)}-01`, to: today, status: '' };
}
export function historyQuery(filter: HistoryFilter, page: number, employeeId: string): string {
  for (const value of [filter.from, filter.to]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw new Error('Choose a valid start and end date.');
  }
  if (filter.from > filter.to) throw new Error('Start date must be before or equal to end date.');
  if (filter.status && !(attendanceStatuses as readonly string[]).includes(filter.status)) throw new Error('Choose a valid attendance status.');
  const query = new URLSearchParams({ employeeId, from: filter.from, to: filter.to, page: String(page), limit: '15' });
  if (filter.status) query.set('status', filter.status);
  return `/attendance/history?${query}`;
}
