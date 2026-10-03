import { describe, expect, it } from 'vitest';
import { computeTaxComparison, formatINR } from './tax';

describe('Income Tax Calculator (tax.ts)', () => {
  it('formats INR currency properly', () => {
    expect(formatINR(50000)).toMatch(/₹\s*50,000|50,000/);
  });

  it('calculates zero tax for gross salary up to 7.75L in New Regime due to standard deduction + 87A rebate', () => {
    const result = computeTaxComparison({
      grossAnnualSalary: 775000,
      regime: 'new',
    });
    // Gross: 775000 - 75000 Std Ded = 7,00,000 taxable.
    // Under 115BAC rebate u/s 87A applies up to 7L taxable => Tax is 0!
    expect(result.newRegime.standardDeduction).toBe(75000);
    expect(result.newRegime.taxableIncome).toBe(700000);
    expect(result.newRegime.totalTax).toBe(0);
    expect(result.newRegime.monthlyTds).toBe(0);
  });

  it('calculates Old Regime deductions with 80C capped at 1.5L and parents senior citizen 80D', () => {
    const result = computeTaxComparison({
      grossAnnualSalary: 1200000,
      regime: 'old',
      epfContribution: 50000,
      ppf: 70000,
      elss: 50000, // Total 80C = 1,70,000 -> capped at 1,50,000
      mediclaimSelf: 25000,
      mediclaimParents: 50000,
      parentsSenior: true, // Senior citizen max 50k
      nps: 50000,
      homeLoanInterest: 200000,
      monthlyRent: 20000,
      isMetro: true,
      educationLoanInterest: 20000,
    });

    expect(result.oldRegime.eligible80C).toBe(150000);
    expect(result.oldRegime.eligible80D).toBe(75000); // 25k self + 50k parents
    expect(result.oldRegime.eligibleNps).toBe(50000);
    expect(result.oldRegime.eligibleHomeLoanInterest).toBe(200000);
    expect(result.oldRegime.standardDeduction).toBe(50000);

    // Total deductions = 50k + 150k + 75k + 50k + 200k + HRA + 20k
    expect(result.oldRegime.totalDeductions).toBeGreaterThan(500000);
    expect(result.oldRegime.taxableIncome).toBeLessThan(700000);
  });

  it('determines the recommended regime and tax savings accurately', () => {
    // With very few deductions, New Regime is usually better
    const lowDeductions = computeTaxComparison({
      grossAnnualSalary: 1000000,
      regime: 'new',
      epfContribution: 20000,
    });

    expect(lowDeductions.recommendedRegime).toBe('new');
    expect(lowDeductions.taxDifference).toBeGreaterThan(0);
    expect(lowDeductions.newRegime.totalTax).toBeLessThan(lowDeductions.oldRegime.totalTax);
  });
});
