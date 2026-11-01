import { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Percent,
  Printer,
  Save,
  ShieldCheck,
} from 'lucide-react';
import type { Session, TaxDeclaration as Declaration } from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { formatCurrency } from './format';

interface TaxDeclarationProps {
  session: Session;
  annualSalary?: number;
}

export function TaxDeclaration({ session, annualSalary = 750000 }: TaxDeclarationProps) {
  const storageKey = `upasthiq_tax_decl_${session.user.id}`;

  const [grossAnnualSalary, setGrossAnnualSalary] = useState(annualSalary);
  const [regime, setRegime] = useState<'new' | 'old'>('new');
  const [financialYear, setFinancialYear] = useState('2026-2027');

  // Section 80C (Max 1,50,000)
  const [epfContribution, setEpfContribution] = useState(Math.round(annualSalary * 0.4 * 0.12));
  const [ppf, setPpf] = useState(50000);
  const [elss, setElss] = useState(30000);
  const [lifeInsurance, setLifeInsurance] = useState(25000);
  const [homeLoanPrincipal, setHomeLoanPrincipal] = useState(0);
  const [tuitionFees, setTuitionFees] = useState(0);

  // Section 80D (Health Insurance)
  const [mediclaimSelf, setMediclaimSelf] = useState(20000);
  const [mediclaimParents, setMediclaimParents] = useState(25000);
  const [parentsSenior, setParentsSenior] = useState(false);

  // Section 80CCD(1B) (NPS - Max 50,000)
  const [nps, setNps] = useState(25000);

  // Section 24(b) (Home Loan Interest - Max 2,00,000)
  const [homeLoanInterest, setHomeLoanInterest] = useState(0);

  // Section 10(13A) (HRA Exemption)
  const [monthlyRent, setMonthlyRent] = useState(15000);
  const [isMetro, setIsMetro] = useState(true);
  const [landlordPan, setLandlordPan] = useState('');

  // Other
  const [educationLoanInterest, setEducationLoanInterest] = useState(0);

  const [notice, setNotice] = useState('');
  const [savedDeclarations, setSavedDeclarations] = useState<Declaration[]>([]);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // Server is authoritative across web and mobile. Existing local drafts remain
  // available to their owner until explicitly saved to the shared backend.
  useEffect(() => {
    let active = true;
    setLoaded(false);
    api<{ items: Declaration[] }>('/me/tax-declarations').then(result => {
      if (!active) return;
      setSavedDeclarations(result.items);
      const saved = localStorage.getItem(storageKey);
      const d = result.items.find(item => item.financialYear === financialYear) ?? (saved ? JSON.parse(saved) as Partial<Declaration> : undefined);
      if (d) {
        if (d.regime) setRegime(d.regime);
        if (d.grossAnnualSalary !== undefined) setGrossAnnualSalary(d.grossAnnualSalary);
        if (d.epfContribution !== undefined) setEpfContribution(d.epfContribution);
        if (d.educationLoanInterest !== undefined) setEducationLoanInterest(d.educationLoanInterest);
        if (d.ppf !== undefined) setPpf(d.ppf);
        if (d.elss !== undefined) setElss(d.elss);
        if (d.lifeInsurance !== undefined) setLifeInsurance(d.lifeInsurance);
        if (d.homeLoanPrincipal !== undefined) setHomeLoanPrincipal(d.homeLoanPrincipal);
        if (d.tuitionFees !== undefined) setTuitionFees(d.tuitionFees);
        if (d.mediclaimSelf !== undefined) setMediclaimSelf(d.mediclaimSelf);
        if (d.mediclaimParents !== undefined) setMediclaimParents(d.mediclaimParents);
        if (d.parentsSenior !== undefined) setParentsSenior(d.parentsSenior);
        if (d.nps !== undefined) setNps(d.nps);
        if (d.homeLoanInterest !== undefined) setHomeLoanInterest(d.homeLoanInterest);
        if (d.monthlyRent !== undefined) setMonthlyRent(d.monthlyRent);
        if (d.isMetro !== undefined) setIsMetro(d.isMetro);
        if (d.landlordPan !== undefined) setLandlordPan(d.landlordPan);
      }
      setLoaded(true);
    }).catch(error => { if (active) setNotice(messageOf(error)); });
    return () => { active = false; };
  }, [storageKey, session.company.id, financialYear]);

  async function handleSave() {
    if (!loaded || saving) return;
    setSaving(true);
    try {
      const stateToSave = {
        financialYear,
        regime,
        grossAnnualSalary,
        epfContribution,
        educationLoanInterest,
        ppf,
        elss,
        lifeInsurance,
        homeLoanPrincipal,
        tuitionFees,
        mediclaimSelf,
        mediclaimParents,
        parentsSenior,
        nps,
        homeLoanInterest,
        monthlyRent,
        isMetro,
        landlordPan,
        version: savedDeclarations.find(item => item.financialYear === financialYear)?.version ?? 0,
      };
      const { declaration } = await api<{ declaration: Declaration }>('/me/tax-declarations', { method: 'PATCH', body: stateToSave });
      setSavedDeclarations(previous => [...previous.filter(item => item.financialYear !== financialYear), declaration]);
      setNotice('Declaration saved to your company workspace and available on your other devices.');
    } catch (error) { setNotice(messageOf(error)); }
    finally { setSaving(false); }
  }

  // Deductions Calculation
  // 80C total capped at 1,50,000
  const raw80C = epfContribution + ppf + elss + lifeInsurance + homeLoanPrincipal + tuitionFees;
  const eligible80C = Math.min(raw80C, 150000);

  // 80D max 25k (self) + 25k/50k (parents)
  const maxParents80D = parentsSenior ? 50000 : 25000;
  const eligible80DSelf = Math.min(mediclaimSelf, 25000);
  const eligible80DParents = Math.min(mediclaimParents, maxParents80D);
  const eligible80D = eligible80DSelf + eligible80DParents;

  // 80CCD(1B) max 50,000
  const eligibleNps = Math.min(nps, 50000);

  // Section 24 max 2,00,000
  const eligibleHomeLoanInterest = Math.min(homeLoanInterest, 200000);

  // HRA Exemption (Approximate formula: Min of: Actual HRA, Rent - 10% Basic, 50%/40% Basic)
  const estimatedBasic = grossAnnualSalary * 0.5;
  const estimatedAnnualHra = grossAnnualSalary * 0.25;
  const annualRentPaid = monthlyRent * 12;
  const rentMinus10PercentBasic = Math.max(0, annualRentPaid - 0.1 * estimatedBasic);
  const percentBasic = isMetro ? 0.5 * estimatedBasic : 0.4 * estimatedBasic;
  const eligibleHraExemption = annualRentPaid > 0 ? Math.min(estimatedAnnualHra, rentMinus10PercentBasic, percentBasic) : 0;

  // Old Regime Tax Computation
  const oldStandardDeduction = 50000;
  const oldTotalDeductions = oldStandardDeduction + eligible80C + eligible80D + eligibleNps + eligibleHomeLoanInterest + eligibleHraExemption + educationLoanInterest;
  const oldTaxableIncome = Math.max(0, grossAnnualSalary - oldTotalDeductions);

  let oldTax: number;
  if (oldTaxableIncome <= 250000) {
    oldTax = 0;
  } else if (oldTaxableIncome <= 500000) {
    oldTax = (oldTaxableIncome - 250000) * 0.05;
  } else if (oldTaxableIncome <= 1000000) {
    oldTax = 12500 + (oldTaxableIncome - 500000) * 0.2;
  } else {
    oldTax = 112500 + (oldTaxableIncome - 1000000) * 0.3;
  }
  // Rebate u/s 87A under Old Regime (up to 5,00,000)
  if (oldTaxableIncome <= 500000) {
    oldTax = 0;
  }
  const oldCess = Math.round(oldTax * 0.04);
  const oldTotalTax = oldTax + oldCess;

  // New Regime Tax Computation (FY 2025-26 & 2026-27 Slabs)
  const newStandardDeduction = 75000;
  const newTaxableIncome = Math.max(0, grossAnnualSalary - newStandardDeduction);

  let newTax: number;
  if (newTaxableIncome <= 300000) {
    newTax = 0;
  } else if (newTaxableIncome <= 700000) {
    newTax = (newTaxableIncome - 300000) * 0.05;
  } else if (newTaxableIncome <= 1000000) {
    newTax = 20000 + (newTaxableIncome - 700000) * 0.1;
  } else if (newTaxableIncome <= 1200000) {
    newTax = 50000 + (newTaxableIncome - 1000000) * 0.15;
  } else if (newTaxableIncome <= 1500000) {
    newTax = 80000 + (newTaxableIncome - 1200000) * 0.2;
  } else {
    newTax = 140000 + (newTaxableIncome - 1500000) * 0.3;
  }
  // Rebate u/s 87A under New Regime (up to 7,00,000)
  if (newTaxableIncome <= 700000) {
    newTax = 0;
  }
  const newCess = Math.round(newTax * 0.04);
  const newTotalTax = newTax + newCess;

  const currentTotalTax = regime === 'new' ? newTotalTax : oldTotalTax;
  const currentMonthlyTds = Math.round(currentTotalTax / 12);
  const taxDifference = Math.abs(oldTotalTax - newTotalTax);
  const recommendedRegime = newTotalTax <= oldTotalTax ? 'new' : 'old';

  return (
    <div className="tax-declaration-portal" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header & Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <span className="eyebrow">INCOME TAX & COMPLIANCE (Upasthiq Standard)</span>
          <h2 style={{ margin: '4px 0 0', fontSize: '24px' }}>IT Declaration & Tax Planner</h2>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '14px' }}>
            Declare Chapter VI-A investments, compare Old vs New Tax Regimes, and optimize your monthly take-home salary.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <select
            value={financialYear}
            onChange={e => setFinancialYear(e.target.value)}
            style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '13px', fontWeight: 600 }}
          >
            <option value="2026-2027">FY 2026-2027 (AY 2027-28)</option>
            <option value="2025-2026">FY 2025-2026 (AY 2026-27)</option>
          </select>

          <button
            type="button"
            className="button button-secondary"
            onClick={() => window.print()}
            title="Print Declaration"
          >
            <Printer size={16} /> Print Form
          </button>

          <button
            type="button"
            className="button button-primary"
            onClick={handleSave} disabled={saving || !loaded}
          >
            <Save size={16} /> Save Declaration
          </button>
        </div>
      </div>

      {notice && (
        <div style={{ background: '#dcfce7', border: '1px solid #86efac', padding: '12px 16px', borderRadius: '8px', color: '#166534', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle2 size={18} />
          {notice}
        </div>
      )}

      {/* Regime Comparator Banner */}
      <div className="panel" style={{ padding: '24px', background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', color: '#ffffff', borderRadius: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '20px' }}>
          <div>
            <span style={{ fontSize: '12px', letterSpacing: '0.05em', color: '#38bdf8', textTransform: 'uppercase', fontWeight: 700 }}>
              TAX REGIME COMPARISON & RECOMMENDATION
            </span>
            <h3 style={{ margin: '8px 0 4px', fontSize: '22px', color: '#ffffff' }}>
              {recommendedRegime === regime ? (
                <>You have selected the optimal regime! 🎉</>
              ) : (
                <>
                  Switch to {recommendedRegime === 'new' ? 'New Tax Regime' : 'Old Tax Regime'} to save{' '}
                  <span style={{ color: '#4ade80', fontWeight: 800 }}>{formatCurrency(taxDifference)}</span> per year!
                </>
              )}
            </h3>
            <p style={{ margin: 0, color: '#94a3b8', fontSize: '13px' }}>
              Based on your declared investments of {formatCurrency(eligible80C + eligible80D + eligibleNps + eligibleHraExemption)} and annual gross CTC of {formatCurrency(grossAnnualSalary)}.
            </p>
          </div>

          <div style={{ display: 'flex', background: 'rgba(255, 255, 255, 0.1)', padding: '4px', borderRadius: '10px' }}>
            <button
              type="button"
              onClick={() => setRegime('new')}
              style={{
                padding: '8px 18px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 600,
                color: regime === 'new' ? '#0f172a' : '#ffffff',
                background: regime === 'new' ? '#38bdf8' : 'transparent',
                transition: 'all 0.2s',
              }}
            >
              New Regime (Default)
            </button>
            <button
              type="button"
              onClick={() => setRegime('old')}
              style={{
                padding: '8px 18px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 600,
                color: regime === 'old' ? '#0f172a' : '#ffffff',
                background: regime === 'old' ? '#38bdf8' : 'transparent',
                transition: 'all 0.2s',
              }}
            >
              Old Regime (With Exemptions)
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginTop: '24px', paddingTop: '20px', borderTop: '1px solid rgba(255, 255, 255, 0.15)' }}>
          <div style={{ background: 'rgba(255, 255, 255, 0.05)', padding: '16px', borderRadius: '12px' }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Tax Under New Regime</span>
            <div style={{ fontSize: '24px', fontWeight: 700, color: '#38bdf8', margin: '4px 0' }}>
              {formatCurrency(newTotalTax)} <span style={{ fontSize: '12px', color: '#94a3b8' }}>/ yr</span>
            </div>
            <div style={{ fontSize: '11px', color: '#cbd5e1' }}>Standard Deduction: ₹75,000 · Zero tax up to ₹7L</div>
          </div>

          <div style={{ background: 'rgba(255, 255, 255, 0.05)', padding: '16px', borderRadius: '12px' }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Tax Under Old Regime</span>
            <div style={{ fontSize: '24px', fontWeight: 700, color: '#f87171', margin: '4px 0' }}>
              {formatCurrency(oldTotalTax)} <span style={{ fontSize: '12px', color: '#94a3b8' }}>/ yr</span>
            </div>
            <div style={{ fontSize: '11px', color: '#cbd5e1' }}>Total Deductions: {formatCurrency(oldTotalDeductions)}</div>
          </div>

          <div style={{ background: 'rgba(255, 255, 255, 0.05)', padding: '16px', borderRadius: '12px' }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Active Monthly TDS Deduction</span>
            <div style={{ fontSize: '24px', fontWeight: 800, color: '#4ade80', margin: '4px 0' }}>
              {formatCurrency(currentMonthlyTds)} <span style={{ fontSize: '12px', color: '#94a3b8' }}>/ mo</span>
            </div>
            <div style={{ fontSize: '11px', color: '#cbd5e1' }}>Deducted from your monthly payslip</div>
          </div>
        </div>
      </div>

      {/* Main Grid: Declaration Form & Live Summary */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '24px' }}>
        {/* Left Column: Investment Form */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Base Salary Input */}
          <div className="panel" style={{ padding: '20px' }}>
            <h4 style={{ margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Percent size={18} style={{ color: 'var(--primary)' }} />
              Annual Gross CTC (Gross Income)
            </h4>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-muted)' }}>₹</span>
              <input
                type="number"
                step="5000"
                min="100000"
                value={grossAnnualSalary}
                onChange={e => setGrossAnnualSalary(Number(e.target.value) || 0)}
                style={{ fontSize: '18px', fontWeight: 700, padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', width: '100%' }}
              />
            </div>
            <p style={{ margin: '8px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
              Monthly Gross equivalent: {formatCurrency(Math.round(grossAnnualSalary / 12))} / month
            </p>
          </div>

          {/* Section 80C */}
          <div className="panel" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', borderBottom: '1px solid var(--border)', paddingBottom: '8px' }}>
              <div>
                <h4 style={{ margin: 0 }}>Section 80C Investments</h4>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Maximum cumulative deduction: ₹1,50,000</span>
              </div>
              <span className={`badge ${raw80C >= 150000 ? 'badge-active' : 'badge-warning'}`}>
                {formatCurrency(eligible80C)} / ₹1.5L
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  EPF Contribution (Auto)
                </label>
                <input
                  type="number"
                  value={epfContribution}
                  onChange={e => setEpfContribution(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Public Provident Fund (PPF)
                </label>
                <input
                  type="number"
                  value={ppf}
                  onChange={e => setPpf(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  ELSS Mutual Funds
                </label>
                <input
                  type="number"
                  value={elss}
                  onChange={e => setElss(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Life Insurance Premium (LIC)
                </label>
                <input
                  type="number"
                  value={lifeInsurance}
                  onChange={e => setLifeInsurance(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Home Loan Principal
                </label>
                <input
                  type="number"
                  value={homeLoanPrincipal}
                  onChange={e => setHomeLoanPrincipal(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Children School Tuition Fees
                </label>
                <input
                  type="number"
                  value={tuitionFees}
                  onChange={e => setTuitionFees(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
              </div>
            </div>
          </div>

          {/* Section 80D Mediclaim */}
          <div className="panel" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', borderBottom: '1px solid var(--border)', paddingBottom: '8px' }}>
              <div>
                <h4 style={{ margin: 0 }}>Section 80D Health Insurance</h4>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Self/Family (Max ₹25k) + Parents (Max ₹25k / ₹50k)</span>
              </div>
              <span className="badge badge-active">{formatCurrency(eligible80D)}</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Self, Spouse & Children
                </label>
                <input
                  type="number"
                  value={mediclaimSelf}
                  onChange={e => setMediclaimSelf(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Eligible: {formatCurrency(eligible80DSelf)}</span>
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Parents Mediclaim
                </label>
                <input
                  type="number"
                  value={mediclaimParents}
                  onChange={e => setMediclaimParents(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
                  <input
                    type="checkbox"
                    id="seniorParents"
                    checked={parentsSenior}
                    onChange={e => setParentsSenior(e.target.checked)}
                  />
                  <label htmlFor="seniorParents" style={{ fontSize: '11px', color: 'var(--text-muted)', cursor: 'pointer' }}>
                    Parents are Senior Citizens (≥60y)
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Section 80CCD & Section 24 */}
          <div className="panel" style={{ padding: '20px' }}>
            <h4 style={{ margin: '0 0 14px', borderBottom: '1px solid var(--border)', paddingBottom: '8px' }}>
              Additional Tax Exemptions
            </h4>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Section 80CCD(1B) NPS (Max ₹50,000)
                </label>
                <input
                  type="number"
                  value={nps}
                  onChange={e => setNps(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Eligible: {formatCurrency(eligibleNps)}</span>
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Section 24(b) Home Loan Interest (Max ₹2L)
                </label>
                <input
                  type="number"
                  value={homeLoanInterest}
                  onChange={e => setHomeLoanInterest(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Eligible: {formatCurrency(eligibleHomeLoanInterest)}</span>
              </div>
            </div>
          </div>

          {/* HRA Exemption */}
          <div className="panel" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', borderBottom: '1px solid var(--border)', paddingBottom: '8px' }}>
              <div>
                <h4 style={{ margin: 0 }}>House Rent Allowance (HRA) Exemption</h4>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Calculated u/s 10(13A) under Old Tax Regime</span>
              </div>
              <span className="badge badge-active">{formatCurrency(eligibleHraExemption)}</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Monthly Rent Paid
                </label>
                <input
                  type="number"
                  value={monthlyRent}
                  onChange={e => setMonthlyRent(Number(e.target.value) || 0)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  City Type
                </label>
                <select
                  value={isMetro ? 'metro' : 'non_metro'}
                  onChange={e => setIsMetro(e.target.value === 'metro')}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                >
                  <option value="metro">Metro (Delhi, Mumbai, Kolkata, Chennai - 50%)</option>
                  <option value="non_metro">Non-Metro (Bengaluru, Pune, Hyderabad, etc. - 40%)</option>
                </select>
              </div>

              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Landlord's PAN (Mandatory if Annual Rent &gt; ₹1,00,000)
                </label>
                <input
                  type="text"
                  maxLength={10}
                  placeholder="e.g. ABCDE1234F"
                  value={landlordPan}
                  onChange={e => setLandlordPan(e.target.value.toUpperCase())}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)', textTransform: 'uppercase' }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Live Tax Breakdown Card */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="panel" style={{ padding: '24px', position: 'sticky', top: '90px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px' }}>Active Tax Breakdown</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Calculating under <strong>{regime === 'new' ? 'New Tax Regime' : 'Old Tax Regime'}</strong>
                </span>
              </div>
              <span className="badge badge-active">{financialYear}</span>
            </div>

            <dl className="details-list" style={{ gridTemplateColumns: '1fr', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed var(--border)' }}>
                <dt>Gross Annual CTC</dt>
                <dd style={{ fontWeight: 600 }}>{formatCurrency(grossAnnualSalary)}</dd>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed var(--border)' }}>
                <dt>Standard Deduction</dt>
                <dd style={{ fontWeight: 600, color: '#16a34a' }}>
                  - {formatCurrency(regime === 'new' ? newStandardDeduction : oldStandardDeduction)}
                </dd>
              </div>

              {regime === 'old' && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed var(--border)' }}>
                    <dt>Section 80C Deduction</dt>
                    <dd style={{ fontWeight: 600, color: '#16a34a' }}>- {formatCurrency(eligible80C)}</dd>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed var(--border)' }}>
                    <dt>Section 80D (Health Insurance)</dt>
                    <dd style={{ fontWeight: 600, color: '#16a34a' }}>- {formatCurrency(eligible80D)}</dd>
                  </div>

                  {eligibleNps > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed var(--border)' }}>
                      <dt>Section 80CCD(1B) NPS</dt>
                      <dd style={{ fontWeight: 600, color: '#16a34a' }}>- {formatCurrency(eligibleNps)}</dd>
                    </div>
                  )}

                  {eligibleHraExemption > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed var(--border)' }}>
                      <dt>HRA Exemption u/s 10(13A)</dt>
                      <dd style={{ fontWeight: 600, color: '#16a34a' }}>- {formatCurrency(eligibleHraExemption)}</dd>
                    </div>
                  )}

                  {eligibleHomeLoanInterest > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed var(--border)' }}>
                      <dt>Home Loan Interest u/s 24</dt>
                      <dd style={{ fontWeight: 600, color: '#16a34a' }}>- {formatCurrency(eligibleHomeLoanInterest)}</dd>
                    </div>
                  )}
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '2px solid var(--border)', fontWeight: 700 }}>
                <dt>Net Taxable Income</dt>
                <dd style={{ color: 'var(--primary)' }}>
                  {formatCurrency(regime === 'new' ? newTaxableIncome : oldTaxableIncome)}
                </dd>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed var(--border)' }}>
                <dt>Base Income Tax</dt>
                <dd style={{ fontWeight: 600 }}>{formatCurrency(regime === 'new' ? newTax : oldTax)}</dd>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed var(--border)' }}>
                <dt>Health & Education Cess (4%)</dt>
                <dd style={{ fontWeight: 600 }}>{formatCurrency(regime === 'new' ? newCess : oldCess)}</dd>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderTop: '2px solid var(--border)', marginTop: '8px', fontWeight: 800, fontSize: '17px' }}>
                <dt>Total Annual Tax Liability</dt>
                <dd style={{ color: currentTotalTax === 0 ? '#16a34a' : '#dc2626' }}>
                  {formatCurrency(currentTotalTax)}
                </dd>
              </div>
            </dl>

            <div style={{ background: '#f8fafc', border: '1px solid var(--border)', borderRadius: '12px', padding: '16px', marginTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Estimated Monthly TDS</span>
                <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--ink)' }}>
                  {formatCurrency(currentMonthlyTds)} <small style={{ fontSize: '12px', fontWeight: 400, color: 'var(--text-muted)' }}>/ month</small>
                </div>
              </div>
              <button
                type="button"
                className="button button-primary"
                onClick={handleSave} disabled={saving || !loaded}
                style={{ padding: '8px 14px', fontSize: '13px' }}
              >
                Submit Form
              </button>
            </div>

            <div style={{ marginTop: '16px', padding: '12px', borderRadius: '8px', background: '#eff6ff', border: '1px solid #bfdbfe', fontSize: '12px', color: '#1e40af', display: 'flex', gap: '8px' }}>
              <ShieldCheck size={18} style={{ flexShrink: 0 }} />
              <div>
                <strong>HR Verification Note:</strong> Ensure you keep digital copies of rent receipts, insurance premium receipts, and 80C proof for annual tax audit.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
