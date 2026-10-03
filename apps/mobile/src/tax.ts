import type { TaxDeclaration } from '@upasthiq/contracts';

export interface TaxCalculationParams {
  grossAnnualSalary: number;
  regime: 'new' | 'old';
  financialYear?: string;
  epfContribution?: number;
  ppf?: number;
  elss?: number;
  lifeInsurance?: number;
  homeLoanPrincipal?: number;
  tuitionFees?: number;
  mediclaimSelf?: number;
  mediclaimParents?: number;
  parentsSenior?: boolean;
  nps?: number;
  homeLoanInterest?: number;
  monthlyRent?: number;
  isMetro?: boolean;
  educationLoanInterest?: number;
}

export interface TaxBreakdown {
  standardDeduction: number;
  eligible80C: number;
  eligible80D: number;
  eligibleNps: number;
  eligibleHomeLoanInterest: number;
  eligibleHraExemption: number;
  totalDeductions: number;
  taxableIncome: number;
  taxBeforeCess: number;
  cess: number;
  totalTax: number;
  monthlyTds: number;
}

export interface TaxComparisonResult {
  oldRegime: TaxBreakdown;
  newRegime: TaxBreakdown;
  recommendedRegime: 'new' | 'old';
  taxDifference: number;
  activeRegime: 'new' | 'old';
  activeTotalTax: number;
  activeMonthlyTds: number;
}

export function computeTaxComparison(params: TaxCalculationParams): TaxComparisonResult {
  const gross = Math.max(0, Number(params.grossAnnualSalary) || 0);

  // 1. Chapter VI-A Deductions
  const raw80C =
    (Number(params.epfContribution) || 0) +
    (Number(params.ppf) || 0) +
    (Number(params.elss) || 0) +
    (Number(params.lifeInsurance) || 0) +
    (Number(params.homeLoanPrincipal) || 0) +
    (Number(params.tuitionFees) || 0);
  const eligible80C = Math.min(raw80C, 150000);

  const maxParents80D = params.parentsSenior ? 50000 : 25000;
  const eligible80DSelf = Math.min(Number(params.mediclaimSelf) || 0, 25000);
  const eligible80DParents = Math.min(Number(params.mediclaimParents) || 0, maxParents80D);
  const eligible80D = eligible80DSelf + eligible80DParents;

  const eligibleNps = Math.min(Number(params.nps) || 0, 50000);
  const eligibleHomeLoanInterest = Math.min(Number(params.homeLoanInterest) || 0, 200000);
  const eduLoan = Number(params.educationLoanInterest) || 0;

  // HRA Exemption Formula
  const estimatedBasic = gross * 0.5;
  const estimatedAnnualHra = gross * 0.25;
  const annualRentPaid = (Number(params.monthlyRent) || 0) * 12;
  const rentMinus10PercentBasic = Math.max(0, annualRentPaid - 0.1 * estimatedBasic);
  const percentBasic = params.isMetro ? 0.5 * estimatedBasic : 0.4 * estimatedBasic;
  const eligibleHraExemption =
    annualRentPaid > 0 ? Math.min(estimatedAnnualHra, rentMinus10PercentBasic, percentBasic) : 0;

  // --- Old Regime Computation ---
  const oldStandardDeduction = 50000;
  const oldTotalDeductions =
    oldStandardDeduction +
    eligible80C +
    eligible80D +
    eligibleNps +
    eligibleHomeLoanInterest +
    eligibleHraExemption +
    eduLoan;
  const oldTaxableIncome = Math.max(0, gross - oldTotalDeductions);

  let oldTax = 0;
  if (oldTaxableIncome <= 250000) {
    oldTax = 0;
  } else if (oldTaxableIncome <= 500000) {
    oldTax = (oldTaxableIncome - 250000) * 0.05;
  } else if (oldTaxableIncome <= 1000000) {
    oldTax = 12500 + (oldTaxableIncome - 500000) * 0.2;
  } else {
    oldTax = 112500 + (oldTaxableIncome - 1000000) * 0.3;
  }
  // Section 87A rebate under Old Regime (up to 5L)
  if (oldTaxableIncome <= 500000) {
    oldTax = 0;
  }
  const oldCess = Math.round(oldTax * 0.04);
  const oldTotalTax = oldTax + oldCess;

  const oldBreakdown: TaxBreakdown = {
    standardDeduction: oldStandardDeduction,
    eligible80C,
    eligible80D,
    eligibleNps,
    eligibleHomeLoanInterest,
    eligibleHraExemption,
    totalDeductions: oldTotalDeductions,
    taxableIncome: oldTaxableIncome,
    taxBeforeCess: Math.round(oldTax),
    cess: oldCess,
    totalTax: oldTotalTax,
    monthlyTds: Math.round(oldTotalTax / 12),
  };

  // --- New Regime Computation (Section 115BAC) ---
  const newStandardDeduction = 75000;
  const newTaxableIncome = Math.max(0, gross - newStandardDeduction);

  let newTax = 0;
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
  // Section 87A rebate under New Regime (up to 7L)
  if (newTaxableIncome <= 700000) {
    newTax = 0;
  }
  const newCess = Math.round(newTax * 0.04);
  const newTotalTax = newTax + newCess;

  const newBreakdown: TaxBreakdown = {
    standardDeduction: newStandardDeduction,
    eligible80C: 0,
    eligible80D: 0,
    eligibleNps: 0,
    eligibleHomeLoanInterest: 0,
    eligibleHraExemption: 0,
    totalDeductions: newStandardDeduction,
    taxableIncome: newTaxableIncome,
    taxBeforeCess: Math.round(newTax),
    cess: newCess,
    totalTax: newTotalTax,
    monthlyTds: Math.round(newTotalTax / 12),
  };

  const recommendedRegime: 'new' | 'old' = newTotalTax <= oldTotalTax ? 'new' : 'old';
  const taxDifference = Math.abs(oldTotalTax - newTotalTax);
  const activeRegime = params.regime || 'new';
  const activeBreakdown = activeRegime === 'new' ? newBreakdown : oldBreakdown;

  return {
    oldRegime: oldBreakdown,
    newRegime: newBreakdown,
    recommendedRegime,
    taxDifference,
    activeRegime,
    activeTotalTax: activeBreakdown.totalTax,
    activeMonthlyTds: activeBreakdown.monthlyTds,
  };
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}
