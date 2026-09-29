import { expect, it } from 'vitest';
import { payslipHtml } from './payslip';
it('exports the server payslip values and escapes untrusted names', () => {
  const html = payslipHtml({ month: 9, year: 2026, netPayable: 42000, employee: { firstName: '<script>bad</script>', lastName: 'Name' } }, 'A&B', 'INR');
  expect(html).toContain('42,000'); expect(html).toContain('A&amp;B'); expect(html).not.toContain('<script>'); expect(html).toContain('Draft');
});
