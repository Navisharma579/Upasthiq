import type { Row } from './workspace';

export function payslipHtml(row: Row, company: string, currency: string): string {
  const escape = (value: unknown) => String(value ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
  const employee = row.employee as Row | undefined;
  const fields = ['basicSalary', 'hra', 'specialAllowance', 'grossSalary', 'pfDeduction', 'taxDeduction', 'totalDeductions', 'netPayable'];
  const lines = fields.map(key => `<tr><th>${escape(key.replace(/([a-z])([A-Z])/g, '$1 $2'))}</th><td>${escape(currency)} ${escape(typeof row[key] === 'number' ? row[key].toLocaleString('en-IN', { maximumFractionDigits: 2 }) : row[key])}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Payslip</title><style>body{font-family:sans-serif;padding:36px;color:#102b55}table{width:100%;border-collapse:collapse}td,th{padding:12px;border-bottom:1px solid #ddd;text-align:left}</style></head><body><h1>${escape(company)}</h1><h2>Payslip · ${escape(row.month)}/${escape(row.year)}</h2><p>${escape(employee ? [employee.firstName, employee.lastName].filter(Boolean).join(' ') : row.employeeId)}</p><p>Payable days: ${escape(row.payableDays)} / ${escape(row.calendarDays)}</p><table>${lines}</table><p>${row.publishedAt ? 'Published payslip' : 'Draft — not finalized'}</p></body></html>`;
}
