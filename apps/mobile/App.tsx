import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, Animated, AppState, Easing, Image, KeyboardAvoidingView, Modal, Platform, Pressable,
  RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import type { TextInputProps } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AttendanceLiveState, AttendancePolicy, AuditEvent, Employee, PunchEvent, PunchLocation, Session, WorkMode } from '@upasthiq/contracts';
import { api, ApiError, clearToken, getCached, persistSession, restoreSessionCache, restoreToken } from './src/api';
import { initials, invitationToken, readableStatus, validateEmail, validateMfa, validatePassword, validatePhone } from './src/validation';
import { availableWorkModes, durationLabel, formatTimer, locationInput, nextPunch, timeLabel } from './src/attendance';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AttendanceHistory } from './src/AttendanceHistory';
import { RegularizationModal } from './src/RegularizationModal';
import { WorkspaceTools } from './src/WorkspaceTools';
import { authenticateWithBiometrics, isBiometricPunchRequired } from './src/biometrics';
import { registerPushNotificationToken, unregisterPushNotificationToken } from './src/notifications';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const logo = require('./assets/logo.png');

type Tab = 'home' | 'attendance' | 'activity' | 'profile' | 'security' | 'workspace';
type AuthMode = 'login' | 'invite' | 'forgot' | 'reset';

const palette = {
  background: '#F8FAFC', ink: '#0F172A', muted: '#64748B', primary: '#0F172A',
  brand: '#2563EB', emerald: '#10B981', emeraldLight: '#D1FAE5',
  white: '#FFFFFF', border: '#E2E8F0', soft: '#F1F5F9', error: '#EF4444',
  errorBg: '#FEF2F2', errorBorder: '#FCA5A5',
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
    <TextInput {...props} accessibilityLabel={label} placeholderTextColor="#94A3B8" style={[styles.input, props.style]} />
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
  return <View style={styles.detail}>
    <Text style={styles.detailLabel}>{label}</Text>
    <Text selectable style={styles.detailValue}>{value || 'Not provided'}</Text>
  </View>;
}

function AnimatedSplash({ insetsTop }: { insetsTop: number }) {
  const logoScale = useRef(new Animated.Value(0.5)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.parallel([
        Animated.spring(logoScale, {
          toValue: 1,
          friction: 6,
          tension: 40,
          useNativeDriver: true,
        }),
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 400,
          useNativeDriver: true,
        }),
      ]),
      Animated.timing(textOpacity, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true,
      }),
    ]).start(() => {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseScale, {
            toValue: 1.06,
            duration: 900,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulseScale, {
            toValue: 1,
            duration: 900,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      ).start();
    });
  }, [logoScale, logoOpacity, textOpacity, pulseScale]);

  return (
    <View style={[styles.loadingScreen, { paddingTop: insetsTop }]}>
      <StatusBar style="dark" />
      <Animated.View style={{ transform: [{ scale: Animated.multiply(logoScale, pulseScale) }], opacity: logoOpacity, alignItems: 'center', gap: 14 }}>
        <Image source={logo} style={styles.splashLogo} resizeMode="contain" />
        <View style={styles.brandRow}>
          <Text style={styles.brandNameLarge}>Upasthiq<Text style={styles.brandDot}>.</Text></Text>
        </View>
      </Animated.View>
      <Animated.View style={{ opacity: textOpacity, alignItems: 'center', gap: 12, marginTop: 24 }}>
        <ActivityIndicator size="small" color={palette.brand} />
        <Text style={styles.splashBody}>Opening your workspace...</Text>
      </Animated.View>
    </View>
  );
}

export default function App() {
  return <SafeAreaProvider><WorkspaceApp /></SafeAreaProvider>;
}

function WorkspaceApp() {
  const insets = useSafeAreaInsets();
  const initialSession = getCached<Session>('/auth/me');
  const cachedWorkspace = getCached<{ employee: Employee | null; live: AttendanceLiveState | null; policy: AttendancePolicy }>('/me/workspace');

  const [session, setSession] = useState<Session | null>(() => initialSession ?? null);
  const [restoring, setRestoring] = useState(!initialSession);
  const [startupError, setStartupError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('home');
  const contentScroll = useRef<ScrollView>(null);
  useEffect(() => { contentScroll.current?.scrollTo({ y: 0, animated: false }); }, [tab]);

  const [profile, setProfile] = useState<Employee | null>(() => cachedWorkspace?.employee ?? null);
  const [live, setLive] = useState<AttendanceLiveState | null>(() => cachedWorkspace?.live ?? null);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [breakTimerSeconds, setBreakTimerSeconds] = useState(0);

  useEffect(() => {
    if (!live) {
      setTimerSeconds(0);
      setBreakTimerSeconds(0);
      return;
    }
    const baseWork = live.totalWorkedSeconds || 0;
    const baseBreak = live.totalBreakSeconds || 0;
    const startMs = Date.now();
    setTimerSeconds(baseWork);
    setBreakTimerSeconds(baseBreak);

    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startMs) / 1000);
      if (live.state === 'clocked_in') {
        setTimerSeconds(baseWork + elapsed);
      } else if (live.state === 'on_break') {
        setBreakTimerSeconds(baseBreak + elapsed);
        setTimerSeconds(baseWork);
      } else {
        setTimerSeconds(baseWork);
        setBreakTimerSeconds(baseBreak);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [live]);

  const [policy, setPolicy] = useState<AttendancePolicy | null>(() => cachedWorkspace?.policy ?? null);
  const [revision, setRevision] = useState(0);
  const actionLock = useRef(false);
  const refreshSequence = useRef(0);
  const [activity, setActivity] = useState<AuditEvent[]>([]);
  const [workMode, setWorkMode] = useState<WorkMode>(() => cachedWorkspace?.live?.activeWorkSession?.workMode ?? cachedWorkspace?.policy?.allowedModes[0] ?? 'office');
  const [pendingPunch, setPendingPunch] = useState<{ path: string; body: { workMode: WorkMode; client: 'mobile'; idempotencyKey: string; location?: PunchLocation } } | null>(null);
  const [confirmPunch, setConfirmPunch] = useState(false);
  const generation = useRef(0);
  const [workspaceLoaded, setWorkspaceLoaded] = useState(() => Boolean(cachedWorkspace));
  const [phone, setPhone] = useState(() => cachedWorkspace?.employee?.phone ?? '');
  const [address, setAddress] = useState(() => cachedWorkspace?.employee?.address ?? '');
  const [emergencyName, setEmergencyName] = useState(() => cachedWorkspace?.employee?.emergencyContactName ?? '');
  const [emergencyPhone, setEmergencyPhone] = useState(() => cachedWorkspace?.employee?.emergencyContactPhone ?? '');
  const [pendingBreak, setPendingBreak] = useState<{ path: string; key: string } | null>(null);
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaOpen, setMfaOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState<'current' | 'all' | 'local' | null>(null);
  const [regOpen, setRegOpen] = useState(false);
  const [breakModalOpen, setBreakModalOpen] = useState(false);
  const [selfiePhoto, setSelfiePhoto] = useState<string | null>(null);

  const forgetSession = useCallback(async () => {
    generation.current += 1;
    setSession(null);
    setProfile(null);
    setLive(null);
    setTimerSeconds(0);
    setBreakTimerSeconds(0);
    setPolicy(null);
    setActivity([]);
    setPendingPunch(null);
    setPendingBreak(null);
    setSelfiePhoto(null);
    setMfaSecret('');
    setMfaCode('');
    setMfaOpen(false);
    setRegOpen(false);
    setBreakModalOpen(false);
    setWorkspaceLoaded(false);
    setPhone('');
    setTab('home');
    try { await unregisterPushNotificationToken(); } catch {}
    await clearToken();
  }, []);

  const handleError = useCallback(async (caught: unknown) => {
    if (caught instanceof ApiError && caught.status === 401 && session) {
      try { await forgetSession(); }
      catch { setStartupError('Your secure session could not be cleared.'); }
      setError('Session expired. Please sign in again.');
      return;
    }
    setError(caught instanceof Error ? caught.message : 'An error occurred.');
  }, [forgetSession, session]);

  const restoreSession = useCallback(async () => {
    const cached = await restoreSessionCache();
    if (cached) {
      setSession(cached);
      setRestoring(false);
    }
    setStartupError('');
    try {
      if (await restoreToken()) {
        const me = await api<Session>('/auth/me');
        setSession(me);
        setRestoring(false);
        void registerPushNotificationToken();
      } else if (!cached) {
        setRestoring(false);
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        try { await forgetSession(); } catch { setStartupError('Unable to remove session.'); }
      }
      else if (!cached) setStartupError(caught instanceof Error ? caught.message : 'Unable to restore session.');
    } finally { setRestoring(false); }
  }, [forgetSession]);

  useEffect(() => { void restoreSession(); }, [restoreSession]);

  const acceptSession = useCallback(async (next: Session) => {
    await persistSession(next);
    generation.current += 1;
    setProfile(null);
    setLive(null);
    setTimerSeconds(0);
    setBreakTimerSeconds(0);
    setActivity([]);
    setWorkspaceLoaded(false);
    setPendingPunch(null);
    setSelfiePhoto(null);
    setSession(next);
    void registerPushNotificationToken();
    setError('');
    setMessage('');
    setMfaSecret('');
    setMfaCode('');
    setMfaOpen(false);
    setRegOpen(false);
    setBreakModalOpen(false);
  }, []);

  const loadWorkspace = useCallback(async (isSilent = false) => {
    const currentGeneration = generation.current;
    const sequence = ++refreshSequence.current;
    if (!isSilent) setRefreshing(true);
    setError('');
    try {
      const result = await api<{ employee: Employee | null; live: AttendanceLiveState | null; policy: AttendancePolicy }>('/me/workspace');
      if (generation.current !== currentGeneration || sequence !== refreshSequence.current) return;
      setProfile(result.employee);
      setPhone(result.employee?.phone ?? '');
      setAddress(result.employee?.address ?? '');
      setEmergencyName(result.employee?.emergencyContactName ?? '');
      setEmergencyPhone(result.employee?.emergencyContactPhone ?? '');
      setLive(result.live);
      setPolicy(result.policy);
      setWorkMode(result.live?.activeWorkSession?.workMode ?? result.policy.allowedModes[0] ?? 'office');
      setRevision(n => n + 1);
      setWorkspaceLoaded(true);
    } catch (caught) { if (generation.current === currentGeneration) await handleError(caught); }
    finally { if (generation.current === currentGeneration) setRefreshing(false); }
  }, [handleError]);

  useEffect(() => {
    if (session && !session.mfaRequired) {
      const hasWorkspace = Boolean(getCached('/me/workspace'));
      void loadWorkspace(hasWorkspace);
    }
  }, [session?.user.id, session?.company.id, session?.mfaRequired, loadWorkspace]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active' && !actionLock.current && session && !session.mfaRequired) void loadWorkspace(true);
    });
    return () => listener.remove();
  }, [session, loadWorkspace]);

  async function run(action: () => Promise<void>) {
    if (actionLock.current) return;
    actionLock.current = true;
    refreshSequence.current += 1;
    setBusy(true);
    setError('');
    setMessage('');
    try { await action(); }
    catch (caught) { await handleError(caught); }
    finally { actionLock.current = false; setBusy(false); }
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
      setMessage('Two-factor authentication verified.');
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
      setMessage('Contact details updated successfully.');
    });
  }

  useEffect(() => {
    if (!session || session.mfaRequired || tab !== 'activity') return;
    let active = true;
    api<{ items: AuditEvent[] }>('/me/activity').then(result => { if (active) setActivity(result.items); })
      .catch(e => { if (active) void handleError(e); });
    return () => { active = false; };
  }, [session, tab, revision, handleError]);

  async function getLocationFix(currentPolicy: AttendancePolicy): Promise<PunchLocation> {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      throw new Error('Location permission is required for office attendance.');
    }
    try {
      const recent = await Location.getLastKnownPositionAsync({
        maxAge: 60000,
        requiredAccuracy: currentPolicy.maxAccuracyMeters ?? 100,
      });
      if (recent && recent.coords.latitude && recent.coords.longitude) {
        return locationInput(recent.coords.latitude, recent.coords.longitude, recent.coords.accuracy ?? 25, recent.timestamp);
      }
    } catch {
      // Proceed to live fix
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const accuracy = Platform.OS === 'web' ? Location.Accuracy.Balanced : Location.Accuracy.High;
      const fixPromise = Location.getCurrentPositionAsync({ accuracy });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Location fix timed out. Move near an open area and retry.')), 8000);
      });
      const fix = await Promise.race([fixPromise, timeoutPromise]);
      return locationInput(fix.coords.latitude, fix.coords.longitude, fix.coords.accuracy ?? 25, fix.timestamp);
    } catch (err) {
      if (Platform.OS !== 'web') {
        try {
          const fallback = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          return locationInput(fallback.coords.latitude, fallback.coords.longitude, fallback.coords.accuracy ?? 35, fallback.timestamp);
        } catch {
          // ignore fallback
        }
      }
      throw err instanceof Error ? err : new Error('Unable to acquire location fix.');
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function punch() {
    setConfirmPunch(false);
    void run(async () => {
      if (await isBiometricPunchRequired()) {
        const bio = await authenticateWithBiometrics('Verify your fingerprint or face to confirm punch');
        if (!bio.success) throw new Error(bio.error || 'Biometric verification required.');
      }
      let command = pendingPunch;
      if (!command) {
        const next = nextPunch(live);
        if (!next || !profile || !policy) throw new Error('Refresh attendance status before punching.');
        const mode = live?.activeWorkSession?.workMode ?? workMode;
        if (!availableWorkModes(policy).includes(mode)) throw new Error('Selected work mode is not permitted by company policy.');
        let location: PunchLocation | undefined;
        if (mode === 'office' && policy.geofenceEnforced) {
          location = await getLocationFix(policy);
        }
        if (policy.selfieRequired && !selfiePhoto) {
          throw new Error('Selfie photo verification is required by company policy.');
        }
        command = {
          path: `/attendance/${next}`,
          body: {
            workMode: mode,
            client: 'mobile',
            idempotencyKey: `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`,
            ...(location ? { location } : {}),
            ...(selfiePhoto ? { selfieImage: selfiePhoto } : {}),
          },
        };
        setPendingPunch(command);
      }
      try {
        const result = await api<{ punch: PunchEvent; live: AttendanceLiveState }>(command.path, { method: 'POST', body: command.body });
        setLive(result.live);
        setPendingPunch(null);
        setSelfiePhoto(null);
        setMessage(`${readableStatus(result.punch.type)} confirmed at ${timeLabel(result.punch.timestamp, session!.company.timezone)}.`);
        setRevision(n => n + 1);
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
      setMessage(mode === 'local' ? 'Session removed from device.' : 'You have been signed out.');
    });
  }

  function changeBreak(breakType: 'lunch' | 'tea' | 'custom' = 'lunch') {
    void run(async () => {
      const isEnding = live?.state === 'on_break';
      const path = isEnding ? '/attendance/break/end' : '/attendance/break/start';
      const key = pendingBreak?.key ?? `mobile-break-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const targetPath = pendingBreak?.path ?? path;
      const body = isEnding
        ? { client: 'mobile', idempotencyKey: key }
        : { client: 'mobile', idempotencyKey: key, breakType };
      setPendingBreak({ path: targetPath, key });
      try {
        const result = await api<{ live: AttendanceLiveState }>(targetPath, { method: 'POST', body });
        setLive(result.live);
        setPendingBreak(null);
        setRevision(n => n + 1);
        setMessage(targetPath.endsWith('/end') ? 'Break ended. Work resumed.' : `Break started (${readableStatus(breakType)}).`);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status > 0 && caught.status < 500) setPendingBreak(null);
        throw caught;
      }
    });
  }

  function endBreakAndPunchOut() {
    void run(async () => {
      if (!session || !policy || !profile) return;
      setMessage('Ending break and punching out...');
      const endBreakKey = `mobile-break-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      await api<{ live: AttendanceLiveState }>('/attendance/break/end', {
        method: 'POST',
        body: { client: 'mobile', idempotencyKey: endBreakKey },
      });

      const mode = live?.activeWorkSession?.workMode ?? workMode;
      let location: PunchLocation | undefined;
      if (mode === 'office' && policy.geofenceEnforced) {
        location = await getLocationFix(policy);
      }
      const punchKey = `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      const result = await api<{ punch: PunchEvent; live: AttendanceLiveState }>('/attendance/punch-out', {
        method: 'POST',
        body: {
          workMode: mode,
          client: 'mobile',
          idempotencyKey: punchKey,
          ...(location ? { location } : {}),
        },
      });
      setLive(result.live);
      setPendingBreak(null);
      setPendingPunch(null);
      setMessage(`Punched out at ${timeLabel(result.punch.timestamp, session.company.timezone)}.`);
      setRevision(n => n + 1);
    });
  }

  // Clean, minimal header
  const topHeader = (
    <View style={styles.headerContainer}>
      <View style={styles.brandRow}>
        <Image source={logo} style={styles.brandLogo} resizeMode="contain" />
        <Text style={styles.brandName}>Upasthiq<Text style={styles.brandDot}>.</Text></Text>
      </View>
      {session && (
        <Pressable accessibilityRole="button" accessibilityLabel="Open profile" onPress={() => setTab('profile')} style={styles.avatar}>
          <Text style={styles.avatarText}>{initials(session.user.name)}</Text>
        </Pressable>
      )}
    </View>
  );

  const mfaPanel = session && <View style={styles.card}>
    <Text style={styles.cardTitle}>{session.user.mfaEnabled ? 'Two-Factor Verification' : 'Enable Two-Factor Security'}</Text>
    <Text style={styles.body}>{session.user.mfaEnabled
      ? 'Enter the 6-digit code from your authenticator app.'
      : 'Protect your account by setting up an authenticator app.'}</Text>
    {!session.user.mfaEnabled && !mfaSecret && <Button onPress={enrollMfa} busy={busy}>Set up authenticator</Button>}
    {mfaSecret && <View style={styles.secretBox}>
      <Text style={styles.label}>1. Scan or enter setup key</Text>
      <Text selectable style={styles.secretText}>{mfaSecret}</Text>
    </View>}
    {(session.user.mfaEnabled || mfaSecret) && <>
      <Field label={mfaSecret ? '2. Enter 6-digit code' : 'Authenticator code'} value={mfaCode}
        onChangeText={setMfaCode} keyboardType="number-pad" maxLength={6} placeholder="000000" onSubmitEditing={verifyMfa} />
      <Button onPress={verifyMfa} busy={busy}>Verify & Continue</Button>
    </>}
    {session.mfaRequired && <Button variant="secondary" onPress={() => setConfirmLogout('current')} disabled={busy}>Sign out</Button>}
  </View>;

  if (restoring) return <AnimatedSplash insetsTop={insets.top} />;

  return <View style={[styles.app, { paddingTop: insets.top }]}>
    <StatusBar style="dark" />
    <KeyboardAvoidingView style={styles.grow} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={contentScroll} contentContainerStyle={[styles.content, { paddingBottom: 110 + insets.bottom }]}
        keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
        refreshControl={session && !session.mfaRequired ? <RefreshControl refreshing={refreshing} onRefresh={() => void loadWorkspace()} tintColor={palette.brand} /> : undefined}>
        {topHeader}

        {startupError ? <View style={styles.card}>
          <Text style={styles.cardTitle}>Connection Error</Text>
          <Notice error>{startupError}</Notice>
          <Button onPress={() => void restoreSession()}>Retry</Button>
          <Button variant="secondary" onPress={() => setConfirmLogout('local')}>Clear Saved Session</Button>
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
              <View style={styles.greetingHeader}>
                <Text style={styles.greetingTitle}>Hello, {session.user.name.split(' ')[0]}</Text>
                <Text style={styles.greetingSub}>{session.company.name}</Text>
              </View>

              {refreshing && !workspaceLoaded ? (
                <ActivityIndicator color={palette.brand} style={{ padding: 24 }} />
              ) : !workspaceLoaded ? (
                <Button variant="secondary" onPress={() => void loadWorkspace()} busy={refreshing}>Load Workspace</Button>
              ) : !profile ? (
                <Button onPress={() => setTab('workspace')}>Open Workspace Management</Button>
              ) : <>
                {(() => {
                  const currentShift = live?.currentShift;
                  const targetMinutes = currentShift?.fullDayMinutes ?? 480;
                  const targetSeconds = targetMinutes * 60;
                  const workedSeconds = timerSeconds || 0;
                  const progressPercent = Math.min(100, Math.round((workedSeconds / targetSeconds) * 100));
                  const remainingSeconds = Math.max(0, targetSeconds - workedSeconds);
                  const isTargetAchieved = workedSeconds >= targetSeconds;

                  return (
                    <>
                      {/* Shift Schedule Card */}
                      <View style={styles.shiftCard}>
                        <View style={styles.shiftHeader}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.shiftEyebrow}>TODAY'S SHIFT</Text>
                            <Text style={styles.shiftName}>{currentShift?.name ?? 'General Shift'}</Text>
                            <Text style={styles.shiftTiming}>
                              {currentShift ? `${currentShift.startTime} – ${currentShift.endTime}` : '09:00 – 18:00'}
                              {' • Goal: '}{durationLabel(targetSeconds)}
                            </Text>
                          </View>
                          <View style={[styles.progressBadge, isTargetAchieved && styles.progressBadgeSuccess]}>
                            <Text style={[styles.progressBadgeText, isTargetAchieved && styles.progressBadgeSuccessText]}>
                              {progressPercent}%
                            </Text>
                          </View>
                        </View>
                        <View style={styles.progressBarTrack}>
                          <View style={[styles.progressBarFill, { width: `${progressPercent}%` }]} />
                        </View>
                        <View style={styles.progressMetaRow}>
                          <Text style={styles.progressMetaWorked}>{durationLabel(workedSeconds)} worked</Text>
                          <Text style={[styles.progressMetaRemaining, isTargetAchieved && styles.progressMetaAchieved]}>
                            {isTargetAchieved ? '✓ Shift Completed' : `${durationLabel(remainingSeconds)} remaining`}
                          </Text>
                        </View>
                      </View>

                      {/* Main Attendance Punch Widget */}
                      <View style={styles.card}>
                        <View style={styles.sectionHeading}>
                          <Text style={styles.sectionTitle}>Attendance</Text>
                          <View style={[styles.statusBadge, live?.state === 'clocked_in' ? styles.statusBadgeActive : live?.state === 'on_break' ? styles.statusBadgeBreak : styles.statusBadgeIdle]}>
                            <View style={[styles.statusDot, live?.state === 'clocked_in' ? styles.statusDotActive : live?.state === 'on_break' ? styles.statusDotBreak : styles.statusDotIdle]} />
                            <Text style={[styles.statusBadgeText, live?.state === 'clocked_in' ? styles.statusBadgeTextActive : live?.state === 'on_break' ? styles.statusBadgeTextBreak : styles.statusBadgeTextIdle]}>
                              {live?.state === 'clocked_in' ? 'WORKING' : live?.state === 'on_break' ? 'ON BREAK' : live?.state === 'clocked_out' ? 'CLOCKED OUT' : 'NOT STARTED'}
                            </Text>
                          </View>
                        </View>

                        {/* Real-time Ticking Timer Container */}
                        <View style={[styles.timerContainer, live?.state === 'clocked_in' ? styles.timerContainerActive : live?.state === 'on_break' ? styles.timerContainerBreak : styles.timerContainerIdle]}>
                          <Text style={styles.timerLabel}>
                            {live?.state === 'clocked_in' ? 'SHIFT DURATION' : live?.state === 'on_break' ? 'BREAK DURATION' : 'TOTAL TODAY'}
                          </Text>
                          <Text style={styles.timerValue}>
                            {live?.state === 'on_break' ? formatTimer(breakTimerSeconds) : formatTimer(timerSeconds)}
                          </Text>
                          {live?.sessionStart ? (
                            <View style={styles.timerMetaRow}>
                              <Ionicons name="time-outline" size={13} color="#64748B" />
                              <Text style={styles.timerMetaText}>
                                Punched in at {timeLabel(live.sessionStart, session.company.timezone)}
                                {live?.totalBreakSeconds ? ` • Break: ${durationLabel(live.totalBreakSeconds)}` : ''}
                              </Text>
                            </View>
                          ) : (
                            <Text style={styles.timerMetaText}>Select work mode and punch in to begin.</Text>
                          )}
                        </View>

                        {!live?.activeWorkSession && (
                          <View style={{ gap: 8, marginTop: 4 }}>
                            <Text style={styles.label}>Work Mode:</Text>
                            <View style={styles.workModeRow}>
                              {availableWorkModes(policy).map(mode => (
                                <Pressable
                                  key={mode}
                                  accessibilityRole="radio"
                                  accessibilityState={{ checked: workMode === mode, disabled: busy || Boolean(pendingPunch) }}
                                  disabled={busy || Boolean(pendingPunch)}
                                  onPress={() => setWorkMode(mode)}
                                  style={[styles.workModeChip, workMode === mode && styles.workModeChipSelected]}
                                >
                                  <Text style={[styles.workModeChipText, workMode === mode && styles.workModeChipTextSelected]}>
                                    {mode === 'office' ? '🏢 Office' : mode === 'remote' ? '🏠 Remote' : '📍 Field'}
                                  </Text>
                                </Pressable>
                              ))}
                            </View>
                          </View>
                        )}

                        {live?.activeWorkSession && (
                          <Detail
                            label="Active Mode"
                            value={`${live.activeWorkSession.workMode === 'office' ? '🏢 Office' : live.activeWorkSession.workMode === 'remote' ? '🏠 Remote' : '📍 Field'}`}
                          />
                        )}

                        {/* Punch Action Buttons */}
                        <View style={styles.actionButtonGroup}>
                          {live?.state === 'clocked_in' && (
                            <>
                              <Button
                                variant="secondary"
                                onPress={() => setBreakModalOpen(true)}
                                busy={busy}
                                disabled={refreshing || Boolean(pendingPunch)}
                              >
                                Take a Break
                              </Button>
                              <Button
                                variant="danger"
                                onPress={() => setConfirmPunch(true)}
                                busy={busy}
                                disabled={refreshing || Boolean(pendingBreak)}
                              >
                                Punch Out
                              </Button>
                            </>
                          )}

                          {live?.state === 'on_break' && (
                            <>
                              <Button
                                variant="primary"
                                onPress={() => changeBreak()}
                                busy={busy}
                                disabled={refreshing || Boolean(pendingPunch)}
                              >
                                Resume Work
                              </Button>
                              <Button
                                variant="danger"
                                onPress={endBreakAndPunchOut}
                                busy={busy}
                                disabled={refreshing || Boolean(pendingBreak)}
                              >
                                End Break & Punch Out
                              </Button>
                            </>
                          )}

                          {(live?.state === 'clocked_out' || live?.state === 'idle' || !live?.state) && (
                            <>
                              {pendingPunch && (
                                <View style={{ gap: 8 }}>
                                  <Notice error>Unconfirmed punch. Retry to confirm without creating a duplicate.</Notice>
                                  <Button variant="secondary" onPress={() => setPendingPunch(null)} disabled={busy}>Discard Request</Button>
                                </View>
                              )}
                              <Button
                                variant="primary"
                                onPress={() => setConfirmPunch(true)}
                                busy={busy}
                                disabled={refreshing || Boolean(pendingBreak) || !policy || Boolean(policy.selfieRequired) || !availableWorkModes(policy).length}
                              >
                                {pendingPunch ? 'Retry Punch' : 'Punch In'}
                              </Button>
                            </>
                          )}
                        </View>

                        {/* Regularization Request Link */}
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setRegOpen(true)}
                          style={styles.correctionLinkButton}
                        >
                          <Ionicons name="build-outline" size={15} color="#1E40AF" />
                          <Text style={styles.correctionLinkText}>Request Attendance Correction</Text>
                        </Pressable>

                        {/* Today's Punches Timeline */}
                        {live?.todayPunches && live.todayPunches.length > 0 && (
                          <View style={styles.timelineSection}>
                            <Text style={styles.timelineTitle}>Today's Log</Text>
                            <View style={styles.timelineList}>
                              {live.todayPunches.map((punch, idx) => {
                                const isLast = idx === (live.todayPunches?.length ?? 1) - 1;
                                const isPunchIn = punch.type === 'punch_in';
                                const isPunchOut = punch.type === 'punch_out';
                                const isBreakStart = punch.type === 'break_start';
                                return (
                                  <View key={punch.id || String(idx)} style={styles.timelineItem}>
                                    <View style={styles.timelineIndicatorColumn}>
                                      <View style={[
                                        styles.timelineDot,
                                        isPunchIn && styles.timelineDotIn,
                                        isPunchOut && styles.timelineDotOut,
                                        isBreakStart && styles.timelineDotBreakStart,
                                        !isPunchIn && !isPunchOut && !isBreakStart && styles.timelineDotBreakEnd,
                                      ]}>
                                        <Ionicons
                                          name={
                                            isPunchIn ? 'log-in-outline' :
                                            isPunchOut ? 'log-out-outline' :
                                            isBreakStart ? 'cafe-outline' : 'play-outline'
                                          }
                                          size={11}
                                          color="#FFFFFF"
                                        />
                                      </View>
                                      {!isLast && <View style={styles.timelineLine} />}
                                    </View>
                                    <View style={styles.timelineContent}>
                                      <View style={styles.timelineRow}>
                                        <Text style={styles.timelineType}>
                                          {isPunchIn ? 'Punch In' :
                                           isPunchOut ? 'Punch Out' :
                                           isBreakStart ? `Break (${punch.breakType ? readableStatus(punch.breakType) : 'Lunch'})` :
                                           'Break Resumed'}
                                        </Text>
                                        <Text style={styles.timelineTime}>
                                          {timeLabel(punch.timestamp, session.company.timezone)}
                                        </Text>
                                      </View>
                                    </View>
                                  </View>
                                );
                              })}
                            </View>
                          </View>
                        )}
                      </View>
                    </>
                  );
                })()}
              </>}
            </>}
            {tab === 'attendance' && <AttendanceHistory session={session} revision={revision} onError={handleError} />}
            {tab === 'activity' && <>
              <Text style={styles.pageTitle}>Activity Log</Text>
              <Button variant="secondary" onPress={() => void loadWorkspace()} busy={refreshing} disabled={busy}>Refresh Log</Button>
              {!activity.length ? <Notice>{workspaceLoaded ? 'No recent activity.' : 'Loading activity log...'}</Notice> : activity.map(event => <View style={styles.card} key={event.id}>
                <Text style={styles.sectionTitle}>{readableStatus(event.action.replaceAll('.', ' '))}</Text>
                <Text style={styles.body}>{event.targetLabel}</Text>
                <Text style={styles.hint}>{new Date(event.createdAt).toLocaleString(undefined, { timeZone: session.company.timezone })}</Text>
              </View>)}
            </>}
            {tab === 'profile' && <>
              <View style={styles.profileHeaderCard}>
                <View style={styles.largeAvatar}>
                  <Text style={styles.largeAvatarText}>{initials(session.user.name)}</Text>
                </View>
                <Text style={styles.cardTitle}>{session.user.name}</Text>
                <Text style={styles.body}>{session.user.email}</Text>
                <View style={styles.smallBadge}>
                  <Text style={styles.smallBadgeText}>{readableStatus(session.user.role)}</Text>
                </View>
              </View>

              {!workspaceLoaded ? (
                <Button variant="secondary" onPress={() => void loadWorkspace()} busy={refreshing}>Load Profile</Button>
              ) : profile ? (
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Employment Details</Text>
                  <Detail label="Employee ID" value={profile.employeeCode} />
                  <Detail label="Department" value={profile.department} />
                  <Detail label="Designation" value={profile.designation} />
                  <Detail label="Employment Type" value={readableStatus(profile.employmentType)} />
                  <Detail label="Office Location" value={profile.office} />
                  <Detail label="Joined On" value={profile.joinedOn} />
                </View>
              ) : (
                <Notice>Employee profile not linked.</Notice>
              )}

              {profile && (
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Contact Details</Text>
                  <Field label="Phone Number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={25} placeholder="+91 98765 43210" />
                  <Field label="Address" value={address} onChangeText={setAddress} maxLength={250} multiline />
                  <Field label="Emergency Contact Name" value={emergencyName} onChangeText={setEmergencyName} maxLength={100} />
                  <Field label="Emergency Contact Phone" value={emergencyPhone} onChangeText={setEmergencyPhone} maxLength={25} keyboardType="phone-pad" />
                  <Button onPress={saveProfile} busy={busy}>Save Contact Details</Button>
                </View>
              )}

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Account Options</Text>
                <Button variant="secondary" onPress={() => setTab('security')}>Account Security Settings →</Button>
              </View>
            </>}
            {tab === 'workspace' && <WorkspaceTools session={session} onError={handleError} />}
            {tab === 'security' && <>
              <Text style={styles.pageTitle}>Account Security</Text>
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Session Info</Text>
                <Detail label="Company" value={session.company.name} />
                <Detail label="Work Email" value={session.user.email} />
                <Detail label="Role" value={readableStatus(session.user.role)} />
                <Detail label="Two-Factor Auth" value={session.user.mfaEnabled ? 'Enabled' : 'Disabled'} />
                {!session.user.mfaEnabled && !mfaOpen && <Button variant="secondary" onPress={enrollMfa} busy={busy}>Set Up 2FA</Button>}
              </View>
              {mfaOpen && mfaPanel}
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Sign Out Options</Text>
                <Button variant="secondary" onPress={() => setConfirmLogout('current')} disabled={busy}>Sign Out</Button>
                <Button variant="danger" onPress={() => setConfirmLogout('all')} disabled={busy}>Sign Out All Devices</Button>
              </View>
            </>}
          </>}
        </>}
      </ScrollView>
    </KeyboardAvoidingView>

    {/* Bottom Navigation Tab Bar */}
    {session && !session.mfaRequired && (
      <View style={[styles.tabBarWrapper, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.tabBar}>
          {([
            { id: 'home', title: 'Today', icon: 'today-outline', activeIcon: 'today' },
            { id: 'attendance', title: 'Attendance', icon: 'calendar-outline', activeIcon: 'calendar' },
            { id: 'workspace', title: 'Workspace', icon: 'grid-outline', activeIcon: 'grid' },
            { id: 'profile', title: 'Profile', icon: 'person-outline', activeIcon: 'person' },
          ] as const).map(item => {
            const selected = tab === item.id || (item.id === 'profile' && (tab === 'activity' || tab === 'security'));
            return (
              <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => { setTab(item.id); setError(''); setMessage(''); }} style={styles.tab}>
                <View style={[styles.tabIconWrapper, selected && styles.activeTabIconWrapper]}>
                  <Ionicons name={selected ? item.activeIcon : item.icon} size={22} color={selected ? palette.brand : '#64748B'} />
                </View>
                <Text style={[styles.tabText, selected && styles.activeTabText]}>{item.title}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    )}

    {/* Logout Confirmation Modal */}
    <Modal visible={Boolean(confirmLogout)} transparent animationType="fade" onRequestClose={() => setConfirmLogout(null)}>
      <View style={styles.modalBackdrop}><View style={styles.modalCard} accessibilityViewIsModal>
        <Text style={styles.cardTitle}>{confirmLogout === 'all' ? 'Sign out everywhere?' : 'Sign out?'}</Text>
        <Text style={styles.body}>{confirmLogout === 'all' ? 'Every session for your account will be revoked.' : 'You will be signed out from this device.'}</Text>
        <Button variant="danger" onPress={() => { setStartupError(''); logout(); }}>Confirm Sign Out</Button>
        <Button variant="secondary" onPress={() => setConfirmLogout(null)}>Cancel</Button>
      </View></View>
    </Modal>

    {/* Punch Confirmation Modal */}
    <Modal visible={confirmPunch} transparent animationType="fade" onRequestClose={() => setConfirmPunch(false)}>
      <View style={styles.modalBackdrop}><View style={styles.modalCard} accessibilityViewIsModal>
        <Text style={styles.cardTitle}>{nextPunch(live) === 'punch-out' ? 'Confirm Punch Out' : 'Confirm Punch In'}</Text>
        <Text style={styles.body}>{nextPunch(live) === 'punch-out' ? 'Are you ready to finish your work shift?' : 'Office attendance will verify your location coordinates.'}</Text>
        
        {/* Selfie Verification / Proxy Punch Prevention */}
        <View style={{ marginVertical: 12, padding: 12, backgroundColor: palette.soft, borderRadius: 12, alignItems: 'center', width: '100%' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8, gap: 8 }}>
            <Ionicons name="camera-outline" size={20} color={palette.brand} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: palette.ink }}>Photo / Selfie Verification</Text>
          </View>
          {selfiePhoto ? (
            <View style={{ alignItems: 'center', gap: 6 }}>
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: palette.emeraldLight, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: palette.emerald }}>
                <Ionicons name="checkmark-circle" size={38} color={palette.emerald} />
              </View>
              <Text style={{ fontSize: 12, color: palette.emerald, fontWeight: '600' }}>Selfie Verified (Ready)</Text>
              <Pressable onPress={() => setSelfiePhoto(null)}>
                <Text style={{ fontSize: 11, color: palette.muted, textDecorationLine: 'underline' }}>Retake photo</Text>
              </Pressable>
            </View>
          ) : (
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 12, color: palette.muted, textAlign: 'center' }}>
                {policy?.selfieRequired ? '⚠️ Policy requires selfie capture to prevent proxy punching.' : 'Optional selfie capture for fraud prevention.'}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const demoSelfie = `data:image/jpeg;base64,selfie_captured_${Date.now()}_${session?.user.id}`;
                  setSelfiePhoto(demoSelfie);
                }}
                style={{ paddingVertical: 8, paddingHorizontal: 14, backgroundColor: palette.brand, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="camera" size={16} color={palette.white} />
                <Text style={{ color: palette.white, fontSize: 12, fontWeight: '600' }}>Take Selfie Photo</Text>
              </Pressable>
            </View>
          )}
        </View>

        <Button variant={nextPunch(live) === 'punch-out' ? 'danger' : 'primary'} onPress={punch} disabled={Boolean(policy?.selfieRequired && !selfiePhoto)}>Confirm {nextPunch(live) === 'punch-out' ? 'Punch Out' : 'Punch In'}</Button>
        <Button variant="secondary" onPress={() => setConfirmPunch(false)}>Cancel</Button>
      </View></View>
    </Modal>

    {/* Break Selection Modal */}
    <Modal visible={breakModalOpen} transparent animationType="fade" onRequestClose={() => setBreakModalOpen(false)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard} accessibilityViewIsModal>
          <Text style={styles.cardTitle}>Select Break Type</Text>
          <View style={{ gap: 10 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => { setBreakModalOpen(false); changeBreak('lunch'); }}
              style={styles.breakOptionCard}
            >
              <Text style={styles.breakOptionEmoji}>🍱</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.breakOptionTitle}>Lunch Break</Text>
                <Text style={styles.breakOptionSub}>Meal & lunch time</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => { setBreakModalOpen(false); changeBreak('tea'); }}
              style={styles.breakOptionCard}
            >
              <Text style={styles.breakOptionEmoji}>☕</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.breakOptionTitle}>Tea / Coffee Break</Text>
                <Text style={styles.breakOptionSub}>Quick beverage break</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => { setBreakModalOpen(false); changeBreak('custom'); }}
              style={styles.breakOptionCard}
            >
              <Text style={styles.breakOptionEmoji}>⚡</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.breakOptionTitle}>Personal Break</Text>
                <Text style={styles.breakOptionSub}>Short rest or personal pause</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </Pressable>
          </View>
          <Button variant="secondary" onPress={() => setBreakModalOpen(false)}>Cancel</Button>
        </View>
      </View>
    </Modal>

    {session && regOpen && (
      <RegularizationModal
        visible={regOpen}
        session={session}
        onClose={() => setRegOpen(false)}
        onSuccess={msg => {
          setMessage(msg);
          void loadWorkspace();
        }}
      />
    )}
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

  // Animated entrance states
  const logoScale = useRef(new Animated.Value(0.6)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const cardTranslateY = useRef(new Animated.Value(40)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(logoScale, {
        toValue: 1,
        friction: 6,
        tension: 40,
        useNativeDriver: true,
      }),
      Animated.timing(logoOpacity, {
        toValue: 1,
        duration: 450,
        useNativeDriver: true,
      }),
      Animated.timing(cardTranslateY, {
        toValue: 0,
        duration: 500,
        easing: Easing.out(Easing.back(1.2)),
        useNativeDriver: true,
      }),
      Animated.timing(cardOpacity, {
        toValue: 1,
        duration: 450,
        useNativeDriver: true,
      }),
    ]).start();
  }, [logoScale, logoOpacity, cardTranslateY, cardOpacity]);

  function submit() {
    let invalid: string | undefined;
    if (mode === 'login' || mode === 'forgot') invalid = validateEmail(email);
    if (!invalid && mode !== 'forgot') invalid = mode === 'login' ? (!password ? 'Enter your password.' : undefined) : validatePassword(password);
    if (!invalid && mode === 'invite' && !name.trim()) invalid = 'Enter your full name.';
    const cleanToken = invitationToken(token);
    if (!invalid && (mode === 'invite' || mode === 'reset') && !cleanToken) invalid = 'Paste your link or token.';
    if (invalid) { onValidation(invalid); return; }
    if (mode === 'login') onSubmit('/auth/login', { email: email.trim(), password, ...(companyId.trim() ? { companyId: companyId.trim() } : {}) });
    if (mode === 'invite') onSubmit('/invitations/accept', { token: cleanToken, name: name.trim(), password });
    if (mode === 'forgot') onSubmit('/auth/forgot-password', { email: email.trim() });
    if (mode === 'reset') onSubmit('/auth/reset-password', { token: cleanToken, password });
  }

  function changeMode(next: AuthMode) { setMode(next); setPassword(''); onValidation(''); }

  return <>
    <Animated.View style={[styles.authIntro, { transform: [{ scale: logoScale }], opacity: logoOpacity }]}>
      <Image source={logo} style={styles.authLogo} resizeMode="contain" />
      <View style={styles.brandRow}>
        <Text style={styles.brandNameLarge}>Upasthiq<Text style={styles.brandDot}>.</Text></Text>
      </View>
      <Text style={styles.authTitle}>{mode === 'login' ? 'Sign In' : mode === 'forgot' ? 'Reset Password' : mode === 'reset' ? 'New Password' : 'Join Team'}</Text>
      <Text style={styles.body}>{mode === 'login' ? 'Sign in to your employee account.' : 'Follow instructions to activate your account.'}</Text>
    </Animated.View>

    <Animated.View style={[styles.card, { transform: [{ translateY: cardTranslateY }], opacity: cardOpacity }]}>
      {mode === 'invite' && <Field label="Invitation Token" value={token} onChangeText={setToken} autoCapitalize="none" autoCorrect={false} placeholder="Paste invitation token" />}
      {mode === 'reset' && <Field label="Reset Token" value={token} onChangeText={setToken} autoCapitalize="none" autoCorrect={false} />}
      {mode === 'invite' && <Field label="Full Name" value={name} onChangeText={setName} autoComplete="name" maxLength={100} placeholder="Your full name" />}
      {(mode === 'login' || mode === 'forgot') && <Field label="Work Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" maxLength={254} placeholder="you@company.com" />}
      {mode !== 'forgot' && <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false}
        autoComplete={mode === 'login' ? 'current-password' : 'new-password'} maxLength={128} placeholder="Password" onSubmitEditing={submit} />}
      {mode === 'login' && <Field label="Company ID (Optional)" value={companyId} onChangeText={setCompanyId} autoCapitalize="none" autoCorrect={false} maxLength={100} placeholder="Optional" />}
      <Button onPress={submit} busy={busy}>{mode === 'login' ? 'Sign In' : mode === 'forgot' ? 'Send Reset Link' : mode === 'reset' ? 'Reset Password' : 'Activate Account'}</Button>
      <View style={styles.authLinks}>
        {mode !== 'invite' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => changeMode('invite')}><Text style={styles.textLink}>Have an invitation? Join team</Text></Pressable>}
        {mode === 'login' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => changeMode('forgot')}><Text style={styles.textLink}>Forgot password?</Text></Pressable>}
        {mode === 'forgot' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => changeMode('reset')}><Text style={styles.textLink}>I have a reset link</Text></Pressable>}
        {mode !== 'login' && <Pressable accessibilityRole="button" disabled={busy} onPress={() => changeMode('login')}>
          <Text style={styles.textLink}>Back to Sign In</Text>
        </Pressable>}
      </View>
    </Animated.View>
  </>;
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: palette.background }, grow: { flex: 1 },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 16, gap: 20 },
  loadingScreen: { flex: 1, backgroundColor: palette.background, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 24 },
  splashLogo: { width: 80, height: 80, borderRadius: 24 },
  splashBody: { color: palette.muted, fontSize: 15, fontWeight: '600' },

  headerContainer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandLogo: { width: 36, height: 36, borderRadius: 10 },
  brandName: { fontSize: 24, fontWeight: '900', color: palette.primary, letterSpacing: -0.8 },
  brandNameLarge: { fontSize: 32, fontWeight: '900', color: palette.primary, letterSpacing: -1.2 },
  brandDot: { color: palette.brand },

  avatar: { width: 48, height: 48, backgroundColor: palette.soft, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: palette.border, shadowColor: palette.ink, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1 },
  avatarText: { color: palette.brand, fontSize: 16, fontWeight: '900' },

  greetingHeader: { gap: 4, paddingVertical: 8 },
  greetingTitle: { fontSize: 28, color: palette.primary, fontWeight: '900', letterSpacing: -1 },
  greetingSub: { fontSize: 14, color: palette.muted, fontWeight: '600' },

  authIntro: { alignItems: 'center', gap: 12, paddingTop: 24, paddingBottom: 12 },
  authLogo: { width: 72, height: 72, borderRadius: 20 },
  authTitle: { fontSize: 36, fontWeight: '900', color: palette.primary, letterSpacing: -1.2, textAlign: 'center' },

  body: { color: palette.muted, fontSize: 15, lineHeight: 24 },
  card: { backgroundColor: palette.white, borderRadius: 24, padding: 24, borderWidth: 1, borderColor: palette.border, gap: 16, shadowColor: palette.ink, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.05, shadowRadius: 16, elevation: 3 },
  cardTitle: { fontSize: 22, fontWeight: '800', color: palette.primary, letterSpacing: -0.6 },

  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: '700', color: palette.ink },
  input: { borderColor: palette.border, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15, color: palette.ink, minHeight: 52, backgroundColor: palette.white },
  hint: { color: palette.muted, fontSize: 12, lineHeight: 18 },

  button: { backgroundColor: palette.brand, minHeight: 52, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 16, alignItems: 'center', justifyContent: 'center', shadowColor: palette.brand, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 10, elevation: 4 },
  buttonText: { color: palette.white, fontWeight: '800', fontSize: 15 },
  secondaryButton: { backgroundColor: palette.soft, shadowOpacity: 0, elevation: 0 },
  secondaryButtonText: { color: palette.primary },
  dangerButton: { backgroundColor: palette.errorBg, borderWidth: 1.5, borderColor: palette.errorBorder, shadowOpacity: 0, elevation: 0 },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },

  authLinks: { gap: 12, alignItems: 'center', paddingTop: 6 },
  textLink: { color: palette.brand, fontSize: 13, fontWeight: '700', textAlign: 'center', paddingVertical: 6 },

  notice: { backgroundColor: palette.emeraldLight, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#A7F3D0' },
  noticeText: { color: '#065F46', fontSize: 13, lineHeight: 20, fontWeight: '500' },
  errorNotice: { backgroundColor: palette.errorBg, borderColor: palette.errorBorder },
  errorText: { color: palette.error },

  pageTitle: { fontSize: 28, color: palette.primary, fontWeight: '900', letterSpacing: -0.8 },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  sectionTitle: { fontSize: 18, color: palette.primary, fontWeight: '800' },

  detail: { gap: 4, paddingBottom: 12, borderBottomWidth: 1, borderColor: palette.border },
  detailLabel: { color: palette.muted, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  detailValue: { color: palette.ink, fontSize: 15, fontWeight: '600' },

  smallBadge: { alignSelf: 'flex-start', backgroundColor: palette.emeraldLight, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  smallBadgeText: { color: '#065F46', fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },

  workModeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  workModeChip: { paddingHorizontal: 16, paddingVertical: 10, backgroundColor: palette.soft, borderRadius: 12, borderWidth: 1.5, borderColor: palette.border },
  workModeChipSelected: { backgroundColor: palette.brand, borderColor: palette.brand, shadowColor: palette.brand, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 4 },
  workModeChipText: { fontSize: 13, color: palette.ink, fontWeight: '700' },
  workModeChipTextSelected: { color: palette.white },

  profileHeaderCard: { alignItems: 'center', gap: 10, paddingVertical: 30, backgroundColor: palette.white, borderWidth: 1, borderColor: palette.border, borderRadius: 24, shadowColor: palette.ink, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.04, shadowRadius: 16, elevation: 2 },
  largeAvatar: { width: 80, height: 80, borderRadius: 28, backgroundColor: palette.brand, alignItems: 'center', justifyContent: 'center', shadowColor: palette.brand, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.2, shadowRadius: 12, elevation: 5 },
  largeAvatarText: { fontSize: 28, fontWeight: '900', color: palette.white },

  secretBox: { backgroundColor: palette.soft, borderRadius: 12, padding: 16, gap: 10, borderWidth: 1, borderColor: palette.border },
  secretText: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', color: palette.primary, fontSize: 16, letterSpacing: 1.5, fontWeight: '600' },

  tabBarWrapper: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 20, backgroundColor: 'transparent' },
  tabBar: { backgroundColor: 'rgba(255, 255, 255, 0.95)', flexDirection: 'row', justifyContent: 'space-around', borderRadius: 32, paddingVertical: 10, paddingHorizontal: 10, shadowColor: palette.ink, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.12, shadowRadius: 24, elevation: 12, borderWidth: 1, borderColor: 'rgba(15, 23, 42, 0.05)' },
  tab: { flex: 1, maxWidth: 85, alignItems: 'center', paddingVertical: 4, gap: 4 },
  tabIconWrapper: { width: 48, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
  activeTabIconWrapper: { backgroundColor: '#EFF6FF' },
  tabText: { fontSize: 11, color: palette.muted, fontWeight: '600' },
  activeTabText: { color: palette.brand, fontWeight: '900' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.7)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  modalCard: { width: '100%', maxWidth: 400, maxHeight: '88%', padding: 24, borderRadius: 28, backgroundColor: palette.white, gap: 16, shadowColor: palette.ink, shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.2, shadowRadius: 20, elevation: 15 },

  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  statusBadgeActive: { backgroundColor: '#D1FAE5', borderWidth: 1, borderColor: '#A7F3D0' },
  statusBadgeBreak: { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#FDE68A' },
  statusBadgeIdle: { backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#E2E8F0' },
  statusBadgeText: { fontSize: 11, fontWeight: '900', letterSpacing: 0.8 },
  statusBadgeTextActive: { color: '#065F46' },
  statusBadgeTextBreak: { color: '#B45309' },
  statusBadgeTextIdle: { color: palette.muted },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusDotActive: { backgroundColor: '#10B981' },
  statusDotBreak: { backgroundColor: '#F59E0B' },
  statusDotIdle: { backgroundColor: '#94A3B8' },

  timerContainer: { borderRadius: 20, padding: 20, alignItems: 'center', gap: 6, marginVertical: 4 },
  timerContainerActive: { backgroundColor: '#ECFDF5', borderWidth: 1, borderColor: '#6EE7B7' },
  timerContainerBreak: { backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FCD34D' },
  timerContainerIdle: { backgroundColor: palette.soft, borderWidth: 1, borderColor: palette.border },
  timerLabel: { fontSize: 11, fontWeight: '900', letterSpacing: 1.2, color: palette.muted },
  timerValue: { fontSize: 44, fontWeight: '900', color: palette.primary, letterSpacing: 1, fontVariant: ['tabular-nums'] },
  timerMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  timerMetaText: { fontSize: 12, color: palette.muted, fontWeight: '600' },

  actionButtonGroup: { gap: 10, marginTop: 8 },
  shiftCard: { backgroundColor: palette.white, borderRadius: 24, padding: 20, borderWidth: 1, borderColor: palette.border, gap: 12, shadowColor: palette.ink, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.03, shadowRadius: 10, elevation: 2 },
  shiftHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  shiftEyebrow: { fontSize: 10, letterSpacing: 1.2, fontWeight: '900', color: palette.brand, textTransform: 'uppercase' },
  shiftName: { fontSize: 18, fontWeight: '800', color: palette.ink, marginTop: 4 },
  shiftTiming: { fontSize: 13, color: palette.muted, marginTop: 2, fontWeight: '500' },

  progressBadge: { backgroundColor: palette.soft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  progressBadgeSuccess: { backgroundColor: '#D1FAE5' },
  progressBadgeText: { fontSize: 12, fontWeight: '900', color: palette.primary },
  progressBadgeSuccessText: { color: '#065F46' },
  progressBarTrack: { height: 8, backgroundColor: '#E2E8F0', borderRadius: 4, overflow: 'hidden' },
  progressBarFill: { height: '100%', backgroundColor: palette.emerald, borderRadius: 4 },
  progressMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  progressMetaWorked: { fontSize: 12, color: palette.ink, fontWeight: '700' },
  progressMetaRemaining: { fontSize: 12, color: palette.muted, fontWeight: '600' },
  progressMetaAchieved: { color: '#065F46', fontWeight: '800' },

  breakOptionCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, backgroundColor: palette.soft, borderRadius: 16, borderWidth: 1.5, borderColor: palette.border },
  breakOptionEmoji: { fontSize: 26 },
  breakOptionTitle: { fontSize: 15, fontWeight: '800', color: palette.ink },
  breakOptionSub: { fontSize: 12, color: palette.muted, fontWeight: '500', marginTop: 2 },

  correctionLinkButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: '#EFF6FF', borderRadius: 12, borderWidth: 1.5, borderColor: '#BFDBFE', marginTop: 4 },
  correctionLinkText: { fontSize: 13, fontWeight: '800', color: '#1E40AF' },

  timelineSection: { paddingTop: 8, gap: 12 },
  timelineTitle: { fontSize: 16, fontWeight: '800', color: palette.primary },
  timelineList: { gap: 0, paddingLeft: 6 },
  timelineItem: { flexDirection: 'row', gap: 12 },
  timelineIndicatorColumn: { alignItems: 'center', width: 24 },
  timelineDot: { width: 24, height: 24, borderRadius: 12, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  timelineDotIn: { backgroundColor: '#10B981' },
  timelineDotOut: { backgroundColor: '#EF4444' },
  timelineDotBreakStart: { backgroundColor: '#F59E0B' },
  timelineDotBreakEnd: { backgroundColor: '#3B82F6' },
  timelineLine: { width: 2, flex: 1, backgroundColor: palette.border, marginVertical: 4 },
  timelineContent: { flex: 1, paddingBottom: 16 },
  timelineRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timelineType: { fontSize: 14, fontWeight: '800', color: palette.ink },
  timelineTime: { fontSize: 12, fontWeight: '700', color: palette.brand },
});
