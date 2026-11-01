import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { PayrollPeriod, Payslip, Session } from '@upasthiq/contracts';
import { api, getCached } from '../api';
import { payslipHtml } from '../payslip';
import { palette } from '../ui';

interface PayrollScreenProps {
  session: Session;
  onError: (e: unknown) => Promise<void>;
  onBack?: () => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function PayrollScreen({ session, onError, onBack }: PayrollScreenProps) {
  const currentRole = session.user.role;
  const isAdmin = ['owner', 'hr'].includes(currentRole);
  const isEmployee = Boolean(session.user.employeeId);

  // Tabs: 'my_payslips' | 'payroll_runs'
  const [tab, setTab] = useState<'my_payslips' | 'payroll_runs'>(
    isEmployee ? 'my_payslips' : 'payroll_runs'
  );

  const cachedPayslips = getCached<{ items: Payslip[] }>('/payroll/payslips')?.items;
  const cachedPeriods = getCached<{ items: PayrollPeriod[] }>('/payroll/periods')?.items;
  const hasCachedPayroll = Boolean(cachedPayslips || cachedPeriods);

  // Data state
  const [payslips, setPayslips] = useState<Payslip[]>(() => cachedPayslips ?? []);
  const [periods, setPeriods] = useState<PayrollPeriod[]>(() => cachedPeriods ?? []);
  const [loading, setLoading] = useState(!hasCachedPayroll);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  // Payslip detail modal
  const [selectedPayslip, setSelectedPayslip] = useState<Payslip | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);

  // Run payroll modal (Admin only)
  const [runModalOpen, setRunModalOpen] = useState(false);
  const [runMonth, setRunMonth] = useState(new Date().getMonth() === 0 ? 12 : new Date().getMonth());
  const [runYear, setRunYear] = useState(new Date().getFullYear());
  const [runCalculating, setRunCalculating] = useState(false);
  const [runError, setRunError] = useState('');

  // Finalize action state
  const [finalizingId, setFinalizingId] = useState<string | null>(null);

  async function loadData(isRefresh = false) {
    if (isRefresh) setRefreshing(true);
    else if (!hasCachedPayroll && payslips.length === 0 && periods.length === 0) setLoading(true);
    setError('');

    try {
      const promises: Promise<unknown>[] = [];

      // Fetch personal payslips if employee
      if (isEmployee) {
        promises.push(
          api<{ items: Payslip[] }>('/payroll/payslips')
            .then(res => setPayslips(res.items || []))
            .catch(() => setPayslips([]))
        );
      }

      // Fetch payroll periods if admin
      if (isAdmin) {
        promises.push(
          api<{ items: PayrollPeriod[] }>('/payroll/periods')
            .then(res => setPeriods(res.items || []))
            .catch(() => setPeriods([]))
        );
      }

      await Promise.all(promises);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load payroll records';
      setError(msg);
      await onError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, [session.user.employeeId, session.user.role]);

  // PDF Export / Share Handler
  async function handleExportPdf(ps: Payslip) {
    setExportingId(ps.id);
    setError('');
    try {
      if (!(await Sharing.isAvailableAsync())) {
        throw new Error('File sharing is not available on this device preview.');
      }
      const html = payslipHtml(
        ps as unknown as Record<string, unknown>,
        session.company.name,
        session.company.currency
      );
      const file = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(file.uri, {
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf',
        dialogTitle: `${session.company.name} Payslip ${MONTH_NAMES[ps.month - 1]} ${ps.year}`,
      });
      setSuccessNotice(`Payslip for ${MONTH_NAMES[ps.month - 1]} ${ps.year} shared successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate payslip PDF');
    } finally {
      setExportingId(null);
    }
  }

  // Handle Calculate Payroll Submit
  async function handleCalculateSubmit() {
    setRunCalculating(true);
    setRunError('');
    try {
      await api('/payroll/calculate', {
        method: 'POST',
        body: { month: Number(runMonth), year: Number(runYear) },
      });
      setRunModalOpen(false);
      setSuccessNotice(`Payroll calculation completed for ${MONTH_NAMES[runMonth - 1]} ${runYear}.`);
      await loadData(true);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Failed to calculate payroll');
    } finally {
      setRunCalculating(false);
    }
  }

  // Handle Finalize & Publish Payroll
  const [approvingId, setApprovingId] = useState<string | null>(null);

  async function handleApprovePeriod(period: PayrollPeriod) {
    setApprovingId(period.id);
    setRunError('');
    try {
      await api('/payroll/approve', {
        method: 'POST',
        body: { periodId: period.id, comments: 'Approved via Mobile HR Operations' },
      });
      setSuccessNotice('Payroll approved! Ready to finalize and publish.');
      await loadData(true);
    } catch (caught) {
      await onError(caught);
    } finally {
      setApprovingId(null);
    }
  }

  async function handleFinalizePeriod(period: PayrollPeriod) {
    Alert.alert(
      'Finalize & Publish Payroll',
      `Are you sure you want to finalize payroll for ${MONTH_NAMES[period.month - 1]} ${period.year}? This will freeze attendance and publish payslips to employees.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Finalize & Publish',
          style: 'default',
          onPress: async () => {
            setFinalizingId(period.id);
            setError('');
            try {
              await api('/payroll/finalize', {
                method: 'POST',
                body: { periodId: period.id },
              });
              setSuccessNotice(`Payroll finalized and payslips published for ${MONTH_NAMES[period.month - 1]} ${period.year}!`);
              await loadData(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Failed to finalize payroll');
            } finally {
              setFinalizingId(null);
            }
          },
        },
      ]
    );
  }

  const latestPayslip = payslips.length > 0 ? payslips[0] : null;

  return (
    <ScrollView contentContainerStyle={localStyles.container}>
      {/* Header Bar */}
      <View style={localStyles.header}>
        {onBack && (
          <Pressable accessibilityRole="button" onPress={onBack} style={localStyles.backButton}>
            <Ionicons name="arrow-back" size={20} color={palette.primary} />
            <Text style={localStyles.backText}>Back</Text>
          </Pressable>
        )}
        <View style={{ flex: 1 }}>
          <Text style={localStyles.title}>Payroll & Payslips</Text>
          <Text style={localStyles.subtitle}>
            {isAdmin
              ? 'View salary disbursements, run monthly cycles, and download payslips.'
              : 'View your monthly payslips, earnings, and tax deductions.'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => void loadData(true)}
          disabled={loading || refreshing}
          style={localStyles.refreshButton}
        >
          <Ionicons
            name="refresh-outline"
            size={20}
            color={refreshing ? palette.muted : palette.primary}
          />
        </Pressable>
      </View>

      {/* Notices */}
      {error ? (
        <View style={localStyles.errorCard}>
          <Ionicons name="alert-circle" size={18} color="#DC2626" />
          <Text style={localStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      {successNotice ? (
        <View style={localStyles.successCard}>
          <Ionicons name="checkmark-circle" size={18} color="#16A34A" />
          <Text style={localStyles.successText}>{successNotice}</Text>
          <Pressable onPress={() => setSuccessNotice('')} style={{ marginLeft: 'auto' }}>
            <Ionicons name="close" size={16} color="#16A34A" />
          </Pressable>
        </View>
      ) : null}

      {/* Tabs (If Admin) */}
      {isAdmin && (
        <View style={localStyles.tabBar}>
          {isEmployee && (
            <Pressable
              accessibilityRole="tab"
              onPress={() => setTab('my_payslips')}
              style={[localStyles.tabItem, tab === 'my_payslips' && localStyles.activeTabItem]}
            >
              <Ionicons
                name={tab === 'my_payslips' ? 'wallet' : 'wallet-outline'}
                size={18}
                color={tab === 'my_payslips' ? palette.primary : palette.muted}
              />
              <Text style={[localStyles.tabItemText, tab === 'my_payslips' && localStyles.activeTabItemText]}>
                My Payslips
              </Text>
            </Pressable>
          )}

          <Pressable
            accessibilityRole="tab"
            onPress={() => setTab('payroll_runs')}
            style={[localStyles.tabItem, tab === 'payroll_runs' && localStyles.activeTabItem]}
          >
            <Ionicons
              name={tab === 'payroll_runs' ? 'calculator' : 'calculator-outline'}
              size={18}
              color={tab === 'payroll_runs' ? palette.primary : palette.muted}
            />
            <Text style={[localStyles.tabItemText, tab === 'payroll_runs' && localStyles.activeTabItemText]}>
              Payroll Cycles
            </Text>
          </Pressable>
        </View>
      )}

      {/* Loading Indicator */}
      {loading && !refreshing && payslips.length === 0 && periods.length === 0 ? (
        <View style={localStyles.loadingContainer}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={localStyles.loadingText}>Loading payroll records…</Text>
        </View>
      ) : null}

      {/* Tab 1: My Payslips */}
      {tab === 'my_payslips' && (
        <View style={{ gap: 16 }}>
          {/* Latest Payslip Hero Card */}
          {latestPayslip ? (
            <View style={localStyles.heroCard}>
              <View style={localStyles.heroHeader}>
                <View>
                  <Text style={localStyles.heroEyebrow}>LATEST SALARY STATEMENT</Text>
                  <Text style={localStyles.heroPeriod}>
                    {MONTH_NAMES[latestPayslip.month - 1]} {latestPayslip.year}
                  </Text>
                </View>
                <View style={localStyles.publishedPill}>
                  <Text style={localStyles.publishedPillText}>PUBLISHED</Text>
                </View>
              </View>

              <View style={localStyles.heroAmountBox}>
                <Text style={localStyles.heroCurrency}>{session.company.currency}</Text>
                <Text style={localStyles.heroAmount}>
                  {latestPayslip.netPayable.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </Text>
                <Text style={localStyles.heroAmountLabel}>Net Take-Home Pay</Text>
              </View>

              {/* Stats Bar */}
              <View style={localStyles.heroStatsRow}>
                <View style={localStyles.heroStat}>
                  <Text style={localStyles.heroStatLabel}>Gross</Text>
                  <Text style={localStyles.heroStatValue}>
                    {session.company.currency} {latestPayslip.grossSalary.toLocaleString('en-IN')}
                  </Text>
                </View>
                <View style={localStyles.heroStat}>
                  <Text style={localStyles.heroStatLabel}>Deductions</Text>
                  <Text style={[localStyles.heroStatValue, { color: '#DC2626' }]}>
                    - {session.company.currency} {latestPayslip.totalDeductions.toLocaleString('en-IN')}
                  </Text>
                </View>
                <View style={localStyles.heroStat}>
                  <Text style={localStyles.heroStatLabel}>Payable Days</Text>
                  <Text style={localStyles.heroStatValue}>
                    {latestPayslip.payableDays} / {latestPayslip.calendarDays}
                  </Text>
                </View>
              </View>

              {/* Action Buttons */}
              <View style={localStyles.heroActionRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setSelectedPayslip(latestPayslip)}
                  style={localStyles.heroSecondaryBtn}
                >
                  <Ionicons name="eye-outline" size={16} color={palette.primary} />
                  <Text style={localStyles.heroSecondaryBtnText}>View Breakdown</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleExportPdf(latestPayslip)}
                  disabled={exportingId === latestPayslip.id}
                  style={localStyles.heroPrimaryBtn}
                >
                  {exportingId === latestPayslip.id ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="download-outline" size={16} color="#FFFFFF" />
                      <Text style={localStyles.heroPrimaryBtnText}>Download PDF</Text>
                    </>
                  )}
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* Past Payslips History */}
          <View style={{ gap: 10 }}>
            <Text style={localStyles.sectionHeading}>Payslip History</Text>
            {payslips.length === 0 ? (
              <View style={localStyles.emptyCard}>
                <Ionicons name="document-text-outline" size={32} color={palette.muted} />
                <Text style={localStyles.emptyText}>
                  No published payslips are available for your account yet.
                </Text>
              </View>
            ) : (
              payslips.map(ps => (
                <View key={ps.id} style={localStyles.historyCard}>
                  <View style={localStyles.historyHeader}>
                    <View style={localStyles.historyIconBox}>
                      <Ionicons name="receipt-outline" size={22} color={palette.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={localStyles.historyTitle}>
                        {MONTH_NAMES[ps.month - 1]} {ps.year}
                      </Text>
                      <Text style={localStyles.historySub}>
                        Payable days: {ps.payableDays}/{ps.calendarDays}
                        {ps.lopDays > 0 ? ` · ${ps.lopDays} LOP` : ''}
                      </Text>
                    </View>
                    <View style={localStyles.historyAmountBox}>
                      <Text style={localStyles.historyAmount}>
                        {session.company.currency} {ps.netPayable.toLocaleString('en-IN')}
                      </Text>
                      <Text style={localStyles.historyAmountSub}>Net Pay</Text>
                    </View>
                  </View>

                  <View style={localStyles.historyActionRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setSelectedPayslip(ps)}
                      style={localStyles.historyDetailBtn}
                    >
                      <Text style={localStyles.historyDetailBtnText}>Breakdown</Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void handleExportPdf(ps)}
                      disabled={exportingId === ps.id}
                      style={localStyles.historyPdfBtn}
                    >
                      {exportingId === ps.id ? (
                        <ActivityIndicator size="small" color={palette.primary} />
                      ) : (
                        <>
                          <Ionicons name="share-outline" size={14} color={palette.primary} />
                          <Text style={localStyles.historyPdfBtnText}>Save PDF</Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                </View>
              ))
            )}
          </View>
        </View>
      )}

      {/* Tab 2: Payroll Cycles (Admin only) */}
      {tab === 'payroll_runs' && isAdmin && (
        <View style={{ gap: 14 }}>
          {/* Action to Run Payroll */}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setRunError('');
              setRunModalOpen(true);
            }}
            style={localStyles.runPayrollBtn}
          >
            <Ionicons name="calculator" size={20} color="#FFFFFF" />
            <Text style={localStyles.runPayrollBtnText}>Run / Calculate Payroll</Text>
          </Pressable>

          {/* Periods List */}
          <View style={{ gap: 10 }}>
            <Text style={localStyles.sectionHeading}>Company Payroll Cycles</Text>
            {periods.length === 0 ? (
              <View style={localStyles.emptyCard}>
                <Ionicons name="calendar-outline" size={32} color={palette.muted} />
                <Text style={localStyles.emptyText}>
                  No payroll cycles processed yet. Click 'Run / Calculate Payroll' to start.
                </Text>
              </View>
            ) : (
              periods.map(period => {
                const isFinalized = period.status === 'finalized' || period.status === 'published';
                let statusBg = '#FEF3C7';
                let statusColor = '#92400E';
                if (isFinalized) {
                  statusBg = '#DCFCE7';
                  statusColor = '#166534';
                }

                return (
                  <View key={period.id} style={localStyles.periodCard}>
                    <View style={localStyles.periodHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={localStyles.periodTitle}>
                          {MONTH_NAMES[period.month - 1]} {period.year}
                        </Text>
                        <Text style={localStyles.periodDates}>
                          {period.startDate} to {period.endDate}
                        </Text>
                      </View>
                      <View style={[localStyles.statusBadge, { backgroundColor: statusBg }]}>
                        <Text style={[localStyles.statusBadgeText, { color: statusColor }]}>
                          {period.status.toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <View style={localStyles.periodStatsGrid}>
                      <View style={localStyles.periodStatBox}>
                        <Text style={localStyles.periodStatLabel}>Total Gross</Text>
                        <Text style={localStyles.periodStatVal}>
                          {session.company.currency} {period.totalGross.toLocaleString('en-IN')}
                        </Text>
                      </View>
                      <View style={localStyles.periodStatBox}>
                        <Text style={localStyles.periodStatLabel}>Total Net</Text>
                        <Text style={[localStyles.periodStatVal, { color: '#16A34A' }]}>
                          {session.company.currency} {period.totalNet.toLocaleString('en-IN')}
                        </Text>
                      </View>
                      <View style={localStyles.periodStatBox}>
                        <Text style={localStyles.periodStatLabel}>Payable Days</Text>
                        <Text style={localStyles.periodStatVal}>{period.totalPayableDays}</Text>
                      </View>
                    </View>

                    {!isFinalized && (
                      <View style={localStyles.periodActionRow}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void handleFinalizePeriod(period)}
                          disabled={finalizingId === period.id}
                          style={localStyles.finalizeBtn}
                        >
                          {finalizingId === period.id ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <>
                              <Ionicons name="checkmark-done" size={16} color="#FFFFFF" />
                              <Text style={localStyles.finalizeBtnText}>Finalize & Publish</Text>
                            </>
                          )}
                        </Pressable>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </View>
        </View>
      )}

      {/* Payslip Breakdown Modal */}
      <Modal
        visible={Boolean(selectedPayslip)}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedPayslip(null)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            {selectedPayslip && (
              <>
                <View style={localStyles.modalHeader}>
                  <View>
                    <Text style={localStyles.modalTitle}>Salary Breakdown</Text>
                    <Text style={localStyles.modalSubtitle}>
                      {MONTH_NAMES[selectedPayslip.month - 1]} {selectedPayslip.year} ·{' '}
                      {session.company.name}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setSelectedPayslip(null)}
                    style={localStyles.closeModalBtn}
                  >
                    <Ionicons name="close" size={20} color={palette.muted} />
                  </Pressable>
                </View>

                <ScrollView contentContainerStyle={{ gap: 14 }}>
                  {/* Summary Box */}
                  <View style={localStyles.modalSummaryBox}>
                    <Text style={localStyles.modalSummaryLabel}>Net Take-Home</Text>
                    <Text style={localStyles.modalSummaryAmount}>
                      {session.company.currency}{' '}
                      {selectedPayslip.netPayable.toLocaleString('en-IN', {
                        maximumFractionDigits: 2,
                      })}
                    </Text>
                    <Text style={localStyles.modalSummaryDays}>
                      Payable days: {selectedPayslip.payableDays} of {selectedPayslip.calendarDays}
                      {selectedPayslip.lopDays > 0 ? ` (${selectedPayslip.lopDays} LOP)` : ''}
                    </Text>
                  </View>

                  {/* Earnings Group */}
                  <View style={localStyles.breakdownGroup}>
                    <Text style={localStyles.breakdownGroupTitle}>Earnings</Text>
                    <View style={localStyles.breakdownItem}>
                      <Text style={localStyles.breakdownItemLabel}>Basic Salary</Text>
                      <Text style={localStyles.breakdownItemValue}>
                        {session.company.currency}{' '}
                        {selectedPayslip.basicSalary.toLocaleString('en-IN')}
                      </Text>
                    </View>
                    <View style={localStyles.breakdownItem}>
                      <Text style={localStyles.breakdownItemLabel}>House Rent Allowance (HRA)</Text>
                      <Text style={localStyles.breakdownItemValue}>
                        {session.company.currency} {selectedPayslip.hra.toLocaleString('en-IN')}
                      </Text>
                    </View>
                    <View style={localStyles.breakdownItem}>
                      <Text style={localStyles.breakdownItemLabel}>Special Allowance</Text>
                      <Text style={localStyles.breakdownItemValue}>
                        {session.company.currency}{' '}
                        {selectedPayslip.specialAllowance.toLocaleString('en-IN')}
                      </Text>
                    </View>
                    <View style={[localStyles.breakdownItem, localStyles.breakdownTotalItem]}>
                      <Text style={localStyles.breakdownTotalLabel}>Gross Earnings</Text>
                      <Text style={localStyles.breakdownTotalValue}>
                        {session.company.currency}{' '}
                        {selectedPayslip.grossSalary.toLocaleString('en-IN')}
                      </Text>
                    </View>
                  </View>

                  {/* Deductions Group */}
                  <View style={localStyles.breakdownGroup}>
                    <Text style={localStyles.breakdownGroupTitle}>Deductions & Adjustments</Text>
                    <View style={localStyles.breakdownItem}>
                      <Text style={localStyles.breakdownItemLabel}>Provident Fund (PF)</Text>
                      <Text style={[localStyles.breakdownItemValue, { color: '#DC2626' }]}>
                        - {session.company.currency}{' '}
                        {selectedPayslip.pfDeduction.toLocaleString('en-IN')}
                      </Text>
                    </View>
                    <View style={localStyles.breakdownItem}>
                      <Text style={localStyles.breakdownItemLabel}>Income Tax (TDS)</Text>
                      <Text style={[localStyles.breakdownItemValue, { color: '#DC2626' }]}>
                        - {session.company.currency}{' '}
                        {selectedPayslip.taxDeduction.toLocaleString('en-IN')}
                      </Text>
                    </View>
                    {selectedPayslip.lopDays > 0 ? (
                      <View style={localStyles.breakdownItem}>
                        <Text style={localStyles.breakdownItemLabel}>
                          Loss of Pay (LOP {selectedPayslip.lopDays}d)
                        </Text>
                        <Text style={[localStyles.breakdownItemValue, { color: '#DC2626' }]}>
                          Included in deductions
                        </Text>
                      </View>
                    ) : null}
                    <View style={[localStyles.breakdownItem, localStyles.breakdownTotalItem]}>
                      <Text style={localStyles.breakdownTotalLabel}>Total Deductions</Text>
                      <Text style={[localStyles.breakdownTotalValue, { color: '#DC2626' }]}>
                        - {session.company.currency}{' '}
                        {selectedPayslip.totalDeductions.toLocaleString('en-IN')}
                      </Text>
                    </View>
                  </View>

                  {/* Share Action */}
                  <View style={localStyles.modalActionsRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setSelectedPayslip(null)}
                      style={localStyles.secondaryModalBtn}
                    >
                      <Text style={localStyles.secondaryModalBtnText}>Close</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void handleExportPdf(selectedPayslip)}
                      disabled={exportingId === selectedPayslip.id}
                      style={localStyles.primaryModalBtn}
                    >
                      {exportingId === selectedPayslip.id ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <Ionicons name="share-outline" size={16} color="#FFFFFF" />
                          <Text style={localStyles.primaryModalBtnText}>Share PDF</Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Calculate Payroll Modal (Admin) */}
      <Modal
        visible={runModalOpen}
        animationType="fade"
        transparent
        onRequestClose={() => setRunModalOpen(false)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            <View style={localStyles.modalHeader}>
              <Text style={localStyles.modalTitle}>Run Payroll Calculation</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setRunModalOpen(false)}
                style={localStyles.closeModalBtn}
              >
                <Ionicons name="close" size={20} color={palette.muted} />
              </Pressable>
            </View>

            {runError ? (
              <View style={localStyles.errorCard}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={localStyles.errorText}>{runError}</Text>
              </View>
            ) : null}

            <Text style={localStyles.modalInstruction}>
              Select the cycle month and year. The system will calculate payable days and loss of pay
              based on approved attendance and leave records.
            </Text>

            {/* Month Picker Pills */}
            <View style={localStyles.formGroup}>
              <Text style={localStyles.formLabel}>Select Month *</Text>
              <View style={localStyles.monthGrid}>
                {MONTH_NAMES.map((name, idx) => {
                  const mNum = idx + 1;
                  const isSelected = runMonth === mNum;
                  return (
                    <Pressable
                      key={name}
                      accessibilityRole="button"
                      onPress={() => setRunMonth(mNum)}
                      style={[localStyles.monthPill, isSelected && localStyles.activeMonthPill]}
                    >
                      <Text
                        style={[
                          localStyles.monthPillText,
                          isSelected && localStyles.activeMonthPillText,
                        ]}
                      >
                        {name.slice(0, 3)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Year Input */}
            <View style={localStyles.formGroup}>
              <Text style={localStyles.formLabel}>Year *</Text>
              <TextInput
                value={String(runYear)}
                onChangeText={txt => setRunYear(Number(txt) || 2026)}
                keyboardType="numeric"
                style={localStyles.textInput}
              />
            </View>

            <View style={localStyles.modalActionsRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setRunModalOpen(false)}
                style={localStyles.secondaryModalBtn}
              >
                <Text style={localStyles.secondaryModalBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleCalculateSubmit()}
                disabled={runCalculating}
                style={localStyles.primaryModalBtn}
              >
                {runCalculating ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={localStyles.primaryModalBtnText}>Calculate</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: '#EEF2F6',
  },
  backText: {
    color: palette.primary,
    fontWeight: '600',
    fontSize: 13,
    marginLeft: 4,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: palette.primary,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 2,
    lineHeight: 16,
  },
  refreshButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#EEF2F6',
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 12,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    flex: 1,
  },
  successCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 10,
    padding: 12,
  },
  successText: {
    color: '#166534',
    fontSize: 13,
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#EEF2F6',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tabItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 9,
    gap: 6,
  },
  activeTabItem: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  tabItemText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  activeTabItemText: {
    color: palette.primary,
    fontWeight: '700',
  },
  loadingContainer: {
    padding: 40,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 13,
    color: palette.muted,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.ink,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    color: palette.muted,
    textAlign: 'center',
  },
  heroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 18,
    gap: 16,
    shadowColor: '#102B55',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  heroEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: palette.muted,
    letterSpacing: 1,
  },
  heroPeriod: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.primary,
    marginTop: 2,
  },
  publishedPill: {
    backgroundColor: '#DCFCE7',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  publishedPillText: {
    color: '#166534',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  heroAmountBox: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  heroCurrency: {
    fontSize: 14,
    fontWeight: '700',
    color: '#16A34A',
  },
  heroAmount: {
    fontSize: 36,
    fontWeight: '900',
    color: '#16A34A',
    lineHeight: 42,
  },
  heroAmountLabel: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 2,
  },
  heroStatsRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#F1F5F9',
    paddingVertical: 12,
    justifyContent: 'space-around',
  },
  heroStat: {
    alignItems: 'center',
  },
  heroStatLabel: {
    fontSize: 11,
    color: palette.muted,
    fontWeight: '600',
  },
  heroStatValue: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.ink,
    marginTop: 2,
  },
  heroActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  heroSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#EEF2F6',
  },
  heroSecondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.primary,
  },
  heroPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: palette.primary,
  },
  heroPrimaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  historyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  historyIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#EEF2F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.ink,
  },
  historySub: {
    fontSize: 11,
    color: palette.muted,
    marginTop: 1,
  },
  historyAmountBox: {
    alignItems: 'flex-end',
  },
  historyAmount: {
    fontSize: 14,
    fontWeight: '800',
    color: palette.ink,
  },
  historyAmountSub: {
    fontSize: 10,
    color: palette.muted,
  },
  historyActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
    paddingTop: 8,
    gap: 12,
  },
  historyDetailBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  historyDetailBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  historyPdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  historyPdfBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.primary,
  },
  runPayrollBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: palette.primary,
    borderRadius: 12,
    paddingVertical: 14,
    shadowColor: palette.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  runPayrollBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  periodCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 12,
  },
  periodHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  periodTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.ink,
  },
  periodDates: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 2,
  },
  statusBadge: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  periodStatsGrid: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 10,
    justifyContent: 'space-between',
  },
  periodStatBox: {
    alignItems: 'center',
  },
  periodStatLabel: {
    fontSize: 10,
    color: palette.muted,
    fontWeight: '600',
  },
  periodStatVal: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.ink,
    marginTop: 2,
  },
  periodActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
    paddingTop: 8,
  },
  finalizeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#16A34A',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  finalizeBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 12,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '90%',
    gap: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.primary,
  },
  modalSubtitle: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 2,
  },
  closeModalBtn: {
    padding: 4,
  },
  modalInstruction: {
    fontSize: 13,
    color: palette.muted,
    lineHeight: 18,
  },
  modalSummaryBox: {
    backgroundColor: '#F0FDF4',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    padding: 14,
    alignItems: 'center',
  },
  modalSummaryLabel: {
    fontSize: 11,
    color: '#166534',
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  modalSummaryAmount: {
    fontSize: 28,
    fontWeight: '900',
    color: '#16A34A',
    marginVertical: 4,
  },
  modalSummaryDays: {
    fontSize: 12,
    color: '#15803D',
  },
  breakdownGroup: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  breakdownGroupTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.ink,
    borderBottomWidth: 1,
    borderColor: '#E2E8F0',
    paddingBottom: 6,
  },
  breakdownItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  breakdownItemLabel: {
    fontSize: 12,
    color: palette.muted,
  },
  breakdownItemValue: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.ink,
  },
  breakdownTotalItem: {
    borderTopWidth: 1,
    borderColor: '#E2E8F0',
    paddingTop: 6,
    marginTop: 2,
  },
  breakdownTotalLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.ink,
  },
  breakdownTotalValue: {
    fontSize: 13,
    fontWeight: '800',
    color: palette.ink,
  },
  formGroup: {
    gap: 6,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.ink,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  monthPill: {
    width: '23%',
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
  },
  activeMonthPill: {
    backgroundColor: palette.primary,
  },
  monthPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  activeMonthPillText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: palette.ink,
    backgroundColor: '#FFFFFF',
  },
  modalActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 6,
    paddingBottom: 16,
  },
  secondaryModalBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#EEF2F6',
    alignItems: 'center',
  },
  secondaryModalBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: palette.primary,
  },
  primaryModalBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: palette.primary,
  },
  primaryModalBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
