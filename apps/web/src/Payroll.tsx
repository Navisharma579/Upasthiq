import { useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Percent,
  Play,
  Printer,
  RefreshCw,
  Unlock,
  Users,
  Wallet,
  X,
  Coins,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import type {
  PayrollPeriod,
  Payslip,
  Session,
  SalaryAdvance,
  LoanAccount,
  ComplianceSummary,
  Employee,
} from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { Drawer, Empty, ErrorNotice, Loading, SectionTitle } from './components';
import { TaxDeclaration } from './TaxDeclaration';

interface PayrollProps {
  session: Session;
  effectiveRole?: string;
}

export function Payroll({ session, effectiveRole }: PayrollProps) {
  const currentRole = effectiveRole ?? session.user.role;
  const isPayrollAdmin = ['owner', 'hr', 'payroll_admin'].includes(currentRole);

  const [subTab, setSubTab] = useState<'payslips' | 'operations' | 'compliance' | 'advances' | 'structure' | 'tax'>(
    isPayrollAdmin ? 'operations' : 'payslips'
  );
  const [advances, setAdvances] = useState<SalaryAdvance[]>([]);
  const [loans, setLoans] = useState<LoanAccount[]>([]);
  const [employeesList, setEmployeesList] = useState<Employee[]>([]);
  const [compliancePeriodId, setCompliancePeriodId] = useState<string>('');
  const [complianceData, setComplianceData] = useState<ComplianceSummary | null>(null);
  const [loadingCompliance, setLoadingCompliance] = useState<boolean>(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  // New Advance / Loan Modal states
  const [advanceModalOpen, setAdvanceModalOpen] = useState(false);
  const [advanceEmpId, setAdvanceEmpId] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState('5000');
  const [advanceReason, setAdvanceReason] = useState('Emergency personal advance');
  const [advanceMonth, setAdvanceMonth] = useState(new Date().getMonth() + 1);
  const [advanceYear, setAdvanceYear] = useState(new Date().getFullYear());
  const [submittingAdvance, setSubmittingAdvance] = useState(false);
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [payslips, setPayslips] = useState<Payslip[]>([]);
  const [selectedPayslip, setSelectedPayslip] = useState<Payslip | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [calculating, setCalculating] = useState(false);
  const [finalizing, setFinalizing] = useState(false);

  // Period Register & Run Modal State
  const [calculateModalOpen, setCalculateModalOpen] = useState(false);
  const [calcMonth, setCalcMonth] = useState(new Date().getMonth() === 0 ? 12 : new Date().getMonth());
  const [calcYear, setCalcYear] = useState(new Date().getFullYear());
  const [selectedPeriodForRegister, setSelectedPeriodForRegister] = useState<PayrollPeriod | null>(null);
  const [periodPayslips, setPeriodPayslips] = useState<Payslip[]>([]);
  const [loadingPeriodPayslips, setLoadingPeriodPayslips] = useState(false);
  const [unlockingId, setUnlockingId] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const promises: Promise<unknown>[] = [
        api<{ items: Payslip[]; total: number }>('/payroll/payslips')
          .then(res => setPayslips(res.items))
          .catch(() => setPayslips([])),
      ];

      if (isPayrollAdmin) {
        promises.push(
          api<{ items: PayrollPeriod[] }>('/payroll/periods')
            .then(res => setPeriods(res.items))
            .catch(() => setPeriods([]))
        );
      }

      await Promise.all(promises);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [session.user.role]);

  async function handleCalculate(month: number, year: number) {
    setCalculating(true);
    setError('');
    try {
      const res = await api<{ ok: boolean; period: PayrollPeriod; employeesProcessed: number }>('/payroll/calculate', {
        method: 'POST',
        body: { month, year },
      });
      setNotice(`Payroll calculated for ${month}/${year}. Processed ${res.employeesProcessed} employees.`);
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setCalculating(false);
    }
  }

  async function handleFinalize(periodId: string) {
    if (!window.confirm('Are you sure you want to finalize payroll? This action will freeze attendance for this month and publish payslips to all employees.')) {
      return;
    }

    setFinalizing(true);
    setError('');
    try {
      await api<{ ok: boolean; period: PayrollPeriod }>('/payroll/finalize', {
        method: 'POST',
        body: { periodId },
      });
      setNotice('Payroll finalized successfully! Attendance is locked and payslips are published.');
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setFinalizing(false);
    }
  }

  async function handleUnlock(periodId: string) {
    const reason = window.prompt('Enter reason for unlocking this payroll period:', 'Attendance adjustment needed');
    if (reason === null) return;
    setUnlockingId(periodId);
    setError('');
    try {
      await api('/payroll/unlock', {
        method: 'POST',
        body: { periodId, reason: reason.trim() || undefined },
      });
      setNotice('Payroll period unlocked and reopened for review. Attendance unfreezed.');
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setUnlockingId(null);
    }
  }

  async function handleViewRegister(period: PayrollPeriod) {
    setSelectedPeriodForRegister(period);
    setLoadingPeriodPayslips(true);
    try {
      const res = await api<{ items: Payslip[] }>(`/payroll/payslips?payrollPeriodId=${period.id}&limit=500`);
      setPeriodPayslips(res.items || []);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoadingPeriodPayslips(false);
    }
  }

  async function handleApprove(periodId: string) {
    setApprovingId(periodId);
    setError('');
    try {
      await api('/payroll/approve', {
        method: 'POST',
        body: { periodId, comments: 'Audited and verified against attendance snapshot' },
      });
      setNotice('Payroll period approved successfully! Ready for finalization and disbursement.');
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setApprovingId(null);
    }
  }

  async function loadCompliance(pid: string) {
    if (!pid) return;
    setLoadingCompliance(true);
    try {
      const data = await api<ComplianceSummary>(`/payroll/compliance-summary?periodId=${pid}`);
      setComplianceData(data);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoadingCompliance(false);
    }
  }

  useEffect(() => {
    if (subTab === 'compliance' && compliancePeriodId) {
      loadCompliance(compliancePeriodId);
    }
  }, [subTab, compliancePeriodId]);

  async function handleCreateAdvance() {
    if (!advanceEmpId || Number(advanceAmount) <= 0) return;
    setSubmittingAdvance(true);
    setError('');
    try {
      await api('/payroll/advances', {
        method: 'POST',
        body: {
          employeeId: advanceEmpId,
          amount: Number(advanceAmount),
          reason: advanceReason.trim() || 'Salary advance',
          recoveryMonth: Number(advanceMonth),
          recoveryYear: Number(advanceYear),
        },
      });
      setNotice('Salary advance disbursed successfully! Scheduled for recovery in the selected payroll run.');
      setAdvanceModalOpen(false);
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSubmittingAdvance(false);
    }
  }

  async function handleExportBankPayout(periodId: string, month: number, year: number) {
    try {
      const response = await fetch(`/v1/payroll/periods/${periodId}/bank-export?format=csv`, {
        headers: {
          'x-csrf-token': session.csrfToken,
        },
        credentials: 'include',
      });
      if (!response.ok) {
        throw new Error(`Failed to export bank payout: ${response.statusText}`);
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Salary_Payout_${year}_${String(month).padStart(2, '0')}.csv`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err) {
      setError(messageOf(err));
    }
  }

  const formatCurrency = (amt: number) => {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amt);
  };

  const monthNames = [
    '', 'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  // Helper to convert number to Indian words
  function numberToWordsINR(num: number): string {
    const a = ['', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen '];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const n = Math.floor(num);
    if (n === 0) return 'Zero Rupees Only';

    function convertHundreds(val: number): string {
      let str = '';
      if (val > 99) {
        str += a[Math.floor(val / 100)] + 'Hundred ';
        val %= 100;
      }
      if (val > 19) {
        str += b[Math.floor(val / 10)] + ' ' + a[val % 10];
      } else {
        str += a[val];
      }
      return str;
    }

    let out = '';
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const hundred = n % 1000;

    if (crore > 0) out += convertHundreds(crore) + 'Crore ';
    if (lakh > 0) out += convertHundreds(lakh) + 'Lakh ';
    if (thousand > 0) out += convertHundreds(thousand) + 'Thousand ';
    if (hundred > 0) out += convertHundreds(hundred);

    return `Rupees ${out.trim()} Only`;
  }

  // Sample or Derived Salary Structure
  const latestPayslip = payslips[0];
  const monthlyGross = latestPayslip ? latestPayslip.grossSalary : 65000;
  const basicSalary = latestPayslip ? latestPayslip.basicSalary : Math.round(monthlyGross * 0.5);
  const hra = latestPayslip ? latestPayslip.hra : Math.round(basicSalary * 0.5);
  const conveyance = 1600;
  const medical = 1250;
  const specialAllowance = latestPayslip ? latestPayslip.specialAllowance : Math.max(0, monthlyGross - basicSalary - hra - conveyance - medical);
  const employerPf = Math.round(basicSalary * 0.12);
  const monthlyCtc = monthlyGross + employerPf;
  const annualCtc = monthlyCtc * 12;

  if (loading && payslips.length === 0 && periods.length === 0) {
    return <Loading label="Loading compensation records & payslips…" />;
  }

  return (
    <div className="payroll-page" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <SectionTitle
          eyebrow="COMPENSATION & STATUTORY COMPLIANCE (Upasthiq Standard)"
          title="Payroll & Salary."
          description="Itemized monthly payslips, statutory PF & TDS deductions, CTC salary structure, and IT tax declarations."
        />

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            className="button button-secondary"
            onClick={loadData}
            title="Refresh records"
          >
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div style={{ background: '#dcfce7', border: '1px solid #86efac', padding: '12px 16px', borderRadius: '8px', color: '#166534', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle2 size={18} />
          <span>{notice}</span>
          <button
            type="button"
            className="icon-button"
            onClick={() => setNotice('')}
            style={{ marginLeft: 'auto' }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {error && <ErrorNotice message={error} retry={loadData} />}

      {/* Sub Navigation Tabs */}
      <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid var(--border)', paddingBottom: '12px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`button ${subTab === 'payslips' ? 'button-primary' : 'button-secondary'}`}
          onClick={() => setSubTab('payslips')}
        >
          <FileText size={16} /> My Payslips
          {payslips.length > 0 && (
            <span className="count-pill" style={{ marginLeft: '6px' }}>{payslips.length}</span>
          )}
        </button>

        <button
          type="button"
          className={`button ${subTab === 'structure' ? 'button-primary' : 'button-secondary'}`}
          onClick={() => setSubTab('structure')}
        >
          <Wallet size={16} /> Salary Structure & CTC
        </button>

        <button
          type="button"
          className={`button ${subTab === 'tax' ? 'button-primary' : 'button-secondary'}`}
          onClick={() => setSubTab('tax')}
        >
          <Percent size={16} /> IT Tax Declaration & Planner
        </button>

        {isPayrollAdmin && (
          <button
            type="button"
            className={`button ${subTab === 'operations' ? 'button-primary' : 'button-secondary'}`}
            onClick={() => setSubTab('operations')}
          >
            <FileSpreadsheet size={16} /> Payroll Operations (HR)
            {periods.length > 0 && (
              <span className="count-pill" style={{ marginLeft: '6px' }}>{periods.length}</span>
            )}
          </button>
        )}
      </div>

      {/* SUBTAB 1: MY PAYSLIPS */}
      {subTab === 'payslips' && (
        <section className="panel">
          <div className="directory-header">
            <div>
              <h2>Monthly Salary Slips <span className="count-pill">{payslips.length}</span></h2>
              <p>Download and review official monthly itemized pay statements including earnings, deductions, and tax records.</p>
            </div>
          </div>

          {payslips.length > 0 ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Pay Period</th>
                    <th>Payable Days</th>
                    <th>Loss of Pay (LOP)</th>
                    <th>Gross Salary</th>
                    <th>Total Deductions</th>
                    <th>Net Take-Home Pay</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {payslips.map(ps => (
                    <tr key={ps.id}>
                      <td>
                        <strong>{monthNames[ps.month]} {ps.year}</strong>
                        <div className="quiet-note">{session.company.name}</div>
                      </td>
                      <td>{ps.payableDays} / {ps.calendarDays} days</td>
                      <td>
                        {ps.lopDays > 0 ? (
                          <span style={{ color: '#b91c1c', fontWeight: 600 }}>{ps.lopDays} days LOP</span>
                        ) : (
                          <span style={{ color: '#16a34a' }}>0 days</span>
                        )}
                      </td>
                      <td style={{ fontWeight: 600 }}>{formatCurrency(ps.grossSalary)}</td>
                      <td style={{ color: '#b91c1c' }}>- {formatCurrency(ps.totalDeductions)}</td>
                      <td style={{ fontWeight: 800, fontSize: '15px', color: '#16a34a' }}>
                        {formatCurrency(ps.netPayable)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="button button-primary"
                          style={{ padding: '5px 12px', fontSize: '12px' }}
                          onClick={() => setSelectedPayslip(ps)}
                        >
                          <FileText size={14} /> View Payslip
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No payslips published yet"
              description="When the HR payroll cycle is processed and finalized, your official itemized payslips will appear here."
            />
          )}
        </section>
      )}

      {/* SUBTAB 2: SALARY STRUCTURE & CTC BREAKDOWN */}
      {subTab === 'structure' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Annual CTC Hero Card */}
          <div className="panel" style={{ padding: '24px', background: 'linear-gradient(135deg, #0b2545 0%, #133e87 100%)', color: '#ffffff', borderRadius: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '20px' }}>
              <div>
                <span style={{ fontSize: '12px', letterSpacing: '0.05em', color: '#93c5fd', textTransform: 'uppercase', fontWeight: 700 }}>
                  TOTAL COST TO COMPANY (CTC)
                </span>
                <div style={{ fontSize: '36px', fontWeight: 800, margin: '6px 0', fontFamily: 'monospace' }}>
                  {formatCurrency(annualCtc)} <span style={{ fontSize: '16px', fontWeight: 400, color: '#bfdbfe' }}>/ year</span>
                </div>
                <div style={{ fontSize: '14px', color: '#dbeafe' }}>
                  Monthly Equivalent CTC: <strong>{formatCurrency(monthlyCtc)}</strong> per month
                </div>
              </div>

              <div style={{ background: 'rgba(255, 255, 255, 0.1)', padding: '16px', borderRadius: '12px', textAlign: 'right' }}>
                <span style={{ fontSize: '12px', color: '#93c5fd' }}>Estimated Monthly Net Take-Home</span>
                <div style={{ fontSize: '26px', fontWeight: 800, color: '#4ade80', margin: '4px 0' }}>
                  {formatCurrency(latestPayslip ? latestPayslip.netPayable : monthlyGross - employerPf - 200)}
                </div>
                <div style={{ fontSize: '11px', color: '#cbd5e1' }}>Direct Bank Transfer (after PF, PT & TDS)</div>
              </div>
            </div>
          </div>

          {/* Breakdown Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
            {/* Earnings Breakdown */}
            <div className="panel" style={{ padding: '24px' }}>
              <h3 style={{ margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '17px' }}>
                <ArrowUpRight size={20} style={{ color: '#16a34a' }} />
                Earnings Components
              </h3>

              <div className="table-scroll">
                <table className="directory-table">
                  <thead>
                    <tr>
                      <th>Component</th>
                      <th>Monthly (₹)</th>
                      <th>Annual (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <strong>Basic Salary</strong>
                        <div className="quiet-note">50% of Gross</div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{formatCurrency(basicSalary)}</td>
                      <td>{formatCurrency(basicSalary * 12)}</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>House Rent Allowance (HRA)</strong>
                        <div className="quiet-note">50% of Basic</div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{formatCurrency(hra)}</td>
                      <td>{formatCurrency(hra * 12)}</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>Conveyance Allowance</strong>
                        <div className="quiet-note">Standard transport</div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{formatCurrency(conveyance)}</td>
                      <td>{formatCurrency(conveyance * 12)}</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>Medical Allowance</strong>
                        <div className="quiet-note">Fixed medical reimbursement</div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{formatCurrency(medical)}</td>
                      <td>{formatCurrency(medical * 12)}</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>Special Allowance</strong>
                        <div className="quiet-note">Balancing component</div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{formatCurrency(specialAllowance)}</td>
                      <td>{formatCurrency(specialAllowance * 12)}</td>
                    </tr>
                    <tr style={{ background: 'var(--surface-muted, #f8fafc)', fontWeight: 700 }}>
                      <td>Gross Monthly Salary</td>
                      <td style={{ color: 'var(--primary)' }}>{formatCurrency(monthlyGross)}</td>
                      <td style={{ color: 'var(--primary)' }}>{formatCurrency(monthlyGross * 12)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Deductions & Employer Contributions */}
            <div className="panel" style={{ padding: '24px' }}>
              <h3 style={{ margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '17px' }}>
                <ArrowDownRight size={20} style={{ color: '#dc2626' }} />
                Deductions & Statutory Contributions
              </h3>

              <div className="table-scroll">
                <table className="directory-table">
                  <thead>
                    <tr>
                      <th>Component</th>
                      <th>Monthly (₹)</th>
                      <th>Annual (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <strong>Employee Provident Fund (EPF)</strong>
                        <div className="quiet-note">12% of Basic</div>
                      </td>
                      <td style={{ fontWeight: 600, color: '#dc2626' }}>{formatCurrency(employerPf)}</td>
                      <td>{formatCurrency(employerPf * 12)}</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>Professional Tax (PT)</strong>
                        <div className="quiet-note">State statutory levy</div>
                      </td>
                      <td style={{ fontWeight: 600, color: '#dc2626' }}>{formatCurrency(200)}</td>
                      <td>{formatCurrency(2400)}</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>Employer EPF Contribution</strong>
                        <div className="quiet-note">Included in CTC</div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{formatCurrency(employerPf)}</td>
                      <td>{formatCurrency(employerPf * 12)}</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>Gratuity Provision</strong>
                        <div className="quiet-note">4.81% of Basic (payable on exit)</div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{formatCurrency(Math.round(basicSalary * 0.0481))}</td>
                      <td>{formatCurrency(Math.round(basicSalary * 0.0481 * 12))}</td>
                    </tr>
                    <tr style={{ background: 'var(--surface-muted, #f8fafc)', fontWeight: 700 }}>
                      <td>Total Cost to Company (CTC)</td>
                      <td style={{ color: 'var(--primary)' }}>{formatCurrency(monthlyCtc)}</td>
                      <td style={{ color: 'var(--primary)' }}>{formatCurrency(annualCtc)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: IT TAX DECLARATION & PLANNER */}
      {subTab === 'tax' && (
        <TaxDeclaration session={session} annualSalary={annualCtc} />
      )}

      {/* SUBTAB 4: PAYROLL OPERATIONS (HR / ADMIN) */}
      {subTab === 'operations' && isPayrollAdmin && (
        <section className="panel">
          <div className="directory-header">
            <div>
              <h2>Payroll Periods & Cycles <span className="count-pill">{periods.length}</span></h2>
              <p>Trigger attendance LOP calculations, review monthly register, freeze cycles, and publish payslips.</p>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setCalculateModalOpen(true)}
              >
                <Calendar size={14} /> Select Month / Year
              </button>
              <button
                type="button"
                className="button button-primary"
                disabled={calculating}
                onClick={() => {
                  const now = new Date();
                  handleCalculate(now.getMonth() + 1, now.getFullYear());
                }}
              >
                {calculating ? 'Processing…' : 'Calculate Current Month'}
              </button>
            </div>
          </div>

          {periods.length > 0 ? (
            <div className="table-scroll">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th>Payroll Period</th>
                    <th>Date Range</th>
                    <th>Total Payable Days</th>
                    <th>Gross Total</th>
                    <th>Net Disbursed</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {periods.map(period => (
                    <tr key={period.id}>
                      <td>
                        <strong>{monthNames[period.month]} {period.year}</strong>
                      </td>
                      <td className="date-cell">
                        {period.startDate} to {period.endDate}
                      </td>
                      <td>{period.totalPayableDays} days</td>
                      <td style={{ fontWeight: 600 }}>{formatCurrency(period.totalGross)}</td>
                      <td style={{ fontWeight: 700, color: '#16a34a' }}>{formatCurrency(period.totalNet)}</td>
                      <td>
                        <span className={`badge badge-${period.status === 'finalized' || period.status === 'published' ? 'active' : period.status === 'approved' ? 'invited' : 'warning'}`}>
                          {period.status.toUpperCase()}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ padding: '4px 8px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}
                            onClick={() => handleViewRegister(period)}
                            title="View individual employee salary records"
                          >
                            <Users size={13} /> View Register
                          </button>
                          {period.status !== 'finalized' && period.status !== 'published' ? (
                            <>
                              <button
                                type="button"
                                className="button button-secondary"
                                style={{ padding: '4px 8px', fontSize: '12px' }}
                                disabled={calculating}
                                onClick={() => handleCalculate(period.month, period.year)}
                              >
                                Re-Calculate
                              </button>
                              <button
                                type="button"
                                className="button button-primary"
                                style={{ padding: '4px 10px', fontSize: '12px' }}
                                disabled={finalizing}
                                onClick={() => handleFinalize(period.id)}
                              >
                                Finalize & Publish
                              </button>
                            </>
                          ) : (
                            <>
                              <span style={{ fontSize: '12px', color: '#16a34a', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <Lock size={13} /> Finalized
                              </span>
                              <button
                                type="button"
                                className="button button-secondary"
                                style={{ padding: '4px 8px', fontSize: '12px', color: '#b45309', borderColor: '#fde68a', display: 'flex', alignItems: 'center', gap: '4px' }}
                                disabled={unlockingId === period.id}
                                onClick={() => handleUnlock(period.id)}
                                title="Reopen finalized period to make adjustments"
                              >
                                <Unlock size={13} /> {unlockingId === period.id ? 'Unlocking…' : 'Unlock'}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ padding: '4px 8px', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}
                            onClick={() => handleExportBankPayout(period.id, period.month, period.year)}
                            title="Export NEFT / RTGS Bank Salary Transfer CSV File"
                          >
                            <Download size={13} /> NEFT Export
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No payroll periods created yet"
              description="Click 'Calculate Current Month' or 'Select Month / Year' to initiate your organization's automated salary computation cycle."
              action={
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={calculating}
                    onClick={() => {
                      const now = new Date();
                      handleCalculate(now.getMonth() + 1, now.getFullYear());
                    }}
                  >
                    Initiate Current Month
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setCalculateModalOpen(true)}
                  >
                    Select Month / Year
                  </button>
                </div>
              }
            />
          )}

          {/* CALCULATE PERIOD MODAL */}
          {calculateModalOpen && (
            <Drawer
              title="Run Monthly Payroll Cycle"
              subtitle="Select month and year to calculate attendance, deductions, and prorated salaries"
              close={() => setCalculateModalOpen(false)}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '400px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Month</label>
                  <select
                    className="text-input"
                    value={calcMonth}
                    onChange={e => setCalcMonth(Number(e.target.value))}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  >
                    {monthNames.map((name, idx) => idx > 0 && (
                      <option key={idx} value={idx}>{name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Year</label>
                  <select
                    className="text-input"
                    value={calcYear}
                    onChange={e => setCalcYear(Number(e.target.value))}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  >
                    {[2024, 2025, 2026, 2027].map(yr => (
                      <option key={yr} value={yr}>{yr}</option>
                    ))}
                  </select>
                </div>
                <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={calculating}
                    onClick={async () => {
                      setCalculateModalOpen(false);
                      await handleCalculate(calcMonth, calcYear);
                    }}
                  >
                    <Play size={14} /> {calculating ? 'Processing…' : `Compute ${monthNames[calcMonth]} ${calcYear}`}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setCalculateModalOpen(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </Drawer>
          )}

          {/* PERIOD REGISTER / EMPLOYEE LIST DRAWER */}
          {selectedPeriodForRegister && (
            <Drawer
              title={`Payroll Register — ${monthNames[selectedPeriodForRegister.month]} ${selectedPeriodForRegister.year}`}
              subtitle={`Status: ${selectedPeriodForRegister.status.toUpperCase()} · Gross: ${formatCurrency(selectedPeriodForRegister.totalGross)} · Net: ${formatCurrency(selectedPeriodForRegister.totalNet)}`}
              close={() => setSelectedPeriodForRegister(null)}
            >
              {loadingPeriodPayslips ? (
                <Loading label="Loading employee payroll register…" />
              ) : periodPayslips.length > 0 ? (
                <div className="table-scroll">
                  <table className="directory-table">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Payable / Cal</th>
                        <th>LOP</th>
                        <th>Overtime</th>
                        <th>Gross</th>
                        <th>Deductions</th>
                        <th>Net Payable</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {periodPayslips.map(ps => (
                        <tr key={ps.id}>
                          <td>
                            <strong>{ps.employee ? `${ps.employee.firstName} ${ps.employee.lastName}` : ps.employeeId}</strong>
                            <div className="quiet-note">{ps.employee?.employeeCode} · {ps.employee?.department}</div>
                          </td>
                          <td>{ps.payableDays} / {ps.calendarDays}d</td>
                          <td style={{ color: ps.lopDays > 0 ? '#dc2626' : 'var(--text-muted)', fontWeight: ps.lopDays > 0 ? 600 : 400 }}>
                            {ps.lopDays}d
                          </td>
                          <td>{ps.overtimeMinutes ? `${Math.round(ps.overtimeMinutes / 60)}h` : '0h'}</td>
                          <td style={{ fontWeight: 600 }}>{formatCurrency(ps.grossSalary)}</td>
                          <td style={{ color: '#dc2626' }}>{formatCurrency(ps.totalDeductions)}</td>
                          <td style={{ fontWeight: 700, color: '#16a34a' }}>{formatCurrency(ps.netPayable)}</td>
                          <td>
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '3px 8px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}
                              onClick={() => setSelectedPayslip(ps)}
                            >
                              <FileText size={12} /> Payslip
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title="No payslips generated for this cycle"
                  description="Click 'Re-Calculate' to generate employee records."
                />
              )}
            </Drawer>
          )}
        </section>
      )}

      {/* SUBTAB: STATUTORY COMPLIANCE (PF, ESI, PT, TDS) */}
      {subTab === 'compliance' && isPayrollAdmin && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="panel" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px' }}>Indian Statutory Compliance Register & Challans</h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                  EPF ECR (₹25,000 statutory ceiling), ESI Challan (₹21,000 threshold), State PT, and TDS under Section 392 (Income-tax Act, 2025).
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '13px', fontWeight: 600 }}>Select Payroll Period:</span>
                <select
                  value={compliancePeriodId}
                  onChange={e => setCompliancePeriodId(e.target.value)}
                  style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '13px', fontWeight: 600 }}
                >
                  {periods.map(p => (
                    <option key={p.id} value={p.id}>
                      {monthNames[p.month]} {p.year} ({p.status.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {loadingCompliance ? (
            <Loading label="Generating statutory compliance breakdown…" />
          ) : complianceData ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '20px' }}>
              {/* EPF Card */}
              <div className="panel" style={{ padding: '20px', borderLeft: '4px solid #102B55' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
                  <div>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#3b82f6', textTransform: 'uppercase' }}>EPFO STATUTORY RETURN</span>
                    <h4 style={{ margin: '4px 0 0', fontSize: '18px' }}>Provident Fund (EPF / EPS)</h4>
                  </div>
                  <span className="badge badge-active">{complianceData.epf.totalEmployees} Employees</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Total Covered Wages</span>
                    <strong>{formatCurrency(complianceData.epf.totalWages)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Employee Share (12%)</span>
                    <strong>{formatCurrency(complianceData.epf.employeeShare)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Employer EPS (8.33% Pension)</span>
                    <strong>{formatCurrency(complianceData.epf.employerEps)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Employer EPF (3.67%)</span>
                    <strong>{formatCurrency(complianceData.epf.employerEpf)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">EDLI & Admin Charges (1%)</span>
                    <strong>{formatCurrency(complianceData.epf.edliAdmin)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: '8px', fontWeight: 700, color: '#16a34a' }}>
                    <span>Total EPF Challan Payable</span>
                    <span>{formatCurrency(complianceData.epf.totalChallan)}</span>
                  </div>
                </div>
              </div>

              {/* ESI Card */}
              <div className="panel" style={{ padding: '20px', borderLeft: '4px solid #16A34A' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
                  <div>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#16a34a', textTransform: 'uppercase' }}>ESIC RETURN (WAGE ≤ ₹21,000)</span>
                    <h4 style={{ margin: '4px 0 0', fontSize: '18px' }}>State Insurance (ESI)</h4>
                  </div>
                  <span className="badge badge-active">{complianceData.esi.totalEligibleEmployees} Eligible</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Eligible Gross Wages</span>
                    <strong>{formatCurrency(complianceData.esi.totalGrossWages)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Employee Contribution (1.75%)</span>
                    <strong>{formatCurrency(complianceData.esi.employeeShare)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Employer Contribution (3.25%)</span>
                    <strong>{formatCurrency(complianceData.esi.employerShare)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: '8px', fontWeight: 700, color: '#16a34a' }}>
                    <span>Total ESI Challan Payable</span>
                    <span>{formatCurrency(complianceData.esi.totalChallan)}</span>
                  </div>
                </div>
              </div>

              {/* PT Card */}
              <div className="panel" style={{ padding: '20px', borderLeft: '4px solid #d97706' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
                  <div>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#d97706', textTransform: 'uppercase' }}>STATE TAX JURISDICTION</span>
                    <h4 style={{ margin: '4px 0 0', fontSize: '18px' }}>Professional Tax (PT)</h4>
                  </div>
                  <span className="badge badge-active">{complianceData.pt.state}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Covered Headcount</span>
                    <strong>{complianceData.pt.totalEmployees} employees</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Standard Deduction</span>
                    <strong>₹200 / employee</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: '8px', fontWeight: 700, color: '#16a34a' }}>
                    <span>Total PT Remittance</span>
                    <span>{formatCurrency(complianceData.pt.totalDeducted)}</span>
                  </div>
                </div>
              </div>

              {/* TDS Card */}
              <div className="panel" style={{ padding: '20px', borderLeft: '4px solid #7c3aed' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
                  <div>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#7c3aed', textTransform: 'uppercase' }}>INCOME TAX DEPARTMENT</span>
                    <h4 style={{ margin: '4px 0 0', fontSize: '18px' }}>Salary TDS (Monthly)</h4>
                  </div>
                  <span className="badge badge-active">{complianceData.tds.totalEmployeesDeducted} Deducted</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Governing Legal Section</span>
                    <strong style={{ fontSize: '11px', color: '#1e3a8a' }}>{complianceData.tds.section}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="quiet-note">Standard Exemption Baseline</span>
                    <strong>₹75,000 (New Regime)</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: '8px', fontWeight: 700, color: '#16a34a' }}>
                    <span>Total TDS Deposit (Challan 281)</span>
                    <span>{formatCurrency(complianceData.tds.totalTaxDeducted)}</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <Empty title="No compliance data available" description="Select a calculated or finalized payroll period." />
          )}
        </div>
      )}

      {/* SUBTAB: ADVANCES & LOANS */}
      {subTab === 'advances' && (
        <section className="panel">
          <div className="directory-header">
            <div>
              <h2>Salary Advances & Employee Loans</h2>
              <p>Manage emergency short-term salary advances and multi-month loan installment recoveries.</p>
            </div>
            {isPayrollAdmin && (
              <button
                type="button"
                className="button button-primary"
                onClick={() => setAdvanceModalOpen(true)}
              >
                <Coins size={14} /> Disburse Salary Advance
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <h4 style={{ margin: 0, fontSize: '16px' }}>Active Salary Advances</h4>
            {advances.length > 0 ? (
              <div className="table-scroll">
                <table className="directory-table">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Disbursed Amount</th>
                      <th>Recovery Period</th>
                      <th>Recovered So Far</th>
                      <th>Remaining</th>
                      <th>Reason</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {advances.map(adv => (
                      <tr key={adv.id}>
                        <td>
                          <strong>{employeesList.find(e => e.id === adv.employeeId)?.firstName || 'Employee'} {employeesList.find(e => e.id === adv.employeeId)?.lastName || ''}</strong>
                        </td>
                        <td style={{ fontWeight: 600 }}>{formatCurrency(adv.amount)}</td>
                        <td>{monthNames[adv.recoveryMonth]} {adv.recoveryYear}</td>
                        <td style={{ color: '#16a34a', fontWeight: 600 }}>{formatCurrency(adv.recoveredAmount)}</td>
                        <td style={{ color: '#dc2626', fontWeight: 600 }}>{formatCurrency(adv.amount - adv.recoveredAmount)}</td>
                        <td className="quiet-note">{adv.reason}</td>
                        <td>
                          <span className={`badge badge-${adv.status === 'recovered' ? 'active' : adv.status === 'active' ? 'invited' : 'warning'}`}>
                            {adv.status.toUpperCase()}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No active salary advances" description="No advance requests or recoveries currently recorded." />
            )}

            {loans.length > 0 && (
              <>
                <h4 style={{ margin: '16px 0 0', fontSize: '16px' }}>Employee Loans</h4>
                <div className="table-scroll">
                  <table className="directory-table">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Principal</th>
                        <th>Monthly EMI</th>
                        <th>Tenure</th>
                        <th>Recovered</th>
                        <th>Remaining Balance</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loans.map(loan => (
                        <tr key={loan.id}>
                          <td>
                            <strong>{employeesList.find(e => e.id === loan.employeeId)?.firstName || 'Employee'}</strong>
                          </td>
                          <td style={{ fontWeight: 600 }}>{formatCurrency(loan.principal)}</td>
                          <td style={{ fontWeight: 600, color: '#dc2626' }}>{formatCurrency(loan.emiAmount)}</td>
                          <td>{loan.tenureMonths} Months</td>
                          <td style={{ color: '#16a34a' }}>{formatCurrency(loan.recoveredAmount)}</td>
                          <td style={{ fontWeight: 700 }}>{formatCurrency(loan.remainingBalance)}</td>
                          <td>
                            <span className="badge badge-active">{loan.status.toUpperCase()}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* DISBURSE ADVANCE MODAL */}
          {advanceModalOpen && (
            <Drawer
              title="Disburse Salary Advance"
              subtitle="Record emergency advance for automatic deduction in payroll run"
              close={() => setAdvanceModalOpen(false)}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '420px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Select Employee *</label>
                  <select
                    className="text-input"
                    value={advanceEmpId}
                    onChange={e => setAdvanceEmpId(e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  >
                    {employeesList.map(e => (
                      <option key={e.id} value={e.id}>{e.firstName} {e.lastName} ({e.employeeCode})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Advance Amount (₹) *</label>
                  <input
                    type="number"
                    className="text-input"
                    value={advanceAmount}
                    onChange={e => setAdvanceAmount(e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Recovery Payroll Month *</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '8px' }}>
                    <select
                      className="text-input"
                      value={advanceMonth}
                      onChange={e => setAdvanceMonth(Number(e.target.value))}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                    >
                      {monthNames.map((name, idx) => idx > 0 && (
                        <option key={idx} value={idx}>{name}</option>
                      ))}
                    </select>
                    <select
                      className="text-input"
                      value={advanceYear}
                      onChange={e => setAdvanceYear(Number(e.target.value))}
                      style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                    >
                      {[2025, 2026, 2027].map(yr => (
                        <option key={yr} value={yr}>{yr}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Disbursement Reason / Justification</label>
                  <input
                    type="text"
                    className="text-input"
                    value={advanceReason}
                    onChange={e => setAdvanceReason(e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={submittingAdvance}
                    onClick={handleCreateAdvance}
                  >
                    {submittingAdvance ? 'Recording…' : 'Confirm & Disburse'}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setAdvanceModalOpen(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </Drawer>
          )}
        </section>
      )}

      {/* OFFICIAL PRINTABLE PAYSLIP MODAL */}
      {selectedPayslip && (
        <Drawer
          title={`Official Payslip — ${monthNames[selectedPayslip.month]} ${selectedPayslip.year}`}
          subtitle={`${session.company.name} · Monthly Compensation & Tax Statement`}
          close={() => setSelectedPayslip(null)}
        >
          <div className="printable-payslip" style={{ padding: '12px 0' }}>
            {/* Payslip Header */}
            <div style={{ borderBottom: '2px solid var(--primary, #0b2545)', paddingBottom: '16px', marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Building2 size={24} style={{ color: 'var(--primary)' }} />
                  <h2 style={{ margin: 0, fontSize: '20px', color: 'var(--navy)' }}>{session.company.name}</h2>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Outer Ring Road, Bengaluru, Karnataka, India 560103 · CIN: U72200KA2026PTC109823
                </div>
                <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--primary)', marginTop: '6px' }}>
                  PAYSLIP FOR THE MONTH OF {monthNames[selectedPayslip.month].toUpperCase()} {selectedPayslip.year}
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <span className="count-pill" style={{ background: '#dcfce7', color: '#166534', fontWeight: 700 }}>
                  OFFICIAL SALARY STATEMENT
                </span>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '6px' }}>
                  Slip ID: #{selectedPayslip.id.slice(-8).toUpperCase()}
                </div>
              </div>
            </div>

            {/* Employee Details Master Box */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', background: 'var(--surface-muted, #f8fafc)', padding: '16px', borderRadius: '10px', border: '1px solid var(--border)', marginBottom: '20px', fontSize: '12px' }}>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Employee Name</span>
                <div style={{ fontWeight: 700, fontSize: '13px' }}>{session.user.name}</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Employee Code</span>
                <div style={{ fontWeight: 700, fontSize: '13px' }}>UP-003</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Department</span>
                <div style={{ fontWeight: 600 }}>Engineering</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Designation</span>
                <div style={{ fontWeight: 600 }}>Product Engineer</div>
              </div>

              <div>
                <span style={{ color: 'var(--text-muted)' }}>Date of Joining</span>
                <div style={{ fontWeight: 600 }}>01-Jan-2026</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Bank Account No.</span>
                <div style={{ fontWeight: 600, fontFamily: 'monospace' }}>•••• •••• 4892</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>PAN Number</span>
                <div style={{ fontWeight: 600, fontFamily: 'monospace' }}>ABCDE1234F</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>UAN / EPF Number</span>
                <div style={{ fontWeight: 600, fontFamily: 'monospace' }}>101928374650</div>
              </div>
            </div>

            {/* Attendance Days Summary Box */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', background: '#eff6ff', padding: '12px 16px', borderRadius: '8px', border: '1px solid #bfdbfe', marginBottom: '20px', textAlign: 'center' }}>
              <div>
                <span style={{ fontSize: '11px', color: '#1e40af', textTransform: 'uppercase', fontWeight: 600 }}>Calendar Days</span>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#1e3a8a' }}>{selectedPayslip.calendarDays}</div>
              </div>
              <div>
                <span style={{ fontSize: '11px', color: '#1e40af', textTransform: 'uppercase', fontWeight: 600 }}>Payable Days</span>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#16a34a' }}>{selectedPayslip.payableDays}</div>
              </div>
              <div>
                <span style={{ fontSize: '11px', color: '#1e40af', textTransform: 'uppercase', fontWeight: 600 }}>Loss of Pay (LOP)</span>
                <div style={{ fontSize: '18px', fontWeight: 700, color: selectedPayslip.lopDays > 0 ? '#dc2626' : '#1e3a8a' }}>
                  {selectedPayslip.lopDays}
                </div>
              </div>
            </div>

            {/* Two Column Earnings & Deductions Tables */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '20px' }}>
              {/* Earnings Column */}
              <div style={{ border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden' }}>
                <div style={{ background: '#f8fafc', padding: '10px 14px', borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: '13px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>EARNINGS</span>
                  <span>AMOUNT (₹)</span>
                </div>
                <div style={{ padding: '8px 14px', fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px dashed var(--border)' }}>
                    <span>Basic Salary</span>
                    <strong>{formatCurrency(selectedPayslip.basicSalary)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px dashed var(--border)' }}>
                    <span>House Rent Allowance (HRA)</span>
                    <strong>{formatCurrency(selectedPayslip.hra)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px dashed var(--border)' }}>
                    <span>Special Allowance</span>
                    <strong>{formatCurrency(selectedPayslip.specialAllowance)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px dashed var(--border)' }}>
                    <span>Conveyance Allowance</span>
                    <strong>{formatCurrency(1600)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                    <span>Medical Allowance</span>
                    <strong>{formatCurrency(1250)}</strong>
                  </div>
                </div>
                <div style={{ background: '#f1f5f9', padding: '10px 14px', borderTop: '1px solid var(--border)', fontWeight: 700, fontSize: '13px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>Total Gross Earnings (A)</span>
                  <span style={{ color: 'var(--primary)' }}>{formatCurrency(selectedPayslip.grossSalary)}</span>
                </div>
              </div>

              {/* Deductions Column */}
              <div style={{ border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden' }}>
                <div style={{ background: '#f8fafc', padding: '10px 14px', borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: '13px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>DEDUCTIONS</span>
                  <span>AMOUNT (₹)</span>
                </div>
                <div style={{ padding: '8px 14px', fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px dashed var(--border)' }}>
                    <span>Provident Fund (EPF 12%)</span>
                    <strong style={{ color: '#dc2626' }}>{formatCurrency(selectedPayslip.pfDeduction)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px dashed var(--border)' }}>
                    <span>Professional Tax (PT)</span>
                    <strong style={{ color: '#dc2626' }}>{formatCurrency(selectedPayslip.taxDeduction)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px dashed var(--border)' }}>
                    <span>Tax Deducted at Source (TDS)</span>
                    <strong style={{ color: '#dc2626' }}>{formatCurrency(0)}</strong>
                  </div>
                  {selectedPayslip.lopDays > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                      <span>Loss of Pay Deduction</span>
                      <strong style={{ color: '#dc2626' }}>
                        {formatCurrency(Math.round((selectedPayslip.grossSalary / selectedPayslip.calendarDays) * selectedPayslip.lopDays))}
                      </strong>
                    </div>
                  )}
                </div>
                <div style={{ background: '#f1f5f9', padding: '10px 14px', borderTop: '1px solid var(--border)', fontWeight: 700, fontSize: '13px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>Total Deductions (B)</span>
                  <span style={{ color: '#dc2626' }}>{formatCurrency(selectedPayslip.totalDeductions)}</span>
                </div>
              </div>
            </div>

            {/* Net Salary Highlight & Amount in Words */}
            <div style={{ background: '#f0fdf4', border: '2px solid #86efac', borderRadius: '10px', padding: '16px 20px', marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#166534', textTransform: 'uppercase' }}>
                    Net Take-Home Pay (A - B)
                  </span>
                  <div style={{ fontSize: '13px', color: '#15803d', marginTop: '2px' }}>
                    Disbursed directly to Bank Account • RTGS / NEFT Ref: UPASTHIQ-{selectedPayslip.id.slice(0, 8)}
                  </div>
                </div>
                <div style={{ fontSize: '28px', fontWeight: 800, color: '#14532d', fontFamily: 'monospace' }}>
                  {formatCurrency(selectedPayslip.netPayable)}
                </div>
              </div>

              <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px dashed #86efac', fontSize: '13px', color: '#166534', fontStyle: 'italic' }}>
                Amount in Words: <strong>{numberToWordsINR(selectedPayslip.netPayable)}</strong>
              </div>
            </div>

            {/* System Verification Sign-off */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', fontSize: '11px', color: 'var(--text-muted)', paddingTop: '12px', borderTop: '1px solid var(--border)' }}>
              <div>
                <div>This is a computer-generated salary slip and does not require a physical signature.</div>
                <div>Generated on: {selectedPayslip.publishedAt ? new Date(selectedPayslip.publishedAt).toLocaleString('en-IN') : new Date().toLocaleString('en-IN')} IST</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <strong>Authorized Signatory</strong>
                <div>Upasthiq HRMS Platform</div>
              </div>
            </div>

            {/* Action buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => window.print()}
              >
                <Printer size={16} /> Print / Save as PDF
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => setSelectedPayslip(null)}
              >
                Close Statement
              </button>
            </div>
          </div>
        </Drawer>
      )}
    </div>
  );
}
