import type { Row } from './workspace';

export function payslipHtml(row: Row, company: string, currency: string): string {
  const escape = (value: unknown) =>
    String(value ?? '—').replace(/[&<>"']/g, c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]!));

  const employee = row.employee as Row | undefined;
  const empName = employee
    ? [employee.firstName, employee.lastName].filter(Boolean).join(' ')
    : String(row.employeeId || 'Staff Member');

  const formatAmount = (val: unknown) =>
    typeof val === 'number'
      ? val.toLocaleString('en-IN', { maximumFractionDigits: 2 })
      : escape(val);

  const basic = Number(row.basicSalary) || 0;
  const hra = Number(row.hra) || 0;
  const special = Number(row.specialAllowance) || 0;
  const gross = Number(row.grossSalary) || (basic + hra + special);
  const pf = Number(row.pfDeduction) || 0;
  const tax = Number(row.taxDeduction) || 0;
  const totalDeductions = Number(row.totalDeductions) || (pf + tax);
  const netPayable = Number(row.netPayable) || Math.max(0, gross - totalDeductions);

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>Payslip - ${escape(row.month)}/${escape(row.year)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      padding: 32px;
      color: #0f172a;
      background: #ffffff;
      line-height: 1.5;
    }
    .container { max-width: 800px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; }
    .header { background: #0b2545; color: #ffffff; padding: 24px; }
    .header h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: 0.5px; }
    .header .subtitle { margin-top: 4px; font-size: 13px; color: #94a3b8; }
    .status-tag { display: inline-block; padding: 4px 10px; font-size: 11px; font-weight: 600; border-radius: 4px; text-transform: uppercase; margin-top: 8px; }
    .status-published { background: #dcfce7; color: #166534; }
    .status-draft { background: #fef3c7; color: #92400e; }
    
    .section-title { font-size: 13px; font-weight: 700; text-transform: uppercase; color: #475569; letter-spacing: 0.5px; padding-bottom: 6px; border-bottom: 1px solid #e2e8f0; margin-bottom: 12px; }
    .emp-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding: 20px 24px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; font-size: 13px; }
    .emp-col div { margin-bottom: 6px; }
    .emp-label { color: #64748b; font-weight: 500; display: inline-block; width: 120px; }
    .emp-val { font-weight: 600; color: #1e293b; }

    .attendance-row { display: flex; justify-content: space-around; padding: 12px 24px; background: #ffffff; border-bottom: 1px solid #e2e8f0; text-align: center; }
    .att-item .val { font-size: 16px; font-weight: 700; color: #0b2545; }
    .att-item .lbl { font-size: 11px; color: #64748b; text-transform: uppercase; margin-top: 2px; }

    .tables-split { display: flex; border-bottom: 1px solid #cbd5e1; }
    .table-col { flex: 1; }
    .table-col:first-child { border-right: 1px solid #e2e8f0; }
    .table-col h3 { margin: 0; padding: 10px 16px; background: #f1f5f9; font-size: 13px; font-weight: 700; color: #334155; border-bottom: 1px solid #e2e8f0; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    td, th { padding: 9px 16px; text-align: left; }
    th { font-weight: 500; color: #475569; }
    td { text-align: right; font-weight: 600; color: #0f172a; }
    tr:not(:last-child) td, tr:not(:last-child) th { border-bottom: 1px solid #f1f5f9; }
    .total-row th, .total-row td { background: #f8fafc; font-weight: 700; border-top: 1px solid #cbd5e1; border-bottom: none; }

    .net-salary-card { padding: 20px 24px; background: #f0fdf4; border-bottom: 1px solid #bbf7d0; display: flex; justify-content: space-between; align-items: center; }
    .net-lbl { font-size: 13px; font-weight: 600; color: #166534; text-transform: uppercase; }
    .net-val { font-size: 24px; font-weight: 800; color: #15803d; }

    .footer { padding: 16px 24px; font-size: 11px; color: #94a3b8; text-align: center; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>${escape(company)}</h1>
      <div class="subtitle">Payslip for the Period of ${escape(row.month)}/${escape(row.year)}</div>
      <div class="status-tag ${row.publishedAt ? 'status-published' : 'status-draft'}">
        ${row.publishedAt ? 'Published payslip' : 'Draft — not finalized'}
      </div>
    </div>

    <div class="emp-grid">
      <div class="emp-col">
        <div><span class="emp-label">Employee Name:</span> <span class="emp-val">${escape(empName)}</span></div>
        <div><span class="emp-label">Employee Code:</span> <span class="emp-val">${escape(employee?.employeeCode || row.employeeId || '—')}</span></div>
        <div><span class="emp-label">Department:</span> <span class="emp-val">${escape(employee?.department || 'General')}</span></div>
        <div><span class="emp-label">Designation:</span> <span class="emp-val">${escape(employee?.designation || 'Staff')}</span></div>
      </div>
      <div class="emp-col">
        <div><span class="emp-label">Bank Name:</span> <span class="emp-val">${escape(employee?.bankName || 'HDFC Bank')}</span></div>
        <div><span class="emp-label">Bank A/C No:</span> <span class="emp-val">${escape(employee?.bankAccountNumber || '•••• ••••')}</span></div>
        <div><span class="emp-label">PAN Number:</span> <span class="emp-val">${escape(employee?.panNumber || '—')}</span></div>
        <div><span class="emp-label">UAN Number:</span> <span class="emp-val">${escape(employee?.uanNumber || '—')}</span></div>
      </div>
    </div>

    <div class="attendance-row">
      <div class="att-item">
        <div class="val">${escape(row.calendarDays || 30)}</div>
        <div class="lbl">Calendar Days</div>
      </div>
      <div class="att-item">
        <div class="val" style="color: #16a34a;">${escape(row.payableDays ?? 30)}</div>
        <div class="lbl">Payable Days</div>
      </div>
      <div class="att-item">
        <div class="val" style="color: #dc2626;">${escape(row.lopDays ?? 0)}</div>
        <div class="lbl">Loss of Pay (LOP)</div>
      </div>
      <div class="att-item">
        <div class="val" style="color: #2563eb;">${escape(row.overtimeMinutes ? Math.round(Number(row.overtimeMinutes) / 60) + ' hrs' : '0')}</div>
        <div class="lbl">Overtime Hours</div>
      </div>
    </div>

    <div class="tables-split">
      <div class="table-col">
        <h3>Earnings</h3>
        <table>
          <tr>
            <th>Basic Salary</th>
            <td>${escape(currency)} ${formatAmount(basic)}</td>
          </tr>
          <tr>
            <th>House Rent Allowance (HRA)</th>
            <td>${escape(currency)} ${formatAmount(hra)}</td>
          </tr>
          <tr>
            <th>Special Allowance</th>
            <td>${escape(currency)} ${formatAmount(special)}</td>
          </tr>
          <tr class="total-row">
            <th>Gross Salary</th>
            <td>${escape(currency)} ${formatAmount(gross)}</td>
          </tr>
        </table>
      </div>

      <div class="table-col">
        <h3>Deductions</h3>
        <table>
          <tr>
            <th>Provident Fund (EPF 12%)</th>
            <td>${escape(currency)} ${formatAmount(pf)}</td>
          </tr>
          <tr>
            <th>TDS &amp; Professional Tax</th>
            <td>${escape(currency)} ${formatAmount(tax)}</td>
          </tr>
          <tr>
            <th>Other Deductions</th>
            <td>${escape(currency)} 0.00</td>
          </tr>
          <tr class="total-row">
            <th>Total Deductions</th>
            <td>${escape(currency)} ${formatAmount(totalDeductions)}</td>
          </tr>
        </table>
      </div>
    </div>

    <div class="net-salary-card">
      <div>
        <div class="net-lbl">Net Take-Home Salary</div>
        <div style="font-size: 12px; color: #166534; margin-top: 2px;">Payable by direct bank transfer</div>
      </div>
      <div class="net-val">${escape(currency)} ${formatAmount(netPayable)}</div>
    </div>

    <div class="footer">
      This is a computer-generated document and does not require a physical signature.<br/>
      Generated by Upasthiq HRMS Platform. All values in ${escape(currency)}.
    </div>
  </div>
</body>
</html>`;
}
