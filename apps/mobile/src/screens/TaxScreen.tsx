import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { Session, TaxDeclaration as Declaration } from '@upasthiq/contracts';
import { api, getCached } from '../api';
import { computeTaxComparison, formatINR } from '../tax';
import { palette } from '../ui';

interface TaxScreenProps {
  session: Session;
  onError: (e: unknown) => Promise<void>;
  onBack?: () => void;
}

export function TaxScreen({ session, onError, onBack }: TaxScreenProps) {
  const isAdmin = ['owner', 'hr'].includes(session.user.role);
  const [activeTab, setActiveTab] = useState<'declare' | 'computation' | 'team'>(
    'declare'
  );

  // Financial Year Selection
  const [financialYear, setFinancialYear] = useState('2026-2027');

  const cachedDeclarations = getCached<{ items: Declaration[] }>('/me/tax-declarations')?.items;
  const initialCurrent = cachedDeclarations?.find((item) => item.financialYear === financialYear);

  // Form State
  const [grossAnnualSalary, setGrossAnnualSalary] = useState(() => initialCurrent?.grossAnnualSalary ?? 750000);
  const [regime, setRegime] = useState<'new' | 'old'>(() => initialCurrent?.regime ?? 'new');
  const [loading, setLoading] = useState(!cachedDeclarations);

  // Section 80C
  const [epfContribution, setEpfContribution] = useState(36000);
  const [ppf, setPpf] = useState(50000);
  const [elss, setElss] = useState(30000);
  const [lifeInsurance, setLifeInsurance] = useState(25000);
  const [homeLoanPrincipal, setHomeLoanPrincipal] = useState(0);
  const [tuitionFees, setTuitionFees] = useState(0);

  // Section 80D
  const [mediclaimSelf, setMediclaimSelf] = useState(20000);
  const [mediclaimParents, setMediclaimParents] = useState(25000);
  const [parentsSenior, setParentsSenior] = useState(false);

  // NPS & Home Loan & HRA
  const [nps, setNps] = useState(25000);
  const [homeLoanInterest, setHomeLoanInterest] = useState(0);
  const [monthlyRent, setMonthlyRent] = useState(15000);
  const [isMetro, setIsMetro] = useState(true);
  const [landlordPan, setLandlordPan] = useState('');
  const [educationLoanInterest, setEducationLoanInterest] = useState(0);

  // Sync & Server state
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Team declarations (for HR / Owner)
  const [teamDeclarations, setTeamDeclarations] = useState<any[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(false);

  // Live Tax Computation
  const comparison = computeTaxComparison({
    grossAnnualSalary,
    regime,
    financialYear,
    epfContribution,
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
    educationLoanInterest,
  });

  const raw80CTotal =
    epfContribution + ppf + elss + lifeInsurance + homeLoanPrincipal + tuitionFees;
  const progress80C = Math.min(1, raw80CTotal / 150000);

  // Load existing declarations from backend
  useEffect(() => {
    let active = true;
    async function loadData() {
      if (!cachedDeclarations) setLoading(true);
      try {
        const res = await api<{ items: Declaration[] }>('/me/tax-declarations');
        if (!active) return;
        const current = res.items.find((item) => item.financialYear === financialYear);
        if (current) {
          if (current.regime) setRegime(current.regime);
          if (current.grossAnnualSalary !== undefined) setGrossAnnualSalary(current.grossAnnualSalary);
          if (current.epfContribution !== undefined) setEpfContribution(current.epfContribution);
          if (current.ppf !== undefined) setPpf(current.ppf);
          if (current.elss !== undefined) setElss(current.elss);
          if (current.lifeInsurance !== undefined) setLifeInsurance(current.lifeInsurance);
          if (current.homeLoanPrincipal !== undefined) setHomeLoanPrincipal(current.homeLoanPrincipal);
          if (current.tuitionFees !== undefined) setTuitionFees(current.tuitionFees);
          if (current.mediclaimSelf !== undefined) setMediclaimSelf(current.mediclaimSelf);
          if (current.mediclaimParents !== undefined) setMediclaimParents(current.mediclaimParents);
          if (current.parentsSenior !== undefined) setParentsSenior(current.parentsSenior);
          if (current.nps !== undefined) setNps(current.nps);
          if (current.homeLoanInterest !== undefined) setHomeLoanInterest(current.homeLoanInterest);
          if (current.monthlyRent !== undefined) setMonthlyRent(current.monthlyRent);
          if (current.isMetro !== undefined) setIsMetro(current.isMetro);
          if (current.landlordPan !== undefined) setLandlordPan(current.landlordPan);
          if (current.educationLoanInterest !== undefined) setEducationLoanInterest(current.educationLoanInterest);
          setVersion(current.version || 0);
        }
      } catch (err) {
        // Fallback gracefully
      } finally {
        if (active) setLoading(false);
      }
    }
    loadData();
    return () => {
      active = false;
    };
  }, [financialYear]);

  // Load Team Declarations if admin tab selected
  useEffect(() => {
    if (activeTab === 'team' && isAdmin) {
      let active = true;
      setLoadingTeam(true);
      api<{ items: any[] }>('/tax-declarations')
        .then((res) => {
          if (active) setTeamDeclarations(res.items || []);
        })
        .catch((err) => {
          onError(err);
        })
        .finally(() => {
          if (active) setLoadingTeam(false);
        });
      return () => {
        active = false;
      };
    }
  }, [activeTab, isAdmin]);

  // Save Declaration
  async function handleSave() {
    setSaving(true);
    setNotice(null);
    try {
      const payload = {
        financialYear,
        regime,
        grossAnnualSalary,
        epfContribution,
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
        educationLoanInterest,
        version,
      };

      const res = await api<{ declaration: Declaration }>('/me/tax-declarations', {
        method: 'PATCH',
        body: payload,
      });

      if (res.declaration) {
        setVersion(res.declaration.version);
      }
      setNotice({
        message: 'Tax declaration successfully synced and saved with HR compliance!',
        type: 'success',
      });
      setTimeout(() => setNotice(null), 5000);
    } catch (err: any) {
      setNotice({
        message: err.message || 'Failed to save tax declaration',
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  }

  // Export / Print PDF Form
  async function handlePrintForm() {
    setExporting(true);
    try {
      const activeData = regime === 'new' ? comparison.newRegime : comparison.oldRegime;
      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 32px; color: #1e293b; }
            .header { border-bottom: 2px solid #102B55; padding-bottom: 16px; margin-bottom: 24px; }
            h1 { margin: 0; color: #102B55; font-size: 24px; }
            .subtitle { color: #64748B; font-size: 14px; margin-top: 4px; }
            .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; background: #f8fafc; padding: 16px; border-radius: 8px; }
            .section-title { font-size: 16px; font-weight: bold; color: #102B55; margin-top: 24px; margin-bottom: 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            th, td { text-align: left; padding: 10px; border-bottom: 1px solid #e2e8f0; font-size: 13px; }
            th { background: #f1f5f9; font-weight: 600; color: #475569; }
            .amount { text-align: right; font-weight: 600; }
            .badge { display: inline-block; padding: 4px 10px; background: #dcfce7; color: #166534; border-radius: 999px; font-size: 12px; font-weight: 600; }
            .signature { margin-top: 48px; display: flex; justify-content: space-between; }
            .sign-box { border-top: 1px solid #94a3b8; width: 200px; text-align: center; padding-top: 8px; font-size: 13px; color: #64748B; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>UPASTHIQ — INCOME TAX DECLARATION FORM</h1>
            <div class="subtitle">Financial Year: ${financialYear} | Assessment Year: ${financialYear === '2026-2027' ? '2027-2028' : '2026-2027'}</div>
          </div>

          <div class="info-grid">
            <div><strong>Employee:</strong> ${session.user.name} (${session.user.email})</div>
            <div><strong>Company:</strong> ${session.company.name}</div>
            <div><strong>Regime Opted:</strong> <span class="badge">${regime === 'new' ? 'New Tax Regime (Sec 115BAC)' : 'Old Tax Regime'}</span></div>
            <div><strong>Gross Annual CTC:</strong> ${formatINR(grossAnnualSalary)}</div>
          </div>

          <div class="section-title">Investment & Deductions Declared (Chapter VI-A)</div>
          <table>
            <thead>
              <tr>
                <th>Section</th>
                <th>Particulars</th>
                <th style="text-align: right;">Declared (INR)</th>
                <th style="text-align: right;">Eligible Limit (INR)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>80C</strong></td>
                <td>EPF, PPF, ELSS, Life Insurance, Tuition & Principal</td>
                <td class="amount">${formatINR(raw80CTotal)}</td>
                <td class="amount">${formatINR(comparison.oldRegime.eligible80C)}</td>
              </tr>
              <tr>
                <td><strong>80D</strong></td>
                <td>Health Insurance (Self: ${formatINR(mediclaimSelf)}, Parents: ${formatINR(mediclaimParents)})</td>
                <td class="amount">${formatINR(mediclaimSelf + mediclaimParents)}</td>
                <td class="amount">${formatINR(comparison.oldRegime.eligible80D)}</td>
              </tr>
              <tr>
                <td><strong>80CCD(1B)</strong></td>
                <td>National Pension Scheme (NPS)</td>
                <td class="amount">${formatINR(nps)}</td>
                <td class="amount">${formatINR(comparison.oldRegime.eligibleNps)}</td>
              </tr>
              <tr>
                <td><strong>Sec 24(b)</strong></td>
                <td>Interest on Housing Loan</td>
                <td class="amount">${formatINR(homeLoanInterest)}</td>
                <td class="amount">${formatINR(comparison.oldRegime.eligibleHomeLoanInterest)}</td>
              </tr>
              <tr>
                <td><strong>Sec 10(13A)</strong></td>
                <td>House Rent Allowance (HRA) Exemption (Rent: ${formatINR(monthlyRent)}/mo)</td>
                <td class="amount">${formatINR(monthlyRent * 12)}</td>
                <td class="amount">${formatINR(comparison.oldRegime.eligibleHraExemption)}</td>
              </tr>
              <tr>
                <td><strong>Standard Ded.</strong></td>
                <td>Statutory Standard Deduction</td>
                <td class="amount">${formatINR(activeData.standardDeduction)}</td>
                <td class="amount">${formatINR(activeData.standardDeduction)}</td>
              </tr>
            </tbody>
          </table>

          <div class="section-title">Tax Computation Summary (${regime === 'new' ? 'New Regime' : 'Old Regime'})</div>
          <table>
            <tr>
              <td>Gross Annual Salary</td>
              <td class="amount">${formatINR(grossAnnualSalary)}</td>
            </tr>
            <tr>
              <td>Total Deductions & Exemptions</td>
              <td class="amount">- ${formatINR(activeData.totalDeductions)}</td>
            </tr>
            <tr>
              <td><strong>Net Taxable Income</strong></td>
              <td class="amount"><strong>${formatINR(activeData.taxableIncome)}</strong></td>
            </tr>
            <tr>
              <td>Income Tax before Cess (with 87A rebate applied)</td>
              <td class="amount">${formatINR(activeData.taxBeforeCess)}</td>
            </tr>
            <tr>
              <td>Health & Education Cess (4%)</td>
              <td class="amount">${formatINR(activeData.cess)}</td>
            </tr>
            <tr style="background: #f8fafc;">
              <td><strong>Total Estimated Tax Payable</strong></td>
              <td class="amount" style="color: #102B55; font-size: 15px;"><strong>${formatINR(activeData.totalTax)}</strong></td>
            </tr>
            <tr style="background: #f8fafc;">
              <td><strong>Estimated Monthly TDS Deduction</strong></td>
              <td class="amount" style="color: #166534; font-size: 15px;"><strong>${formatINR(activeData.monthlyTds)} / month</strong></td>
            </tr>
          </table>

          <div class="signature">
            <div class="sign-box">Employee Signature</div>
            <div class="sign-box">HR / Approver Signature</div>
          </div>
        </body>
        </html>
      `;

      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf' });
    } catch (err: any) {
      Alert.alert('Export Error', err.message || 'Could not generate tax form PDF.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Navigation & Header */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          {onBack ? (
            <Pressable
              accessibilityRole="button"
              onPress={onBack}
              style={styles.backButton}
            >
              <Ionicons name="arrow-back" size={20} color={palette.ink} />
              <Text style={styles.backButtonText}>Workspace</Text>
            </Pressable>
          ) : null}

          {/* FY Picker */}
          <View style={styles.fyBadge}>
            <Ionicons name="calendar-outline" size={14} color="#15803D" />
            <Text style={styles.fyText}>FY {financialYear}</Text>
          </View>
        </View>

        <Text style={styles.title}>Tax Planner & IT Declaration</Text>
        <Text style={styles.subtitle}>
          Declare Chapter VI-A investments, compare Old vs New regimes, and plan your monthly take-home salary.
        </Text>

        {/* Tab Switcher */}
        <View style={styles.tabs}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setActiveTab('declare')}
            style={[styles.tab, activeTab === 'declare' && styles.activeTab]}
          >
            <Ionicons
              name="document-text-outline"
              size={16}
              color={activeTab === 'declare' ? palette.primary : palette.muted}
            />
            <Text
              style={[
                styles.tabText,
                activeTab === 'declare' && styles.activeTabText,
              ]}
            >
              Declare
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => setActiveTab('computation')}
            style={[styles.tab, activeTab === 'computation' && styles.activeTab]}
          >
            <Ionicons
              name="calculator-outline"
              size={16}
              color={activeTab === 'computation' ? palette.primary : palette.muted}
            />
            <Text
              style={[
                styles.tabText,
                activeTab === 'computation' && styles.activeTabText,
              ]}
            >
              Tax Slabs
            </Text>
          </Pressable>

          {isAdmin ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setActiveTab('team')}
              style={[styles.tab, activeTab === 'team' && styles.activeTab]}
            >
              <Ionicons
                name="people-outline"
                size={16}
                color={activeTab === 'team' ? palette.primary : palette.muted}
              />
              <Text
                style={[
                  styles.tabText,
                  activeTab === 'team' && styles.activeTabText,
                ]}
              >
                Team ({teamDeclarations.length})
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Notice Banner */}
      {notice ? (
        <View
          style={[
            styles.notice,
            notice.type === 'error' ? styles.errorNotice : styles.successNotice,
          ]}
        >
          <Ionicons
            name={
              notice.type === 'error'
                ? 'alert-circle-outline'
                : 'checkmark-circle-outline'
            }
            size={18}
            color={notice.type === 'error' ? palette.error : '#15803D'}
          />
          <Text
            style={[
              styles.noticeText,
              notice.type === 'error'
                ? styles.errorNoticeText
                : styles.successNoticeText,
            ]}
          >
            {notice.message}
          </Text>
        </View>
      ) : null}

      {/* Loading state */}
      {loading && !cachedDeclarations ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={styles.loadingText}>Fetching tax declaration data…</Text>
        </View>
      ) : activeTab === 'team' && isAdmin ? (
        /* Team Declarations Review Tab */
        <View style={styles.teamContainer}>
          <Text style={styles.cardHeading}>Employee Tax Declarations</Text>
          {loadingTeam ? (
            <ActivityIndicator size="small" color={palette.primary} />
          ) : teamDeclarations.length === 0 ? (
            <Text style={styles.emptyText}>No employee declarations submitted yet.</Text>
          ) : (
            teamDeclarations.map((item, idx) => (
              <View key={item.id || idx} style={styles.teamCard}>
                <View style={styles.teamCardHeader}>
                  <Text style={styles.employeeName}>
                    {item.employee?.firstName || item.employeeName || 'Employee'}
                  </Text>
                  <View style={styles.regimePill}>
                    <Text style={styles.regimePillText}>
                      {item.regime === 'new' ? 'New (115BAC)' : 'Old Regime'}
                    </Text>
                  </View>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Gross Annual:</Text>
                  <Text style={styles.detailValue}>
                    {formatINR(item.grossAnnualSalary || 0)}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>80C Claimed:</Text>
                  <Text style={styles.detailValue}>
                    {formatINR(
                      (item.epfContribution || 0) +
                        (item.ppf || 0) +
                        (item.elss || 0) +
                        (item.lifeInsurance || 0)
                    )}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Updated On:</Text>
                  <Text style={styles.detailValue}>
                    {item.updatedAt ? new Date(item.updatedAt).toLocaleDateString() : '—'}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>
      ) : activeTab === 'computation' ? (
        /* Tax Computation & Regime Comparison Tab */
        <View style={styles.computationContainer}>
          {/* Regime Comparison Card */}
          <View style={styles.comparisonCard}>
            <View style={styles.comparisonHeader}>
              <Ionicons name="sparkles" size={20} color="#15803D" />
              <Text style={styles.comparisonTitle}>Smart Regime Comparison</Text>
            </View>

            <View style={styles.comparisonColumns}>
              {/* New Regime */}
              <View
                style={[
                  styles.columnCard,
                  comparison.recommendedRegime === 'new' && styles.recommendedColumn,
                ]}
              >
                {comparison.recommendedRegime === 'new' ? (
                  <View style={styles.recBadge}>
                    <Text style={styles.recBadgeText}>RECOMMENDED</Text>
                  </View>
                ) : null}
                <Text style={styles.columnName}>New Regime (115BAC)</Text>
                <Text style={styles.columnTax}>
                  {formatINR(comparison.newRegime.totalTax)}
                </Text>
                <Text style={styles.columnMuted}>
                  TDS: {formatINR(comparison.newRegime.monthlyTds)} / mo
                </Text>
                <Text style={styles.columnStd}>Std. Ded: ₹75,000</Text>
              </View>

              {/* Old Regime */}
              <View
                style={[
                  styles.columnCard,
                  comparison.recommendedRegime === 'old' && styles.recommendedColumn,
                ]}
              >
                {comparison.recommendedRegime === 'old' ? (
                  <View style={styles.recBadge}>
                    <Text style={styles.recBadgeText}>RECOMMENDED</Text>
                  </View>
                ) : null}
                <Text style={styles.columnName}>Old Tax Regime</Text>
                <Text style={styles.columnTax}>
                  {formatINR(comparison.oldRegime.totalTax)}
                </Text>
                <Text style={styles.columnMuted}>
                  TDS: {formatINR(comparison.oldRegime.monthlyTds)} / mo
                </Text>
                <Text style={styles.columnStd}>
                  Ded: {formatINR(comparison.oldRegime.totalDeductions)}
                </Text>
              </View>
            </View>

            {comparison.taxDifference > 0 ? (
              <View style={styles.savingsBanner}>
                <Ionicons name="trending-down-outline" size={16} color="#15803D" />
                <Text style={styles.savingsText}>
                  You save{' '}
                  <Text style={{ fontWeight: '700' }}>
                    {formatINR(comparison.taxDifference)}
                  </Text>{' '}
                  per year with the{' '}
                  {comparison.recommendedRegime === 'new' ? 'New' : 'Old'} Regime!
                </Text>
              </View>
            ) : null}
          </View>

          {/* Detailed Tax Slabs Card */}
          <View style={styles.card}>
            <Text style={styles.cardHeading}>Tax Slabs Breakdown (Budget 2024 / FY 26-27)</Text>
            <View style={styles.slabRow}>
              <Text style={styles.slabRange}>₹0 - ₹3,00,000</Text>
              <Text style={styles.slabRate}>NIL</Text>
            </View>
            <View style={styles.slabRow}>
              <Text style={styles.slabRange}>₹3,00,001 - ₹7,00,000</Text>
              <Text style={styles.slabRate}>5%</Text>
            </View>
            <View style={styles.slabRow}>
              <Text style={styles.slabRange}>₹7,00,001 - ₹10,00,000</Text>
              <Text style={styles.slabRate}>10%</Text>
            </View>
            <View style={styles.slabRow}>
              <Text style={styles.slabRange}>₹10,00,001 - ₹12,00,000</Text>
              <Text style={styles.slabRate}>15%</Text>
            </View>
            <View style={styles.slabRow}>
              <Text style={styles.slabRange}>₹12,00,001 - ₹15,00,000</Text>
              <Text style={styles.slabRate}>20%</Text>
            </View>
            <View style={styles.slabRow}>
              <Text style={styles.slabRange}>Above ₹15,00,000</Text>
              <Text style={styles.slabRate}>30%</Text>
            </View>
            <Text style={styles.slabNote}>
              * Section 87A rebate applies for taxable income up to ₹7,00,000 (effectively zero tax up to ₹7,75,000 gross).
            </Text>
          </View>
        </View>
      ) : (
        /* Declarations Input Tab */
        <View style={styles.formContainer}>
          {/* Active Regime Selection */}
          <View style={styles.regimeSelectorCard}>
            <Text style={styles.cardHeading}>Select Your Tax Regime</Text>
            <View style={styles.regimeOptions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setRegime('new')}
                style={[
                  styles.regimeOption,
                  regime === 'new' && styles.regimeOptionActive,
                ]}
              >
                <View style={styles.regimeOptionHeader}>
                  <Ionicons
                    name={
                      regime === 'new'
                        ? 'radio-button-on'
                        : 'radio-button-off'
                    }
                    size={20}
                    color={regime === 'new' ? palette.emerald : palette.muted}
                  />
                  <Text style={styles.regimeOptionTitle}>New Regime (115BAC)</Text>
                </View>
                <Text style={styles.regimeOptionSub}>
                  Default regime. ₹75,000 standard deduction, concessional tax rates.
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => setRegime('old')}
                style={[
                  styles.regimeOption,
                  regime === 'old' && styles.regimeOptionActive,
                ]}
              >
                <View style={styles.regimeOptionHeader}>
                  <Ionicons
                    name={
                      regime === 'old'
                        ? 'radio-button-on'
                        : 'radio-button-off'
                    }
                    size={20}
                    color={regime === 'old' ? palette.emerald : palette.muted}
                  />
                  <Text style={styles.regimeOptionTitle}>Old Regime</Text>
                </View>
                <Text style={styles.regimeOptionSub}>
                  Allows Chapter VI-A deductions (80C, 80D, HRA, Home Loan Interest).
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Gross Salary Input */}
          <View style={styles.card}>
            <Text style={styles.cardHeading}>Income Details</Text>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Gross Annual CTC / Salary (₹)</Text>
              <TextInput
                keyboardType="numeric"
                value={String(grossAnnualSalary)}
                onChangeText={(v) => setGrossAnnualSalary(Number(v) || 0)}
                style={styles.input}
                placeholder="e.g. 750000"
              />
              <Text style={styles.inputHint}>
                Estimated Monthly Basic: {formatINR(grossAnnualSalary * 0.5 / 12)}
              </Text>
            </View>
          </View>

          {/* Section 80C Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardHeading}>Section 80C Deductions</Text>
              <Text style={styles.limitTag}>Max ₹1,50,000</Text>
            </View>

            {/* 80C Progress */}
            <View style={styles.progressBarBg}>
              <View
                style={[
                  styles.progressBarFill,
                  { width: `${Math.round(progress80C * 100)}%` },
                ]}
              />
            </View>
            <View style={styles.progressLabelRow}>
              <Text style={styles.progressLabel}>
                Declared: {formatINR(raw80CTotal)}
              </Text>
              <Text style={styles.progressLabel}>
                Eligible: {formatINR(comparison.oldRegime.eligible80C)}
              </Text>
            </View>

            <View style={styles.inputGrid}>
              <View style={styles.inputHalf}>
                <Text style={styles.inputLabel}>EPF Contribution (₹)</Text>
                <TextInput
                  keyboardType="numeric"
                  value={String(epfContribution)}
                  onChangeText={(v) => setEpfContribution(Number(v) || 0)}
                  style={styles.input}
                />
              </View>

              <View style={styles.inputHalf}>
                <Text style={styles.inputLabel}>PPF (₹)</Text>
                <TextInput
                  keyboardType="numeric"
                  value={String(ppf)}
                  onChangeText={(v) => setPpf(Number(v) || 0)}
                  style={styles.input}
                />
              </View>

              <View style={styles.inputHalf}>
                <Text style={styles.inputLabel}>ELSS Mutual Funds (₹)</Text>
                <TextInput
                  keyboardType="numeric"
                  value={String(elss)}
                  onChangeText={(v) => setElss(Number(v) || 0)}
                  style={styles.input}
                />
              </View>

              <View style={styles.inputHalf}>
                <Text style={styles.inputLabel}>Life Insurance (₹)</Text>
                <TextInput
                  keyboardType="numeric"
                  value={String(lifeInsurance)}
                  onChangeText={(v) => setLifeInsurance(Number(v) || 0)}
                  style={styles.input}
                />
              </View>

              <View style={styles.inputHalf}>
                <Text style={styles.inputLabel}>Home Loan Principal (₹)</Text>
                <TextInput
                  keyboardType="numeric"
                  value={String(homeLoanPrincipal)}
                  onChangeText={(v) => setHomeLoanPrincipal(Number(v) || 0)}
                  style={styles.input}
                />
              </View>

              <View style={styles.inputHalf}>
                <Text style={styles.inputLabel}>Tuition Fees (₹)</Text>
                <TextInput
                  keyboardType="numeric"
                  value={String(tuitionFees)}
                  onChangeText={(v) => setTuitionFees(Number(v) || 0)}
                  style={styles.input}
                />
              </View>
            </View>
          </View>

          {/* Section 80D Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardHeading}>Section 80D Health Insurance</Text>
              <Text style={styles.limitTag}>
                Eligible: {formatINR(comparison.oldRegime.eligible80D)}
              </Text>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Self, Spouse & Children (Max ₹25,000)</Text>
              <TextInput
                keyboardType="numeric"
                value={String(mediclaimSelf)}
                onChangeText={(v) => setMediclaimSelf(Number(v) || 0)}
                style={styles.input}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>
                Parents Insurance ({parentsSenior ? 'Max ₹50,000' : 'Max ₹25,000'})
              </Text>
              <TextInput
                keyboardType="numeric"
                value={String(mediclaimParents)}
                onChangeText={(v) => setMediclaimParents(Number(v) || 0)}
                style={styles.input}
              />
            </View>

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchLabel}>Parents are Senior Citizens (60+)</Text>
                <Text style={styles.switchSub}>Increases parents 80D limit to ₹50,000</Text>
              </View>
              <Switch
                value={parentsSenior}
                onValueChange={setParentsSenior}
                trackColor={{ false: '#cbd5e1', true: palette.emeraldLight }}
                thumbColor={parentsSenior ? palette.emerald : '#f1f5f9'}
              />
            </View>
          </View>

          {/* Section 10(13A) HRA Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardHeading}>House Rent Allowance (HRA)</Text>
              <Text style={styles.limitTag}>
                Exemption: {formatINR(comparison.oldRegime.eligibleHraExemption)}
              </Text>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Monthly Rent Paid (₹)</Text>
              <TextInput
                keyboardType="numeric"
                value={String(monthlyRent)}
                onChangeText={(v) => setMonthlyRent(Number(v) || 0)}
                style={styles.input}
              />
            </View>

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchLabel}>Rented in Metro City</Text>
                <Text style={styles.switchSub}>Delhi, Mumbai, Kolkata, Chennai (50% Basic)</Text>
              </View>
              <Switch
                value={isMetro}
                onValueChange={setIsMetro}
                trackColor={{ false: '#cbd5e1', true: palette.emeraldLight }}
                thumbColor={isMetro ? palette.emerald : '#f1f5f9'}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Landlord PAN</Text>
              <TextInput
                autoCapitalize="characters"
                maxLength={10}
                value={landlordPan}
                onChangeText={setLandlordPan}
                placeholder="ABCDE1234F"
                style={styles.input}
              />
              <Text style={styles.inputHint}>
                Required by IT Department if annual rent exceeds ₹1,00,000.
              </Text>
            </View>
          </View>

          {/* Additional Deductions: NPS & Home Loan Interest */}
          <View style={styles.card}>
            <Text style={styles.cardHeading}>Other Exemptions</Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>NPS u/s 80CCD(1B) (Max ₹50,000)</Text>
              <TextInput
                keyboardType="numeric"
                value={String(nps)}
                onChangeText={(v) => setNps(Number(v) || 0)}
                style={styles.input}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Home Loan Interest u/s 24(b) (Max ₹2,00,000)</Text>
              <TextInput
                keyboardType="numeric"
                value={String(homeLoanInterest)}
                onChangeText={(v) => setHomeLoanInterest(Number(v) || 0)}
                style={styles.input}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Education Loan Interest u/s 80E</Text>
              <TextInput
                keyboardType="numeric"
                value={String(educationLoanInterest)}
                onChangeText={(v) => setEducationLoanInterest(Number(v) || 0)}
                style={styles.input}
              />
            </View>
          </View>

          {/* Action Buttons */}
          <View style={styles.actionRow}>
            <Pressable
              accessibilityRole="button"
              onPress={handlePrintForm}
              disabled={exporting}
              style={[styles.exportButton, exporting && { opacity: 0.6 }]}
            >
              {exporting ? (
                <ActivityIndicator size="small" color={palette.primary} />
              ) : (
                <>
                  <Ionicons name="print-outline" size={18} color={palette.primary} />
                  <Text style={styles.exportButtonText}>Export PDF</Text>
                </>
              )}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={handleSave}
              disabled={saving}
              style={[styles.saveButton, saving && { opacity: 0.6 }]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={palette.white} />
              ) : (
                <>
                  <Ionicons name="cloud-upload-outline" size={18} color={palette.white} />
                  <Text style={styles.saveButtonText}>Save Declaration</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.background,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 16,
  },
  header: {
    backgroundColor: palette.white,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
    gap: 12,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: palette.soft,
  },
  backButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.ink,
  },
  fyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  fyText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803D',
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: palette.primary,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13,
    color: palette.muted,
    lineHeight: 18,
  },
  tabs: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
    backgroundColor: palette.soft,
    padding: 4,
    borderRadius: 12,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
  },
  activeTab: {
    backgroundColor: palette.white,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.muted,
  },
  activeTabText: {
    color: palette.primary,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  successNotice: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  errorNotice: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  successNoticeText: {
    color: '#166534',
    fontWeight: '600',
  },
  errorNoticeText: {
    color: palette.error,
  },
  centerBox: {
    padding: 40,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    color: palette.muted,
  },
  card: {
    backgroundColor: palette.white,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
    gap: 14,
  },
  cardHeading: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.primary,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  limitTag: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.emerald,
    backgroundColor: palette.emeraldLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  progressBarBg: {
    height: 8,
    backgroundColor: palette.soft,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: palette.emerald,
    borderRadius: 4,
  },
  progressLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  inputGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  inputHalf: {
    width: '48%',
    gap: 6,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.ink,
  },
  input: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: palette.ink,
    backgroundColor: palette.white,
  },
  inputHint: {
    fontSize: 11,
    color: palette.muted,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.ink,
  },
  switchSub: {
    fontSize: 11,
    color: palette.muted,
  },
  regimeSelectorCard: {
    backgroundColor: palette.white,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
    gap: 12,
  },
  regimeOptions: {
    gap: 10,
  },
  regimeOption: {
    borderWidth: 1.5,
    borderColor: palette.border,
    borderRadius: 12,
    padding: 14,
    gap: 6,
    backgroundColor: palette.white,
  },
  regimeOptionActive: {
    borderColor: palette.emerald,
    backgroundColor: '#F0FDF4',
  },
  regimeOptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  regimeOptionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.ink,
  },
  regimeOptionSub: {
    fontSize: 12,
    color: palette.muted,
    lineHeight: 16,
  },
  computationContainer: {
    gap: 16,
  },
  comparisonCard: {
    backgroundColor: palette.white,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
    gap: 14,
  },
  comparisonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  comparisonTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.primary,
  },
  comparisonColumns: {
    flexDirection: 'row',
    gap: 12,
  },
  columnCard: {
    flex: 1,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    gap: 4,
    backgroundColor: palette.soft,
  },
  recommendedColumn: {
    borderColor: palette.emerald,
    backgroundColor: '#F0FDF4',
  },
  recBadge: {
    backgroundColor: palette.emerald,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 4,
  },
  recBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: palette.white,
    letterSpacing: 0.5,
  },
  columnName: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.ink,
    textAlign: 'center',
  },
  columnTax: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.primary,
  },
  columnMuted: {
    fontSize: 11,
    color: palette.muted,
  },
  columnStd: {
    fontSize: 10,
    color: '#15803D',
    fontWeight: '600',
    marginTop: 2,
  },
  savingsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#DCFCE7',
    padding: 12,
    borderRadius: 10,
  },
  savingsText: {
    flex: 1,
    fontSize: 12,
    color: '#166534',
    lineHeight: 16,
  },
  slabRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: palette.soft,
  },
  slabRange: {
    fontSize: 13,
    color: palette.ink,
    fontWeight: '500',
  },
  slabRate: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.primary,
  },
  slabNote: {
    fontSize: 11,
    color: palette.muted,
    fontStyle: 'italic',
    marginTop: 4,
  },
  formContainer: {
    gap: 16,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 4,
  },
  exportButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  exportButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.primary,
  },
  saveButton: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: palette.primary,
  },
  saveButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.white,
  },
  teamContainer: {
    gap: 12,
  },
  teamCard: {
    backgroundColor: palette.white,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: palette.border,
    gap: 8,
  },
  teamCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  employeeName: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.primary,
  },
  regimePill: {
    backgroundColor: palette.soft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  regimePillText: {
    fontSize: 11,
    fontWeight: '600',
    color: palette.ink,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  detailLabel: {
    fontSize: 12,
    color: palette.muted,
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.ink,
  },
  emptyText: {
    fontSize: 13,
    color: palette.muted,
    textAlign: 'center',
    padding: 24,
  },
});
