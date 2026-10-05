import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import type { Session } from '@upasthiq/contracts';
import { api, getCached } from './api';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { payslipHtml } from './payslip';
import { LeavesScreen } from './screens/LeavesScreen';
import { PayrollScreen } from './screens/PayrollScreen';
import { PeopleScreen } from './screens/PeopleScreen';
import { HelpdeskScreen } from './screens/HelpdeskScreen';
import { RegularizationScreen } from './screens/RegularizationScreen';
import { HolidaysScreen } from './screens/HolidaysScreen';
import { TaxScreen } from './screens/TaxScreen';
import { AnnouncementsScreen } from './screens/AnnouncementsScreen';
import { AssetsScreen } from './screens/AssetsScreen';
import { actionBody, visibleActions, visibleScreens, type ActionSpec, type Choice, type Row, type ScreenSpec } from './workspace';

function label(key: string) { return key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/^./, c => c.toUpperCase()); }
function display(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.map(display).join('\n');
  if (typeof value === 'object') {
    const row = value as Row;
    if (row.firstName) return [row.firstName, row.lastName, row.employeeCode].filter(Boolean).join(' ');
    if (row.name) return [row.name, row.startTime && `${row.startTime} – ${row.endTime}`].filter(Boolean).join(' · ');
    return Object.entries(row).filter(([k]) => !/id$/i.test(k)).map(([k,v]) => `${label(k)}: ${display(v)}`).join('\n');
  }
  return String(value);
}
function Button({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button, disabled && { opacity: 0.45 }]}><Text style={styles.buttonText}>{title}</Text></Pressable>;
}

const featureGroups = [
  { title: 'Time & leave', icon: 'calendar-outline' as const, ids: ['shifts', 'balances', 'leaves', 'regularizations', 'holidays', 'team-attendance'] },
  { title: 'Pay & documents', icon: 'wallet-outline' as const, ids: ['payslips', 'tax', 'documents', 'payroll', 'tax-review'] },
  { title: 'Stay connected', icon: 'chatbubbles-outline' as const, ids: ['requests', 'announcements', 'helpdesk'] },
  { title: 'Manage company', icon: 'business-outline' as const, ids: ['overview', 'people', 'admins', 'assets', 'company', 'audit'] },
];

export function WorkspaceTools({ session, onError }: { session: Session; onError: (error: unknown) => Promise<void> }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const screen = visibleScreens(session).find(s => s.id === selected);
  if (!screen) return <View style={styles.gap}>
    <Text style={styles.title}>Your workspace</Text>
    <Text style={styles.muted}>Features available to your {session.user.role === 'owner' ? 'Super Admin' : session.user.role} account.</Text>
    <TextInput accessibilityLabel="Find a workspace feature" placeholder="Search leave, payslips, help…" value={search} onChangeText={setSearch} style={styles.input} />
    {featureGroups.map(group => {
      const items = visibleScreens(session).filter(s => group.ids.includes(s.id) && s.title.toLowerCase().includes(search.trim().toLowerCase()));
      if (!items.length) return null;
      return <View key={group.title} style={styles.gap}><Text style={styles.groupTitle}>{group.title}</Text><View style={styles.grid}>
        {items.map(item => <Pressable key={item.id} accessibilityRole="button" onPress={() => setSelected(item.id)} style={({ pressed }) => [styles.feature, pressed && { opacity: 0.65 }]}>
          <View style={styles.featureIcon}><Ionicons name={group.icon} size={24} color="#15803D" /></View><Text style={styles.featureTitle}>{item.title}</Text><Ionicons name="arrow-forward" size={17} color="#64748B" />
        </Pressable>)}
      </View></View>;
    })}
    {!visibleScreens(session).some(s => s.title.toLowerCase().includes(search.trim().toLowerCase())) && <Text style={styles.muted}>No matching feature. Try a different word.</Text>}
  </View>;
  if (selected === 'leaves' || selected === 'balances') {
    return <LeavesScreen session={session} onError={onError} onBack={() => setSelected(null)} />;
  }
  if (selected === 'payslips' || selected === 'payroll') {
    return <PayrollScreen session={session} onError={onError} onBack={() => setSelected(null)} />;
  }
  if (selected === 'people') {
    return <PeopleScreen session={session} onError={onError} onBack={() => setSelected(null)} />;
  }
  if (selected === 'helpdesk') {
    return <HelpdeskScreen session={session} onError={onError} onBack={() => setSelected(null)} />;
  }
  if (selected === 'announcements') {
    return <AnnouncementsScreen session={session} onError={onError} onBack={() => setSelected(null)} />;
  }
  if (selected === 'assets') {
    return <AssetsScreen session={session} onError={onError} onBack={() => setSelected(null)} />;
  }
  if (selected === 'regularizations') {
    return <RegularizationScreen session={session} onError={onError} onBack={() => setSelected(null)} />;
  }
  if (selected === 'tax' || selected === 'tax-review') {
    return <TaxScreen session={session} onError={onError} onBack={() => setSelected(null)} />;
  }
  if (selected === 'holidays') {
    return <HolidaysScreen session={session} onError={onError} onBack={() => setSelected(null)} />;
  }
  return <View style={styles.gap}><Button title="← All workspace features" onPress={() => setSelected(null)} />
    <ResourceScreen key={`${session.company.id}:${session.user.id}:${screen.id}`} screen={screen} session={session} onError={onError} />
  </View>;
}

function ResourceScreen({ screen, session, onError }: { screen: ScreenSpec; session: Session; onError: (e: unknown) => Promise<void> }) {
  const initialCached = getCached<Row>(screen.path);
  const initialItems = initialCached ? (screen.collection ? initialCached[screen.collection] : initialCached.items ?? initialCached) : undefined;

  const [rows, setRows] = useState<Row[]>(() => (Array.isArray(initialItems) ? initialItems as Row[] : initialItems ? [initialItems as Row] : []));
  const [total, setTotal] = useState(() => (typeof initialCached?.total === 'number' ? initialCached.total : Array.isArray(initialItems) ? initialItems.length : 0));
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(!initialCached);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [form, setForm] = useState<{ action: ActionSpec; row?: Row } | null>(null);
  const [thread, setThread] = useState<Row[] | null>(null);
  const [details, setDetails] = useState<Row | null>(null);
  const [exporting, setExporting] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (screen.paged) { params.set('page', String(page)); params.set('limit', '20'); }
    if (screen.search && query) params.set('search', query);
    const targetUrl = `${screen.path}${params.size ? `?${params}` : ''}`;
    const cached = getCached<Row>(targetUrl);
    if (cached) {
      const items = screen.collection ? cached[screen.collection] : cached.items ?? cached;
      setRows(Array.isArray(items) ? items as Row[] : [items as Row]);
      setTotal(typeof cached.total === 'number' ? cached.total : Array.isArray(items) ? items.length : 1);
      setLoading(false);
    } else {
      setLoading(rows.length === 0);
    }
    setError('');
    api<Row>(targetUrl).then(result => {
      if (!active) return;
      const items = screen.collection ? result[screen.collection] : result.items ?? result;
      setRows(Array.isArray(items) ? items as Row[] : [items as Row]);
      setTotal(typeof result.total === 'number' ? result.total : Array.isArray(items) ? items.length : 1);
    }).catch(async e => { if (active) { setError(e instanceof Error ? e.message : 'Unable to load records.'); await onError(e); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [screen, page, query, revision, onError]);

  async function showThread(row: Row) {
    setError('');
    try { const result = await api<{ comments: Row[] }>(`/tickets/${encodeURIComponent(String(row.id))}`); if (alive.current) setThread(result.comments); }
    catch (e) { if (alive.current) { setError(e instanceof Error ? e.message : 'Unable to load replies.'); await onError(e); } }
  }
  return <View style={styles.gap}>
    <Text style={styles.title}>{screen.title}</Text>
    {screen.id === 'documents' && <Text style={styles.muted}>Document records are shared with web. The current backend does not store downloadable file contents.</Text>}
    {screen.search && <><TextInput accessibilityLabel="Search employees" placeholder="Search name, code or email" style={styles.input} value={search} onChangeText={setSearch} onSubmitEditing={() => { setPage(1); setQuery(search.trim()); }} /><Button title="Search" onPress={() => { setPage(1); setQuery(search.trim()); }} /></>}
    <Button title="Refresh" disabled={loading} onPress={() => setRevision(n => n + 1)} />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {message ? <Text accessibilityLiveRegion="polite" style={styles.success}>{message}</Text> : null}
    {visibleActions(screen, session).map(a => <Button key={a.label} title={a.label} onPress={() => setForm({ action: a })} />)}
    {loading && !rows.length ? <ActivityIndicator accessibilityLabel="Loading records" /> : !rows.length && !error ? <Text style={styles.muted}>No records to display.</Text> : rows.map((row, index) => <View style={styles.card} key={String(row.id ?? index)}>
      {screen.columns.filter(k => row[k] !== undefined).map(k => <View key={k}><Text style={styles.label}>{label(k)}</Text><Text selectable style={styles.value}>{display(row[k])}</Text></View>)}
      {screen.id === 'helpdesk' && <Button title="Read replies" onPress={() => void showThread(row)} />}
      {screen.id === 'payslips' && <Button title={exporting ? 'Preparing PDF…' : 'Save or share payslip PDF'} disabled={exporting} onPress={() => {
        setExporting(true); setError('');
        void (async () => {
          if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is not available on this device.');
          const file = await Print.printToFileAsync({ html: payslipHtml(row, session.company.name, session.company.currency) });
          await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Save your payslip' });
        })().catch(e => { if (alive.current) setError(e instanceof Error ? e.message : 'Unable to export payslip.'); }).finally(() => { if (alive.current) setExporting(false); });
      }} />}
      {screen.id === 'team-attendance' && <Button title="Attendance details" onPress={() => {
        void api<Row>(`/attendance/detail/${encodeURIComponent(String(row.employeeId))}/${encodeURIComponent(String(row.date))}`).then(r => { if (alive.current) setDetails(r); }).catch(async e => { if (alive.current) { setError(e.message); await onError(e); } });
      }} />}
      {visibleActions(screen, session, row).map(a => <Button key={a.label} title={a.label} onPress={() => setForm({ action: a, row })} />)}
    </View>)}
    {screen.paged && <View style={styles.gap}><Text style={styles.muted}>Page {page} · {total} records</Text><Button title="Previous" disabled={page === 1 || loading} onPress={() => setPage(p => p - 1)} /><Button title="Next" disabled={page * 20 >= total || loading} onPress={() => setPage(p => p + 1)} /></View>}
    {form && <ActionForm action={form.action} row={form.row} onError={onError} close={() => setForm(null)} saved={result => {
      setForm(null); setRevision(n => n + 1); setMessage(typeof result.activationUrl === 'string' ? `Invitation link: ${result.activationUrl}` : 'Saved. Web and mobile now use the updated server record.');
    }} />}
    <Modal visible={thread !== null || details !== null} animationType="slide" onRequestClose={() => { setThread(null); setDetails(null); }}>
      <ScrollView contentContainerStyle={styles.modal}><Button title="Close" onPress={() => { setThread(null); setDetails(null); }} />
        {thread && (!thread.length ? <Text>No replies yet.</Text> : thread.map((r,i) => <View style={styles.card} key={String(r.id ?? i)}><Text style={styles.label}>{display(r.authorName)} · {display(r.createdAt)}</Text><Text selectable>{display(r.body)}</Text></View>))}
        {details && Object.entries(details).filter(([k]) => ['employee', 'date', 'summary', 'punches', 'workSessions', 'breakSessions', 'dailyAttendance', 'shift', 'live'].includes(k)).map(([k,v]) => <View key={k}><Text style={styles.label}>{label(k)}</Text><Text selectable>{display(v)}</Text></View>)}
      </ScrollView>
    </Modal>
  </View>;
}

function ActionForm({ action, row, saved, close, onError }: { action: ActionSpec; row?: Row; saved: (r: Row) => void; close: () => void; onError: (e: unknown) => Promise<void> }) {
  const [values, setValues] = useState<Row>(() => Object.fromEntries((action.fields ?? []).map(f => [f.key, row?.[f.key] ?? f.default ?? ''])));
  const [options, setOptions] = useState<Record<string, Choice[]>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  useEffect(() => {
    let active = true; setLoading(true);
    Promise.all((action.fields ?? []).filter(f => f.lookup).map(async f => {
      const items: Row[] = []; let page = 1;
      for (;;) {
        const result = await api<{ items: Row[]; total?: number }>(`${f.lookup}?page=${page}&limit=100`);
        items.push(...result.items);
        if (!result.total || items.length >= result.total || !result.items.length) break;
        page++;
      }
      return [f.key, items.map(r => ({ value: String(r.id), label: String(r.name ?? [r.firstName, r.lastName, r.employeeCode].filter(Boolean).join(' ')) }))] as const;
    })).then(entries => { if (active) setOptions(Object.fromEntries(entries)); }).catch(async e => { if (active) { setError(e.message); await onError(e); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [action, onError]);
  async function save() {
    if (lock.current) return;
    let body: Row;
    try { body = actionBody(action, values, row); }
    catch (e) { setError(e instanceof Error ? e.message : 'Check your entries.'); return; }
    const execute = async () => {
      if (lock.current) return;
      lock.current = true; setBusy(true); setError('');
      try { saved(await api<Row>(action.path.replace(':id', encodeURIComponent(String(row?.id))), { method: action.method ?? 'POST', ...(action.method === 'DELETE' ? {} : { body }) }) ?? {}); }
      catch (e) { setError(e instanceof Error ? e.message : 'Unable to save.'); await onError(e); }
      finally { lock.current = false; setBusy(false); }
    };
    if (action.confirm) Alert.alert(action.label, action.confirm, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', style: action.method === 'DELETE' ? 'destructive' : 'default', onPress: () => void execute() }]);
    else await execute();
  }
  return <Modal visible animationType="slide" onRequestClose={() => { if (!busy) close(); }}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.modal} automaticallyAdjustKeyboardInsets>
      <Text style={styles.title}>{action.label}</Text>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {loading && <ActivityIndicator />}
      {(action.fields ?? []).map(f => <View key={f.key} style={styles.gap}>
        <Text style={styles.label}>{f.label}{f.optional ? ' (optional)' : ''}</Text>
        {f.kind === 'boolean' ? <Switch accessibilityLabel={f.label} value={Boolean(values[f.key])} onValueChange={v => setValues(prev => ({ ...prev, [f.key]: v }))} /> : f.choices || f.lookup ?
          <View style={styles.choices}>{[...(f.optional ? [{ value: '', label: 'None' }] : []), ...(f.choices?.map(value => ({ value, label: label(value) })) ?? options[f.key] ?? [])].map(c => <Pressable key={c.value} accessibilityRole="radio" accessibilityState={{ checked: values[f.key] === c.value }} disabled={busy} onPress={() => setValues(prev => ({ ...prev, [f.key]: c.value }))} style={[styles.choice, values[f.key] === c.value && styles.chosen]}><Text style={{ color: values[f.key] === c.value ? 'white' : '#102B55' }}>{c.label}</Text></Pressable>)}</View> :
          <TextInput accessibilityLabel={f.label} style={[styles.input, f.kind === 'multiline' && { minHeight: 100, textAlignVertical: 'top' }]} editable={!busy} value={String(values[f.key] ?? '')} onChangeText={v => setValues(prev => ({ ...prev, [f.key]: v }))} secureTextEntry={f.kind === 'password'} autoCapitalize={f.kind === 'email' || f.kind === 'password' ? 'none' : 'sentences'} autoCorrect={f.kind !== 'password' && f.kind !== 'email'} keyboardType={f.kind === 'number' ? 'numeric' : f.kind === 'email' ? 'email-address' : 'default'} multiline={f.kind === 'multiline'} maxLength={f.kind === 'number' ? 12 : f.max ?? 254} />}
      </View>)}
      <Button title={busy ? 'Saving…' : 'Save'} disabled={busy || loading} onPress={() => void save()} />
      <Button title="Cancel" disabled={busy} onPress={close} />
    </ScrollView>
  </Modal>;
}

const styles = StyleSheet.create({
  groupTitle: { fontSize: 13, fontWeight: '800', color: '#94A3B8', marginTop: 16, letterSpacing: 1.2, textTransform: 'uppercase' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  feature: { width: '47%', flexGrow: 1, padding: 20, minHeight: 142, borderRadius: 24, backgroundColor: 'white', shadowColor: '#102B55', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.05, shadowRadius: 16, elevation: 4, gap: 14, borderWidth: 1, borderColor: 'rgba(226, 232, 240, 0.5)' },
  featureIcon: { backgroundColor: '#F0FDF4', padding: 12, borderRadius: 16, alignSelf: 'flex-start' },
  featureTitle: { fontSize: 16, fontWeight: '700', color: '#102B55', flex: 1, letterSpacing: -0.3 },
  gap: { gap: 16 }, title: { fontSize: 32, fontWeight: '800', color: '#102B55', letterSpacing: -1 }, muted: { color: '#64748B', lineHeight: 22, fontSize: 14 },
  card: { padding: 22, gap: 14, borderRadius: 24, backgroundColor: 'white', shadowColor: '#102B55', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.04, shadowRadius: 12, elevation: 3, borderWidth: 1, borderColor: 'rgba(226, 232, 240, 0.4)' },
  label: { color: '#94A3B8', fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 }, value: { color: '#0F172A', fontSize: 15, fontWeight: '500', lineHeight: 24 },
  button: { backgroundColor: '#102B55', borderRadius: 16, padding: 16, shadowColor: '#102B55', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 4 }, buttonText: { color: 'white', fontWeight: '700', fontSize: 15, textAlign: 'center' },
  input: { borderColor: '#E2E8F0', borderWidth: 1, borderRadius: 16, padding: 16, backgroundColor: '#F8FAFC', color: '#0F172A', fontSize: 15, fontWeight: '500' },
  error: { color: '#DC2626', backgroundColor: '#FEF2F2', padding: 16, borderRadius: 12, borderWidth: 1, borderColor: '#FECACA', overflow: 'hidden' }, success: { color: '#15803D', backgroundColor: '#F0FDF4', padding: 16, borderRadius: 12, borderWidth: 1, borderColor: '#BBF7D0', overflow: 'hidden' },
  modal: { padding: 24, paddingTop: 60, paddingBottom: 60, gap: 24, backgroundColor: '#F8FAFC' }, choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  choice: { borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', paddingVertical: 12, paddingHorizontal: 16, backgroundColor: 'white' }, chosen: { backgroundColor: '#102B55', borderColor: '#102B55' },
});

