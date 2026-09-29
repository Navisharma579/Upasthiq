import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, AppState, Image, KeyboardAvoidingView, Modal, Platform, Pressable,
  RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, Linking,
} from 'react-native';
import type { TextInputProps } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AttendanceLiveState, AttendancePolicy, AuditEvent, DailyAttendance, Employee, PunchEvent, PunchLocation, Session, WorkMode } from '@upasthiq/contracts';
import { api, ApiError, clearToken, persistSession, restoreToken } from './src/api';
import { initials, invitationToken, readableStatus, validateEmail, validateMfa, validatePassword, validatePhone } from './src/validation';
import { availableWorkModes, durationLabel, locationInput, nextPunch, timeLabel } from './src/attendance';
import { WorkspaceTools } from './src/WorkspaceTools';
// Metro resolves bundled image assets through require.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const logo = require('./assets/logo.png');

type Tab = 'home' | 'attendance' | 'activity' | 'profile' | 'security' | 'workspace';
type AuthMode = 'login' | 'invite' | 'forgot' | 'reset';
const palette = {
  background: '#F5F7FB', ink: '#1E293B', muted: '#64748B', primary: '#102B55',
  emerald: '#16A34A', emeraldHover: '#15803D', emeraldLight: '#DCFCE7', lime: '#DCFCE7',
  white: '#FFFFFF', border: '#E2E8F0', soft: '#EEF2F6', error: '#DC2626',
  errorBg: '#FEF2F2', errorBorder: '#FECACA',
};

function Button({ children, onPress, busy = false, variant = 'primary', disabled = false }: {
  children: ReactNode; onPress: () => void; busy?: boolean; variant?: 'primary' | 'secondary' | 'danger'; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || busy, busy }}
    disabled={disabled || busy} onPress={onPress}
    style={({ pressed }) => [styles.button, variant === 'secondary' && styles.secondaryButton,
      variant === 'danger' && styles.dangerButton, (disabled || busy) && styles.disabled, pressed && styles.pressed]}>
    {busy ? <ActivityIndicator color={variant === 'secondary' ? palette.primary : palette.white} />
      : <Text style={[styles.buttonText, variant === 'secondary' && styles.secondaryButtonText]}>{children}</Text>}
  </Pressable>;
}

function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput {...props} accessibilityLabel={label} placeholderTextColor="#839187" style={[styles.input, props.style]} />
    {hint && <Text style={styles.hint}>{hint}</Text>}
  </View>;
}

function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <View accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite"
    style={[styles.notice, error && styles.errorNotice]}>
    <Text style={[styles.noticeText, error && styles.errorText]}>{children}</Text>
  </View>;
}

function Detail({ label, value }: { label: string; value?: string }) {
  return <View style={styles.detail}><Text style={styles.detailLabel}>{label}</Text>
    <Text selectable style={styles.detailValue}>{value || 'Not provided'}</Text></View>;
}

function LocationDetail({ label, location }: { label: string; location?: PunchLocation }) {
  if (!location) return null;
  const address = location.address || `${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}`;
  const url = `https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`;
  return (
    <View style={styles.detail}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Pressable onPress={() => Linking.openURL(url)}>
        <Text style={[styles.detailValue, { color: palette.primary, textDecorationLine: 'underline' }]}>📍 {address}</Text>
      </Pressable>
    </View>
  );
}

export default function App() {
  return <SafeAreaProvider><WorkspaceApp /></SafeAreaProvider>;
}

function WorkspaceApp() {
  const insets = useSafeAreaInsets();
  const [session, setSession] = useState<Session | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [startupError, setStartupError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('home');
  const [profile, setProfile] = useState<Employee | null>(null);
  const [live, setLive] = useState<AttendanceLiveState | null>(null);
  const [policy, setPolicy] = useState<AttendancePolicy | null>(null);
  const [history, setHistory] = useState<DailyAttendance[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [activity, setActivity] = useState<AuditEvent[]>([]);
  const [workMode, setWorkMode] = useState<WorkMode>('office');
  const [pendingPunch, setPendingPunch] = useState<{ path: string; body: { workMode: WorkMode; client: 'mobile'; idempotencyKey: string; location?: PunchLocation } } | null>(null);
  const [confirmPunch, setConfirmPunch] = useState(false);
  const generation = useRef(0);
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [pendingBreak, setPendingBreak] = useState<{ path: string; key: string } | null>(null);
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaOpen, setMfaOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState<'current' | 'all' | 'local' | null>(null);

  const forgetSession = useCallback(async () => {
    generation.current += 1;
    setSession(null);
    setProfile(null);
    setLive(null);
    setPolicy(null);
    setHistory([]);
    setActivity([]);
    setPendingPunch(null);
    setPendingBreak(null);
    setMfaSecret('');
    setMfaCode('');
    setMfaOpen(false);
    setWorkspaceLoaded(false);
    setPhone('');
    setTab('home');
    await clearToken();
  }, []);

  const handleError = useCallback(async (caught: unknown) => {
    if (caught instanceof ApiError && caught.status === 401 && session) {
      try { await forgetSession(); }
      catch { setStartupError('Your secure session could not be cleared. Close the app and try again.'); }
      setError('Your session has expired. Please sign in again.');
      return;
    }
    setError(caught instanceof Error ? caught.message : 'Something went wrong. Please try again.');
  }, [forgetSession, session]);

  const restoreSession = useCallback(async () => {
    setRestoring(true);
    setStartupError('');
    try {
      if (await restoreToken()) setSession(await api<Session>('/auth/me'));
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        try { await forgetSession(); } catch { setStartupError('Unable to remove the expired secure session. Please try again.'); }
      }
      else setStartupError(caught instanceof Error ? caught.message : 'Unable to restore your secure session.');
    } finally { setRestoring(false); }
  }, [forgetSession]);

  useEffect(() => { void restoreSession(); }, [restoreSession]);

  const acceptSession = useCallback(async (next: Session) => {
    await persistSession(next);
    generation.current += 1;
    setProfile(null);
    setLive(null);
    setHistory([]);
    setActivity([]);
    setWorkspaceLoaded(false);
    setPendingPunch(null);
    setSession(next);
    setError('');
    setMessage('');
    setMfaSecret('');
    setMfaCode('');
    setMfaOpen(false);
  }, []);

  const loadWorkspace = useCallback(async () => {
    const currentGeneration = generation.current;
    setRefreshing(true);
    setError('');
    try {
      const self = await api<{ employee: Employee | null }>('/me/profile');
      if (generation.current !== currentGeneration) return;
      setProfile(self.employee);
      setPhone(self.employee?.phone ?? '');
      setAddress(self.employee?.address ?? '');
      setEmergencyName(self.employee?.emergencyContactName ?? '');
      setEmergencyPhone(self.employee?.emergencyContactPhone ?? '');
      if (self.employee) {
        const [attendance, configuration, records, events] = await Promise.all([
          api<AttendanceLiveState>('/attendance/live'),
          api<{ policy: AttendancePolicy }>('/attendance/policy'),
          api<{ items: DailyAttendance[]; total: number }>(`/attendance/history?employeeId=${encodeURIComponent(self.employee.id)}&page=1&limit=20`),
          api<{ items: AuditEvent[]; total: number }>('/me/activity'),
        ]);
        if (generation.current !== currentGeneration) return;
        setLive(attendance);
        setPolicy(configuration.policy);
        setWorkMode(attendance.activeWorkSession?.workMode ?? configuration.policy.allowedModes[0] ?? 'office');
        setHistory(records.items);
        setHistoryTotal(records.total);
        setHistoryPage(1);
        setActivity(events.items);
      }
      setWorkspaceLoaded(true);
    } catch (caught) { if (generation.current === currentGeneration) await handleError(caught); }
    finally { if (generation.current === currentGeneration) setRefreshing(false); }
  }, [handleError]);

  useEffect(() => {
    if (session && !session.mfaRequired) void loadWorkspace();
  }, [session?.user.id, session?.company.id, session?.mfaRequired, loadWorkspace]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active' && session && !session.mfaRequired) void loadWorkspace();
    });
    return () => listener.remove();
  }, [session, loadWorkspace]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try { await action(); }
    catch (caught) { await handleError(caught); }
    finally { setBusy(false); }
  }

  function enrollMfa() {
    void run(async () => {
      const enrollment = await api<{ secret: string; uri: string }>('/auth/mfa/enroll', { method: 'POST' });
      setMfaSecret(enrollment.secret);
      setMfaOpen(true);
    });
  }

  function verifyMfa() {
    const invalid = validateMfa(mfaCode);
    if (invalid) { setError(invalid); return; }
    void run(async () => {
      await acceptSession(await api<Session>('/auth/mfa/verify', { method: 'POST', body: { code: mfaCode.trim() } }));
      setMessage('Your authenticator is verified.');
    });
  }

  function saveProfile() {
    const invalid = validatePhone(phone) || validatePhone(emergencyPhone);
    if (invalid) { setError(invalid); return; }
    if (!profile) return;
    void run(async () => {
      const response = await api<{ employee: Employee }>('/me/profile', {
        method: 'PATCH', body: { phone: phone.trim(), address: address.trim(), emergencyContactName: emergencyName.trim(), emergencyContactPhone: emergencyPhone.trim(), version: profile.version },
      });
      setProfile(response.employee);
      setPhone(response.employee.phone ?? '');
      setMessage('Your contact details have been updated.');
    });
  }

  function loadHistory(page: number) {
    if (!profile) return;
    void run(async () => {
      const result = await api<{ items: DailyAttendance[]; total: number }>(`/attendance/history?employeeId=${encodeURIComponent(profile.id)}&page=${page}&limit=20`);
      setHistory(result.items);
      setHistoryTotal(result.total);
      setHistoryPage(page);
    });
  }

  function punch() {
    setConfirmPunch(false);
    void run(async () => {
      let command = pendingPunch;
      if (!command) {
        const next = nextPunch(live);
        if (!next || !profile || !policy) throw new Error('Refresh your attendance status before recording a punch.');
        const mode = live?.activeWorkSession?.workMode ?? workMode;
        if (!availableWorkModes(policy).includes(mode)) throw new Error('This work mode is not permitted by your company policy.');
        if (policy.selfieRequired) throw new Error('Your policy requires a selfie. Mobile selfie verification is not available yet; contact your administrator.');
        let location: PunchLocation | undefined;
        if (mode === 'office' && policy.geofenceEnforced) {
          const permission = await Location.requestForegroundPermissionsAsync();
          if (permission.status !== 'granted') throw new Error('Location permission is required for office attendance. Enable it in device settings, then try again. No punch was sent.');
          const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
          const reverse = await Location.reverseGeocodeAsync({ latitude: fix.coords.latitude, longitude: fix.coords.longitude }).catch(() => []);
          let address: string | undefined;
          if (reverse && reverse.length > 0) {
            const r = reverse[0];
            address = [r.name, r.street, r.city, r.region, r.country].filter(Boolean).join(', ');
          }
          location = locationInput(fix.coords.latitude, fix.coords.longitude, fix.coords.accuracy, fix.timestamp, address);
        }
        command = { path: `/attendance/${next}`, body: { workMode: mode, client: 'mobile', idempotencyKey: `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`, ...(location ? { location } : {}) } };
        setPendingPunch(command);
      }
      try {
        const result = await api<{ punch: PunchEvent; live: AttendanceLiveState }>(command.path, { method: 'POST', body: command.body });
        setLive(result.live);
        setPendingPunch(null);
        setMessage(`${readableStatus(result.punch.type)} confirmed at ${timeLabel(result.punch.timestamp, session!.company.timezone)}. Receipt: ${result.punch.receiptToken}`);
        await loadWorkspace();
      } catch (caught) {
        if (caught instanceof ApiError && caught.status > 0 && caught.status < 500) setPendingPunch(null);
        throw caught;
      }
    });
  }

  function logout() {
    const mode = confirmLogout;
    setConfirmLogout(null);
    void run(async () => {
      if (mode !== 'local') await api(mode === 'all' ? '/auth/logout-all' : '/auth/logout', { method: 'POST' });
      await forgetSession();
      setMessage(mode === 'local' ? 'The session was removed from this device. Server sessions were not revoked.' : 'You have been signed out.');
    });
  }

  function changeBreak() {
    void run(async () => {
      const command = pendingBreak ?? { path: live?.state === 'on_break' ? '/attendance/break/end' : '/attendance/break/start', key: `mobile-break-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` };
      setPendingBreak(command);
      try {
        await api(command.path, { method: 'POST', body: { client: 'mobile', idempotencyKey: command.key } });
        setPendingBreak(null);
        await loadWorkspace();
        setMessage(command.path.endsWith('/end') ? 'Break ended.' : 'Break started.');
      } catch (caught) {
        if (caught instanceof ApiError && caught.status > 0 && caught.status < 500) setPendingBreak(null);
        throw caught;
      }
    });
  }

  const top = <View style={styles.brandRow}>
    <Image source={logo} style={{ width: 34, height: 34, borderRadius: 10 }} resizeMode="contain" />
    <Text style={styles.brandName}>Upasthiq<Text style={styles.brandDot}>.</Text></Text>
    <View style={styles.previewPill}><Text style={styles.previewText}>{readableStatus(session?.user?.role ?? 'employee')}</Text></View>
  </View>;

  const mfaPanel = session && <View style={styles.card}>
    <View style={styles.eyebrowRow}><View style={styles.miniDot} /><Text style={styles.eyebrow}>ACCOUNT SECURITY</Text></View>
    <Text style={styles.cardTitle}>{session.user.mfaEnabled ? 'One more step.' : 'Secure your workspace.'}</Text>
    <Text style={styles.body}>{session.user.mfaEnabled
      ? 'Enter the current code from your authenticator app to continue.'
      : 'Add two-step verification with an authenticator app. It helps keep your company and employee information secure.'}</Text>
    {!session.user.mfaEnabled && !mfaSecret && <Button onPress={enrollMfa} busy={busy}>Set up authenticator</Button>}
    {mfaSecret && <View style={styles.secretBox}>
      <Text style={styles.label}>1. Add this setup key in your authenticator</Text>
      <Text selectable style={styles.secretText}>{mfaSecret}</Text>
      <Text style={styles.hint}>Choose a time-based account. Keep this key private; it is shown only during setup.</Text>
    </View>}
    {(session.user.mfaEnabled || mfaSecret) && <>
      <Field label={mfaSecret ? '2. Enter the six-digit code' : 'Authenticator code'} value={mfaCode}
        onChangeText={setMfaCode} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code"
        placeholder="000000" onSubmitEditing={verifyMfa} />
      <Button onPress={verifyMfa} busy={busy}>Verify and continue</Button>
    </>}
    {session.mfaRequired && <Button variant="secondary" onPress={() => setConfirmLogout('current')} disabled={busy}>Return to sign in</Button>}
  </View>;

  if (restoring) return <View style={[styles.loadingScreen, { paddingTop: insets.top }]}>
    <StatusBar style="dark" />{top}<ActivityIndicator size="large" color={palette.primary} />
    <Text style={styles.body}>Opening your workspace…</Text>
  </View>;

  return <View style={[styles.app, { paddingTop: insets.top }]}>
    <StatusBar style="dark" />
    <KeyboardAvoidingView style={styles.grow} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 28 }]}
        keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
        refreshControl={session && !session.mfaRequired ? <RefreshControl refreshing={refreshing} onRefresh={() => void loadWorkspace()} tintColor={palette.primary} /> : undefined}>
        {top}
        <Text style={styles.previewCaption}>Your secure employee workspace</Text>
        {startupError ? <View style={styles.card}>
          <Text style={styles.cardTitle}>Let’s reconnect.</Text>
          <Notice error>{startupError}</Notice>
          <Text style={styles.body}>Your saved session is still on this device. Connect to your workspace to continue.</Text>
          <Button onPress={() => void restoreSession()}>Try again</Button>
          <Button variant="secondary" onPress={() => { setConfirmLogout('local'); }}>Remove saved session</Button>
        </View> : <>
          {error ? <Notice error>{error}</Notice> : null}
          {message ? <Notice>{message}</Notice> : null}
          {!session ? <AuthScreen busy={busy} onSubmit={(path, body) => void run(async () => {
            if (path === '/auth/forgot-password') {
              const result = await api<{ message: string }>(path, { method: 'POST', body });
              setMessage(result.message); return;
            }
            await acceptSession(await api<Session>(path, { method: 'POST', body: { ...body, client: 'mobile' } }));
          })} onValidation={setError} /> : session.mfaRequired ? mfaPanel : <>
            {tab === 'home' && <>
              <View style={styles.greetingRow}>
                <View style={styles.grow}><Text style={styles.eyebrow}>YOUR WORKSPACE, CONNECTED</Text>
                  <Text style={styles.pageTitle}>Hello, {session.user.name.split(' ')[0]}<Text style={styles.brandDot}>.</Text></Text>
                  <Text style={styles.body}>{session.company.name}</Text></View>
                <Pressable accessibilityRole="button" accessibilityLabel="Open your profile" onPress={() => setTab('profile')} style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials(session.user.name)}</Text>
                </Pressable>
              </View>
              <View style={styles.heroCard}>
                <View style={styles.heroTop}><Text style={styles.heroEyebrow}>YOUR DAY, AT A GLANCE</Text><Text style={styles.heroStar}>✳</Text></View>
                <Text style={styles.heroTitle}>{live ? readableStatus(live.state) : 'Ready for your day?'}</Text>
                <Text style={styles.heroBody}>{live?.sessionStart ? `Session started at ${timeLabel(live.sessionStart, session.company.timezone)}.` : 'Record your attendance and keep track of your own workday.'}</Text>
                <View pointerEvents="none" style={styles.heroCircle} />
              </View>
              {refreshing && !workspaceLoaded ? <ActivityIndicator color={palette.primary} style={styles.loading} /> : !workspaceLoaded ? <Button variant="secondary" onPress={() => void loadWorkspace()} busy={refreshing}>Load my workspace</Button> : !profile ? <Button onPress={() => setTab('workspace')}>Open workspace management</Button> : <>
                <View style={styles.statsRow}>
                  <View style={styles.statCard}><Text style={styles.statSymbol}>↗</Text><Text style={styles.statValue}>{durationLabel(live?.totalWorkedSeconds ?? 0)}</Text><Text style={styles.statLabel}>Worked today</Text></View>
                  <View style={styles.statCard}><Text style={styles.statSymbol}>◎</Text><Text style={styles.statValue}>{live?.todayPunches.length ?? 0}</Text><Text style={styles.statLabel}>My punches today</Text></View>
                </View>
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>My attendance</Text>
                  <Text style={styles.hint}>Times are confirmed by your company server in {session.company.timezone}. Pull down to refresh.</Text>
                  {!live?.activeWorkSession && <View style={styles.roadmapChips}>{availableWorkModes(policy).map(mode => <Pressable key={mode} accessibilityRole="radio" accessibilityState={{ checked: workMode === mode, disabled: busy || Boolean(pendingPunch) }} disabled={busy || Boolean(pendingPunch)}
                    onPress={() => setWorkMode(mode)} style={[styles.roadmapChip, workMode === mode && styles.selectedMode]}><Text style={[styles.roadmapChipText, workMode === mode && styles.selectedModeText]}>{readableStatus(mode)}</Text></Pressable>)}</View>}
                  {live?.activeWorkSession && <Detail label="Current work mode" value={readableStatus(live.activeWorkSession.workMode)} />}
                  {policy?.geofenceEnforced && (live?.activeWorkSession?.workMode ?? workMode) === 'office' && <Text style={styles.hint}>Office punches use your current foreground location to verify the workplace. Location is captured only when you confirm a punch.</Text>}
                  {(live?.state === 'clocked_in' || live?.state === 'on_break' || pendingBreak) && <Button variant="secondary" onPress={changeBreak} busy={busy} disabled={refreshing || Boolean(pendingPunch)}>{pendingBreak ? 'Retry pending break' : live?.state === 'on_break' ? 'End break' : 'Start break'}</Button>}
                  {pendingPunch && <Notice error>The last punch has not been confirmed. Retry the same request to retrieve its receipt without creating a duplicate.</Notice>}
                  <Button onPress={() => setConfirmPunch(true)} busy={busy} disabled={refreshing || Boolean(pendingBreak) || !nextPunch(live) || !policy || Boolean(policy.selfieRequired) || !availableWorkModes(policy).length}>
                    {pendingPunch ? 'Retry pending punch' : nextPunch(live) === 'punch-out' ? 'Punch out  →' : 'Punch in  →'}
                  </Button>
                  {policy?.selfieRequired && <Notice>Your policy requires selfie verification. Contact your administrator for an approved attendance method.</Notice>}
                  <Button variant="secondary" onPress={() => void loadWorkspace()} busy={refreshing} disabled={busy}>Refresh attendance</Button>
                </View>
              </>}
              <View style={styles.card}>
                <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Your work details</Text><View style={styles.smallBadge}><Text style={styles.smallBadgeText}>{readableStatus(profile?.status ?? session.user.role)}</Text></View></View>
                <Detail label="Company" value={session.company.name} />
                <Detail label="Team" value={profile?.department ?? 'Employee profile not linked yet'} />
                <Detail label="Workplace" value={profile?.office} />
                <Detail label="Timezone" value={session.company.timezone} />
              </View>
            </>}
            {tab === 'attendance' && <>
              <Text style={styles.eyebrow}>YOUR TIME, IN ONE PLACE</Text><Text style={styles.pageTitle}>My attendance.</Text>
              <Text style={styles.body}>Your attendance records, recorded in {session.company.timezone}.</Text>
              <Button variant="secondary" onPress={() => void loadWorkspace()} busy={refreshing} disabled={busy}>Refresh my records</Button>
              {!history.length ? <Notice>{workspaceLoaded ? 'No attendance records yet. Your confirmed punches will appear here.' : 'Your attendance has not loaded yet. Refresh to try again.'}</Notice> : history.map(record => <View key={record.id} style={styles.card}>
                <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{record.date}</Text><View style={styles.smallBadge}><Text style={styles.smallBadgeText}>{readableStatus(record.status)}</Text></View></View>
                <Detail label="First punch in" value={timeLabel(record.firstPunchIn, session.company.timezone)} />
                <LocationDetail label="Punch in location" location={record.firstPunchInLocation} />
                <Detail label="Last punch out" value={timeLabel(record.lastPunchOut, session.company.timezone)} />
                <LocationDetail label="Punch out location" location={record.lastPunchOutLocation} />
                <Detail label="Worked" value={durationLabel(record.totalWorkMinutes * 60)} />
                <Detail label="Breaks" value={durationLabel(record.breakMinutes * 60)} />
              </View>)}
              {historyTotal > 20 && <View style={styles.card}><Text style={styles.hint}>Page {historyPage} of {Math.ceil(historyTotal / 20)} · {historyTotal} records</Text>
                <Button variant="secondary" onPress={() => loadHistory(historyPage - 1)} disabled={historyPage === 1} busy={busy}>Previous</Button>
                <Button variant="secondary" onPress={() => loadHistory(historyPage + 1)} disabled={historyPage * 20 >= historyTotal} busy={busy}>Next</Button>
              </View>}
            </>}
            {tab === 'activity' && <>
              <Text style={styles.eyebrow}>YOUR WORKSPACE JOURNAL</Text><Text style={styles.pageTitle}>My activity.</Text>
              <Text style={styles.body}>Recent actions for your account. Only your own activity appears here.</Text>
              <Button variant="secondary" onPress={() => void loadWorkspace()} busy={refreshing} disabled={busy}>Refresh my activity</Button>
              {!activity.length ? <Notice>{workspaceLoaded ? 'No recent activity to display.' : 'Your activity has not loaded yet. Refresh to try again.'}</Notice> : activity.map(event => <View style={styles.card} key={event.id}>
                <Text style={styles.sectionTitle}>{readableStatus(event.action.replaceAll('.', ' '))}</Text>
                <Text style={styles.body}>{event.targetLabel}</Text><Text style={styles.hint}>{new Date(event.createdAt).toLocaleString(undefined, { timeZone: session.company.timezone })}</Text>
              </View>)}
            </>}
            {tab === 'profile' && <>
              <Text style={styles.eyebrow}>A PLACE FOR YOUR DETAILS</Text><Text style={styles.pageTitle}>My profile.</Text>
              <View style={styles.profileCard}><View style={styles.largeAvatar}><Text style={styles.largeAvatarText}>{initials(session.user.name)}</Text></View>
                <Text style={styles.cardTitle}>{session.user.name}</Text><Text style={styles.body}>{session.user.email}</Text>
                <View style={styles.smallBadge}><Text style={styles.smallBadgeText}>{readableStatus(session.user.role)}</Text></View>
              </View>
              {!workspaceLoaded ? <Button variant="secondary" onPress={() => void loadWorkspace()} busy={refreshing}>Load profile</Button>
                : profile ? <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Employment details</Text>
                  <Detail label="Employee ID" value={profile.employeeCode} /><Detail label="Department" value={profile.department} />
                  <Detail label="Designation" value={profile.designation} /><Detail label="Employment" value={readableStatus(profile.employmentType)} />
                  <Detail label="Joined" value={profile.joinedOn} /><Detail label="Office" value={profile.office} />
                  <Detail label="Status" value={readableStatus(profile.status)} />
                  <Text style={styles.hint}>Contact your HR team to update employment details.</Text>
                </View> : <Notice>Your account is ready, but no employee profile is linked yet. Your company owner or HR team can create one for you.</Notice>}
              {profile && <View style={styles.card}>
                <Text style={styles.sectionTitle}>Contact information</Text>
                <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad"
                  autoComplete="tel" maxLength={25} placeholder="+91 98765 43210" hint="Visible to authorized people in your company." />
                <Field label="Address" value={address} onChangeText={setAddress} maxLength={250} multiline />
                <Field label="Emergency contact name" value={emergencyName} onChangeText={setEmergencyName} maxLength={100} />
                <Field label="Emergency contact phone" value={emergencyPhone} onChangeText={setEmergencyPhone} maxLength={25} keyboardType="phone-pad" />
                <Button onPress={saveProfile} busy={busy}>Save contact details</Button>
                <Button variant="secondary" onPress={() => void loadWorkspace()} busy={refreshing}>Reload latest details</Button>
              </View>}
            </>}
            {tab === 'workspace' && <WorkspaceTools session={session} onError={handleError} />}
            {tab === 'security' && <>
              <Text style={styles.eyebrow}>A WORKSPACE YOU CAN TRUST</Text><Text style={styles.pageTitle}>Account & security.</Text>
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Signed in to</Text><Detail label="Company" value={session.company.name} />
                <Detail label="Email" value={session.user.email} /><Detail label="Role" value={readableStatus(session.user.role)} />
                <Detail label="Session expires" value={new Date(session.expiresAt).toLocaleString()} />
                <Detail label="Two-step verification" value={session.user.mfaEnabled ? 'Enabled' : 'Not enabled'} />
                {!session.user.mfaEnabled && !mfaOpen && <Button variant="secondary" onPress={enrollMfa} busy={busy}>Set up two-step verification</Button>}
              </View>
              {mfaOpen && mfaPanel}
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Your data, with care.</Text>
                <Text style={styles.body}>Your profile belongs to your company workspace. Only authorized roles can access it. Office attendance may require a location fix when you punch. The app does not track your location in the background or request contacts access.</Text>
                <Text style={styles.body}>{Platform.OS === 'web'
                  ? 'This browser preview keeps its access token in memory. Refreshing or closing the page signs you out of the preview.'
                  : 'Your access token is stored in your device’s secure storage. Employee records are not saved for offline access.'}</Text>
                <Text style={styles.hint}>A company-specific privacy notice, retention policy and support process are required before production use.</Text>
              </View>
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Session controls</Text><Text style={styles.body}>Sign out when you finish on a shared device.</Text>
                <Button variant="secondary" onPress={() => setConfirmLogout('current')} disabled={busy}>Sign out</Button>
                <Button variant="danger" onPress={() => setConfirmLogout('all')} disabled={busy}>Sign out of all devices</Button>
                <Pressable accessibilityRole="button" onPress={() => setConfirmLogout('local')} disabled={busy}><Text style={styles.textLink}>Offline? Remove session from this device</Text></Pressable>
              </View>
            </>}
          </>}
        </>}
        <Text style={styles.footer}>Made for people. Built for better work.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
    {session && !session.mfaRequired && <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {([{ id: 'home', title: 'Home', icon: '⌂' }, { id: 'attendance', title: 'Time', icon: '◷' }, { id: 'workspace', title: 'Workspace', icon: '▦' }, { id: 'activity', title: 'Activity', icon: '≡' }, { id: 'profile', title: 'Profile', icon: '◎' }, { id: 'security', title: 'Security', icon: '◇' }] as const).map(item => <Pressable
        key={item.id} accessibilityRole="tab" accessibilityState={{ selected: tab === item.id }} onPress={() => { setTab(item.id); setError(''); setMessage(''); }}
        style={[styles.tab, tab === item.id && styles.activeTab]}>
        <Text style={[styles.tabIcon, tab === item.id && styles.activeTabText]}>{item.icon}</Text>
        <Text style={[styles.tabText, tab === item.id && styles.activeTabText]}>{item.title}</Text>
      </Pressable>)}
    </View>}
    <Modal visible={Boolean(confirmLogout)} transparent animationType="fade" onRequestClose={() => setConfirmLogout(null)}>
      <View style={styles.modalBackdrop}><View style={styles.modalCard} accessibilityViewIsModal>
        <Text style={styles.cardTitle}>{confirmLogout === 'local' ? 'Remove saved session?' : confirmLogout === 'all' ? 'Sign out everywhere?' : 'Sign out?'}</Text>
        <Text style={styles.body}>{confirmLogout === 'local'
          ? 'This only clears this device. It does not revoke server sessions; use “Sign out of all devices” when you are connected.'
          : confirmLogout === 'all' ? 'Every session for your account will be revoked. You will need to sign in again on each device.' : 'Your session will be revoked and removed from this device.'}</Text>
        <Button variant="danger" onPress={() => { setStartupError(''); logout(); }}>Confirm</Button>
        <Button variant="secondary" onPress={() => setConfirmLogout(null)}>Cancel</Button>
      </View></View>
    </Modal>
    <Modal visible={confirmPunch} transparent animationType="fade" onRequestClose={() => setConfirmPunch(false)}>
      <View style={styles.modalBackdrop}><View style={styles.modalCard} accessibilityViewIsModal>
        <Text style={styles.cardTitle}>{pendingPunch ? 'Retry your pending punch?' : nextPunch(live) === 'punch-out' ? 'Finish your work session?' : 'Start your work session?'}</Text>
        <Text style={styles.body}>{pendingPunch ? 'The same request key will be sent again. If the server already recorded your punch, it will return the existing receipt.' : 'Your company server records the attendance time. Office attendance may request your current location for workplace verification.'}</Text>
        <Button onPress={punch}>Confirm {pendingPunch ? 'retry' : nextPunch(live) === 'punch-out' ? 'punch out' : 'punch in'}</Button>
        <Button variant="secondary" onPress={() => setConfirmPunch(false)}>Cancel</Button>
      </View></View>
    </Modal>
  </View>;
}

function AuthScreen({ busy, onSubmit, onValidation }: {
  busy: boolean; onSubmit: (path: string, body: Record<string, string>) => void; onValidation: (message: string) => void;
}) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [token, setToken] = useState('');

  function submit() {
    let invalid: string | undefined;
    if (mode === 'login' || mode === 'forgot') invalid = validateEmail(email);
    if (!invalid && mode !== 'forgot') invalid = mode === 'login' ? (!password ? 'Enter your password.' : undefined) : validatePassword(password);
    if (!invalid && mode === 'invite' && !name.trim()) invalid = 'Enter your full name.';
    const cleanToken = invitationToken(token);
    if (!invalid && (mode === 'invite' || mode === 'reset') && !cleanToken) invalid = 'Paste the link or token you received.';
    if (invalid) { onValidation(invalid); return; }
    if (mode === 'login') onSubmit('/auth/login', { email: email.trim(), password, ...(companyId.trim() ? { companyId: companyId.trim() } : {}) });
    if (mode === 'invite') onSubmit('/invitations/accept', { token: cleanToken, name: name.trim(), password });
    if (mode === 'forgot') onSubmit('/auth/forgot-password', { email: email.trim() });
    if (mode === 'reset') onSubmit('/auth/reset-password', { token: cleanToken, password });
  }

  function changeMode(next: AuthMode) { setMode(next); setPassword(''); onValidation(''); }

  return <>
    <View style={styles.authIntro}>
      <Image source={logo} style={{ width: 68, height: 68, borderRadius: 16, marginBottom: 8 }} resizeMode="contain" />
      <Text style={styles.eyebrow}>GOOD WORK STARTS WITH PEOPLE</Text>
      <Text style={styles.authTitle}>{mode === 'login' ? 'A better day\nstarts here.' : 'Your team\nis waiting.'}</Text>
      <Text style={styles.body}>{mode === 'login' ? 'Welcome back. Sign in with the account created by your company.' : 'Use the invitation shared by your company to activate your account.'}</Text>
    </View>
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{mode === 'login' ? 'Sign in' : mode === 'forgot' ? 'Request password reset' : mode === 'reset' ? 'Set new password' : 'Accept invitation'}</Text>
      {mode === 'invite' && <Field label="Invitation link or token" value={token} onChangeText={setToken} autoCapitalize="none" autoCorrect={false} placeholder="Paste your invitation" />}
      {mode === 'reset' && <Field label="Reset link or token" value={token} onChangeText={setToken} autoCapitalize="none" autoCorrect={false} />}
      {mode === 'invite' && <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" maxLength={100} placeholder="Your full name" />}
      {(mode === 'login' || mode === 'forgot') && <Field label="Work email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" maxLength={254} placeholder="you@company.com" />}
      {mode !== 'forgot' && <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false}
        autoComplete={mode === 'login' ? 'current-password' : 'new-password'} maxLength={128} placeholder={mode === 'login' ? 'Your password' : 'At least 12 characters'}
        hint={mode === 'login' ? undefined : 'Use 12–128 characters. Choose a unique password.'} onSubmitEditing={submit} />}
      {mode === 'login' && <Field label="Company ID (optional)" value={companyId} onChangeText={setCompanyId} autoCapitalize="none" autoCorrect={false} maxLength={100}
        placeholder="Only if you use multiple workspaces" hint="Ask your company owner if your email belongs to more than one workspace." />}
      <Button onPress={submit} busy={busy}>{mode === 'login' ? 'Sign in to my workspace  →' : mode === 'forgot' ? 'Send reset instructions' : mode === 'reset' ? 'Reset password and sign in' : 'Activate my account  →'}</Button>
      <View style={styles.authLinks}>
        {mode !== 'invite' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => changeMode('invite')}><Text style={styles.textLink}>Have an invitation? Join your team</Text></Pressable>}
        {mode === 'login' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => changeMode('forgot')}><Text style={styles.textLink}>Forgot password?</Text></Pressable>}
        {mode === 'forgot' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => changeMode('reset')}><Text style={styles.textLink}>I have a reset link</Text></Pressable>}
        {mode !== 'login' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => changeMode('login')}>
          <Text style={styles.textLink}>Already have an account? Sign in</Text>
        </Pressable>}
      </View>
    </View>
    <View style={styles.authTrust}><View style={styles.miniDot} /><Text style={styles.hint}>Your workspace. Your people. A little more connected.</Text></View>
  </>;
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: palette.background }, grow: { flex: 1 },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 20, gap: 20 },
  loadingScreen: { flex: 1, backgroundColor: palette.background, justifyContent: 'center', alignItems: 'center', gap: 30, padding: 24 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandMark: { width: 34, height: 34, borderRadius: 11, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  brandGlyph: { color: palette.emeraldLight, fontSize: 26, fontWeight: '800', lineHeight: 30 },
  brandName: { fontSize: 25, letterSpacing: -1, fontWeight: '800', color: palette.primary }, brandDot: { color: palette.emerald },
  previewPill: { marginLeft: 'auto', backgroundColor: palette.soft, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6 },
  previewText: { color: palette.primary, fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  previewCaption: { fontSize: 10, color: palette.muted, marginTop: -11 },
  authIntro: { paddingTop: 10, gap: 13 },
  authTitle: { fontSize: 43, lineHeight: 48, letterSpacing: -1.8, fontWeight: '700', color: palette.primary },
  eyebrow: { fontSize: 9, letterSpacing: 1.4, color: palette.primary, fontWeight: '800' },
  eyebrowRow: { flexDirection: 'row', gap: 7, alignItems: 'center' }, miniDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.emerald },
  body: { color: palette.muted, fontSize: 14, lineHeight: 22 },
  card: { backgroundColor: palette.white, borderRadius: 24, padding: 23, borderWidth: 1, borderColor: palette.border, gap: 17 },
  cardTitle: { fontSize: 23, fontWeight: '700', color: palette.primary, letterSpacing: -0.5 },
  field: { gap: 8 }, label: { fontSize: 12, fontWeight: '700', color: palette.ink },
  input: { borderColor: palette.border, borderWidth: 1, borderRadius: 11, paddingHorizontal: 14, paddingVertical: 13, fontSize: 14, color: palette.ink, minHeight: 48, backgroundColor: palette.white },
  hint: { color: palette.muted, fontSize: 11, lineHeight: 17 },
  button: { backgroundColor: palette.emerald, minHeight: 49, paddingHorizontal: 18, paddingVertical: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: palette.white, fontWeight: '700', fontSize: 13 }, secondaryButton: { backgroundColor: palette.soft },
  secondaryButtonText: { color: palette.primary }, dangerButton: { backgroundColor: palette.error }, disabled: { opacity: 0.5 }, pressed: { opacity: 0.8 },
  authLinks: { gap: 13, alignItems: 'center', paddingTop: 3 }, textLink: { color: palette.primary, fontSize: 12, lineHeight: 20, fontWeight: '600', textAlign: 'center', paddingVertical: 6 },
  authTrust: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  notice: { backgroundColor: palette.emeraldLight, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#BBF7D0' }, noticeText: { color: '#15803D', fontSize: 13, lineHeight: 20 },
  errorNotice: { backgroundColor: palette.errorBg, borderColor: palette.errorBorder }, errorText: { color: palette.error },
  greetingRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 2 },
  pageTitle: { fontSize: 29, color: palette.primary, fontWeight: '700', letterSpacing: -1, marginTop: 8, marginBottom: 4 },
  avatar: { width: 52, height: 52, backgroundColor: palette.soft, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: palette.white },
  avatarText: { color: palette.primary, fontSize: 16, fontWeight: '800' },
  heroCard: { backgroundColor: palette.primary, borderRadius: 24, padding: 24, gap: 17, overflow: 'hidden' },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroEyebrow: { color: '#93C5FD', fontSize: 8, fontWeight: '700', letterSpacing: 1.1 }, heroStar: { color: palette.emeraldLight, fontSize: 32, lineHeight: 33 },
  heroTitle: { color: palette.white, fontSize: 28, lineHeight: 35, fontWeight: '600', letterSpacing: -0.7, zIndex: 1 },
  heroBody: { color: '#E2E8F0', fontSize: 13, lineHeight: 21, maxWidth: '88%', zIndex: 1 },
  heroAction: { backgroundColor: palette.emerald, alignSelf: 'flex-start', paddingVertical: 13, paddingHorizontal: 17, borderRadius: 12, zIndex: 1 },
  heroActionText: { color: palette.white, fontSize: 12, fontWeight: '800' }, heroCircle: { position: 'absolute', bottom: -96, right: -80, width: 235, height: 235, borderRadius: 118, borderWidth: 36, borderColor: '#1A3E72' },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  sectionTitle: { fontSize: 16, color: palette.primary, fontWeight: '700', letterSpacing: -0.3 }, caption: { fontSize: 9, color: palette.muted },
  statsRow: { flexDirection: 'row', gap: 12, marginTop: -8 }, statCard: { flex: 1, backgroundColor: palette.white, borderWidth: 1, borderColor: palette.border, padding: 19, borderRadius: 21, gap: 6 },
  statSymbol: { color: palette.emerald, fontSize: 21 }, statValue: { color: palette.primary, fontSize: 33, fontWeight: '700', letterSpacing: -1 }, statLabel: { color: palette.muted, fontSize: 12 },
  detail: { gap: 5, paddingBottom: 12, borderBottomWidth: 1, borderColor: palette.border }, detailLabel: { color: palette.muted, fontSize: 11 }, detailValue: { color: palette.ink, fontSize: 14, fontWeight: '500', lineHeight: 20 },
  smallBadge: { alignSelf: 'flex-start', backgroundColor: palette.emeraldLight, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, borderWidth: 1, borderColor: '#BBF7D0' }, smallBadgeText: { color: '#15803D', fontSize: 10, fontWeight: '700' },
  roadmapCard: { padding: 21, borderColor: palette.border, borderWidth: 1, borderRadius: 22, gap: 14, backgroundColor: palette.white }, comingSoon: { color: palette.emerald, fontSize: 8, letterSpacing: 1, fontWeight: '800' },
  roadmapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, roadmapChip: { paddingHorizontal: 11, paddingVertical: 8, backgroundColor: palette.soft, borderRadius: 9 }, roadmapChipText: { fontSize: 10, color: palette.primary, fontWeight: '600' },
  selectedMode: { backgroundColor: palette.primary }, selectedModeText: { color: palette.white },
  profileCard: { alignItems: 'center', gap: 10, paddingVertical: 25, backgroundColor: palette.white, borderWidth: 1, borderColor: palette.border, borderRadius: 24 },
  largeAvatar: { width: 74, height: 74, borderRadius: 25, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 4 }, largeAvatarText: { fontSize: 26, fontWeight: '700', color: palette.white },
  secretBox: { backgroundColor: palette.soft, borderRadius: 12, padding: 14, gap: 12 }, secretText: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', color: palette.primary, fontSize: 15, lineHeight: 25, letterSpacing: 1 },
  loading: { padding: 20 }, footer: { fontSize: 10, color: palette.muted, textAlign: 'center', paddingVertical: 10 },
  tabBar: { borderTopWidth: 1, borderColor: palette.border, backgroundColor: palette.white, paddingTop: 10, paddingHorizontal: 22, flexDirection: 'row', justifyContent: 'center', gap: 10 },
  tab: { flex: 1, maxWidth: 160, alignItems: 'center', borderRadius: 15, paddingVertical: 7, gap: 2 }, activeTab: { backgroundColor: '#EBF2FE' }, tabIcon: { fontSize: 23, color: palette.muted, lineHeight: 27 }, tabText: { fontSize: 10, color: palette.muted, fontWeight: '600' }, activeTabText: { color: palette.primary, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(16, 43, 85, 0.65)', justifyContent: 'center', alignItems: 'center', padding: 26 },
  modalCard: { width: '100%', maxWidth: 430, padding: 25, borderRadius: 25, backgroundColor: palette.white, gap: 19 },
});
