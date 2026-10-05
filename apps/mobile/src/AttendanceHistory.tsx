import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import DateTimePicker from '@react-native-community/datetimepicker';
import type { BreakSession, DailyAttendance, Session, WorkSession } from '@upasthiq/contracts';
import { api, getCached } from './api';
import { durationLabel, timeLabel } from './attendance';
import { attendanceStatuses, historyQuery, historyRange, type HistoryFilter } from './history';
import { readableStatus } from './validation';
import { RegularizationModal } from './RegularizationModal';

type Summary = { days: number; workedMinutes: number; breakMinutes: number; late: number; overtimeMinutes: number };
type Detail = { workSessions: WorkSession[]; breakSessions: BreakSession[]; daily?: DailyAttendance };
const tone = (status: string) => status === 'late' ? '#B45309' : status === 'absent' ? '#B91C1C' : status === 'on_leave' ? '#6366F1' : '#15803D';

export function AttendanceHistory({ session, revision, onError }: { session: Session; revision: number; onError: (e: unknown) => Promise<void> }) {
  const [filter, setFilter] = useState(() => historyRange('month', session.company.timezone));
  const [draft, setDraft] = useState<HistoryFilter>(filter);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [regDate, setRegDate] = useState<string | null>(null);
  const [regNotice, setRegNotice] = useState('');
  const [picker, setPicker] = useState<'from' | 'to' | null>(null);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);

  const initialKey = session.user.employeeId ? historyQuery(filter, page, session.user.employeeId) : '';
  const initialCached = initialKey ? getCached<{ items: DailyAttendance[]; total: number; summary: Summary }>(initialKey) : undefined;

  const [rows, setRows] = useState<DailyAttendance[]>(() => initialCached?.items ?? []);
  const [total, setTotal] = useState(() => initialCached?.total ?? 0);
  const [summary, setSummary] = useState<Summary | null>(() => initialCached?.summary ?? null);
  const [loading, setLoading] = useState(!initialCached);
  const [error, setError] = useState('');
  const [draftError, setDraftError] = useState('');
  const [expanded, setExpanded] = useState<DailyAttendance | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    if (!session.user.employeeId) { setLoading(false); return; }
    let active = true;
    const query = historyQuery(filter, page, session.user.employeeId);
    const cached = getCached<{ items: DailyAttendance[]; total: number; summary: Summary }>(query);
    if (cached) {
      setRows(cached.items);
      setTotal(cached.total);
      setSummary(cached.summary ?? null);
      setLoading(false);
    } else {
      setLoading(rows.length === 0);
    }
    setError('');

    api<{ items: DailyAttendance[]; total: number; summary: Summary }>(query)
      .then(result => {
        if (active) {
          setRows(result.items);
          setTotal(result.total);
          setSummary(result.summary ?? null);
        }
      })
      .catch(async e => {
        if (active) {
          setError(e instanceof Error ? e.message : 'Unable to load attendance.');
          await onError(e);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [session.user.employeeId, session.company.id, filter, page, reload, revision, onError]);

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    const detailKey = `/attendance/detail/${encodeURIComponent(expanded.employeeId)}/${expanded.date}`;
    const cachedDetail = getCached<Detail>(detailKey);
    if (cachedDetail) {
      setDetail(cachedDetail);
    } else {
      setDetail(null);
    }
    setDetailError('');
    api<Detail>(detailKey)
      .then(r => { if (active) setDetail(r); })
      .catch(async e => { if (active) { setDetailError(e.message); await onError(e); } });
    return () => { active = false; };
  }, [expanded, onError]);

  function apply(next: HistoryFilter) {
    try { historyQuery(next, 1, session.user.employeeId ?? ''); }
    catch (e) { setDraftError(e instanceof Error ? e.message : 'Check dates.'); return; }
    setFilter(next); setPage(1); setFiltersOpen(false); setDraftError('');
  }
  if (!session.user.employeeId) return <View style={s.empty}><Ionicons name="people-outline" size={34} color="#78909C" /><Text style={s.title}>No personal attendance</Text><Text style={s.muted}>Your account has no employee profile. Open Workspace → Team attendance to view records you can manage.</Text></View>;
  return <View style={s.stack}>
    <View style={s.row}>
      <View style={{ flex: 1 }}><Text style={s.overline}>MY WORKDAY</Text><Text style={s.title}>Attendance</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Request attendance correction" style={s.headerRegButton} onPress={() => setRegDate(new Date().toISOString().slice(0, 10))}>
        <Ionicons name="document-text-outline" size={16} color="#15803D" />
        <Text style={s.headerRegText}>Correction</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Filter attendance" style={s.iconButton} onPress={() => { setDraft(filter); setDraftError(''); setFiltersOpen(true); }}>
        <Ionicons name="options-outline" size={23} color="#102B55" />
      </Pressable>
    </View>
    {regNotice ? (
      <View style={s.noticeBox}>
        <Ionicons name="checkmark-circle" size={18} color="#15803D" />
        <Text style={s.noticeText}>{regNotice}</Text>
      </View>
    ) : null}
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
      {([['month', 'This month'], ['previous', 'Last month'], ['week', 'Last 7 days']] as const).map(([key,title]) => <Pressable key={key} accessibilityRole="button" style={[s.chip, filter.from === historyRange(key, session.company.timezone).from && s.selectedChip]} onPress={() => apply(historyRange(key, session.company.timezone))}><Text style={s.chipText}>{title}</Text></Pressable>)}
      <Pressable accessibilityRole="button" style={s.chip} onPress={() => { setDraft(filter); setFiltersOpen(true); }}><Text style={s.chipText}>Custom dates</Text></Pressable>
    </ScrollView>
    <Text style={s.muted}>{filter.from} – {filter.to}{filter.status ? ` · ${readableStatus(filter.status)}` : ''}{'\n'}Times in {session.company.timezone}</Text>
    <View style={s.summary}>
      {[['Recorded days', summary?.days], ['Worked hours', summary ? durationLabel(summary.workedMinutes * 60) : undefined], ['Late days', summary?.late]].map(([title,value]) => <View key={String(title)} style={{ flex: 1 }}><Text style={s.metric}>{value ?? '—'}</Text><Text style={s.small}>{title}</Text></View>)}
    </View>
    <View style={s.row}><Text style={s.section}>Daily records</Text><Pressable accessibilityRole="button" accessibilityLabel="Refresh attendance history" disabled={loading} onPress={() => setReload(v => v + 1)} style={s.refresh}>{loading && rows.length > 0 ? <ActivityIndicator size="small" color="#15803D" /> : <Ionicons name="refresh-outline" size={18} color="#15803D" />}<Text style={s.link}>{loading && rows.length > 0 ? 'Updating…' : 'Refresh'}</Text></Pressable></View>
    {error ? <View style={s.empty}><Text accessibilityRole="alert" style={s.error}>{error}</Text><Pressable onPress={() => setReload(v => v + 1)} style={s.primary}><Text style={s.white}>Try again</Text></Pressable></View> : (loading && rows.length === 0) ? <View style={s.empty}><ActivityIndicator color="#15803D" /><Text style={s.muted}>Loading your attendance…</Text></View> : rows.length === 0 ? <View style={s.empty}><Ionicons name="calendar-outline" size={36} color="#94A3B8" /><Text style={s.section}>No matching records</Text><Text style={s.muted}>Try another date range or status. Days without a record are not automatically marked absent.</Text></View> : rows.map(record => <Pressable key={record.id} accessibilityRole="button" accessibilityLabel={`View attendance for ${record.date}`} style={s.record} onPress={() => setExpanded(record)}>
      <View style={s.row}><View style={s.dateBox}><Text style={s.day}>{record.date.slice(8)}</Text><Text style={s.small}>{new Date(`${record.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short' })}</Text></View><View style={{ flex: 1 }}><Text style={s.section}>{new Date(`${record.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' })}</Text><Text style={[s.status, { color: tone(record.status) }]}>{readableStatus(record.status)}</Text></View><Ionicons name="chevron-forward" size={18} color="#94A3B8" /></View>
      <View style={s.times}>{[['In', timeLabel(record.firstPunchIn, session.company.timezone)], ['Out', timeLabel(record.lastPunchOut, session.company.timezone)], ['Worked', durationLabel(record.totalWorkMinutes * 60)]].map(([title,value]) => <View key={title} style={{ flex: 1 }}><Text style={s.small}>{title}</Text><Text style={s.time}>{value}</Text></View>)}</View>
    </Pressable>)}
    {total > 0 && <View style={s.row}><Pressable accessibilityRole="button" disabled={page <= 1} onPress={() => setPage(v => v - 1)} style={[s.iconButton, page <= 1 && { opacity: 0.3 }]}><Ionicons name="chevron-back" size={20} color="#102B55" /></Pressable><Text style={s.muted}>Page {page} / {Math.ceil(total / 15)} · {total} records</Text><Pressable accessibilityRole="button" disabled={page * 15 >= total} onPress={() => setPage(v => v + 1)} style={[s.iconButton, page * 15 >= total && { opacity: 0.3 }]}><Ionicons name="chevron-forward" size={20} color="#102B55" /></Pressable></View>}
    <Modal visible={filtersOpen} transparent animationType="slide" onRequestClose={() => setFiltersOpen(false)}>
      <View style={s.backdrop}><ScrollView contentContainerStyle={s.sheet} keyboardShouldPersistTaps="handled"><View style={s.row}><Text style={s.title}>Filter attendance</Text><Pressable accessibilityLabel="Close filters" onPress={() => setFiltersOpen(false)} style={s.iconButton}><Ionicons name="close" size={24} /></Pressable></View>
        {(['from','to'] as const).map(key => <View key={key}><Text style={s.section}>{key === 'from' ? 'Start date' : 'End date'}</Text>{Platform.OS === 'web' ? <TextInput accessibilityLabel={key === 'from' ? 'Start date YYYY-MM-DD' : 'End date YYYY-MM-DD'} style={s.dateInput} value={draft[key]} onChangeText={v => setDraft(d => ({ ...d, [key]: v }))} /> : <Pressable accessibilityRole="button" onPress={() => setPicker(key)} style={s.dateInput}><Text>{draft[key]}</Text><Ionicons name="calendar-outline" size={20} /></Pressable>}</View>)}
        {picker && <DateTimePicker value={new Date(`${draft[picker]}T12:00:00`)} mode="date" onChange={(_e,date) => { if (date) { const value = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; setDraft(d => ({ ...d, [picker]: value })); } setPicker(null); }} />}
        <Text style={s.section}>Attendance status</Text><View style={s.wrap}>{['', ...attendanceStatuses].map(status => <Pressable key={status} accessibilityRole="radio" accessibilityState={{ checked: draft.status === status }} onPress={() => setDraft(d => ({ ...d, status }))} style={[s.chip, draft.status === status && s.selectedChip]}><Text style={s.chipText}>{status ? readableStatus(status) : 'All statuses'}</Text></Pressable>)}</View>
        {draftError ? <Text accessibilityRole="alert" style={s.error}>{draftError}</Text> : null}<Pressable accessibilityRole="button" onPress={() => apply(draft)} style={s.primary}><Text style={s.white}>Apply filters</Text></Pressable><Pressable accessibilityRole="button" onPress={() => apply(historyRange('month', session.company.timezone))} style={s.iconButton}><Text>Reset to this month</Text></Pressable>
      </ScrollView></View>
    </Modal>
    <Modal visible={Boolean(expanded)} animationType="slide" onRequestClose={() => setExpanded(null)}><ScrollView contentContainerStyle={[s.sheet,{paddingTop:60}]}><View style={s.row}><Text style={s.title}>{expanded?.date}</Text><Pressable accessibilityLabel="Close attendance details" onPress={() => setExpanded(null)} style={s.iconButton}><Ionicons name="close" size={24} /></Pressable></View><Text style={s.muted}>Server-confirmed records · {session.company.timezone}</Text>
      {detailError ? <Text style={s.error}>{detailError}</Text> : !detail ? <ActivityIndicator /> : <>
        {(detail.workSessions ?? []).map(work => <View style={s.record} key={work.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={s.section}>{readableStatus(work.workMode)} · {readableStatus(work.status)}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#DCFCE7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
              <Ionicons name="camera" size={12} color="#15803D" />
              <Text style={{ fontSize: 11, color: '#15803D', fontWeight: '700' }}>Photo Verified</Text>
            </View>
          </View>
          <Text style={s.time}>{timeLabel(work.inTime,session.company.timezone)} → {timeLabel(work.outTime,session.company.timezone)}</Text>
          <Text style={s.muted}>Payable: {durationLabel(work.payableMinutes * 60)}</Text>
          {work.inLocation && <Pressable onPress={() => { void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${work.inLocation!.latitude},${work.inLocation!.longitude}`).catch(() => setDetailError('Unable to open maps.')); }}><Text style={s.link}>View punch-in location</Text></Pressable>}
        </View>)}
        {(detail.breakSessions ?? []).map(b => <View style={s.record} key={b.id}><Text style={s.section}>{readableStatus(b.breakType)} break</Text><Text>{timeLabel(b.startTime,session.company.timezone)} → {timeLabel(b.endTime,session.company.timezone)}</Text><Text style={s.muted}>{durationLabel(b.durationSeconds)} · {b.isPaid ? 'Paid' : 'Unpaid'}</Text></View>)}
        <Text style={s.muted}>Breaks: {durationLabel((expanded?.breakMinutes ?? 0) * 60)} · Overtime: {durationLabel((expanded?.overtimeMinutes ?? 0) * 60)}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            const d = expanded!.date;
            setExpanded(null);
            setRegDate(d);
          }}
          style={[s.primary, { marginTop: 14, backgroundColor: '#102B55' }]}
        >
          <Text style={s.white}>Request correction for this day</Text>
        </Pressable>
      </>}
    </ScrollView></Modal>
    {Boolean(regDate) && (
      <RegularizationModal
        visible={Boolean(regDate)}
        initialDate={regDate!}
        session={session}
        onClose={() => setRegDate(null)}
        onSuccess={msg => {
          setRegNotice(msg);
          setReload(v => v + 1);
        }}
      />
    )}
  </View>;
}

const s = StyleSheet.create({
  stack:{gap:18},row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12},overline:{fontSize:10,fontWeight:'800',letterSpacing:1.7,color:'#15803D'},title:{fontSize:28,fontWeight:'700',color:'#102B55'},section:{fontSize:16,fontWeight:'700',color:'#102B55'},muted:{fontSize:12,color:'#64748B',lineHeight:20},small:{fontSize:10,color:'#64748B'},chips:{gap:8},chip:{paddingVertical:11,paddingHorizontal:15,borderRadius:24,backgroundColor:'white',borderWidth:1,borderColor:'#E2E8F0'},selectedChip:{backgroundColor:'#DCFCE7',borderColor:'#86EFAC'},chipText:{fontSize:12,fontWeight:'600',color:'#14532D'},iconButton:{minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center',padding:8,borderRadius:14,backgroundColor:'white'},summary:{flexDirection:'row',backgroundColor:'#EAF3F0',padding:18,borderRadius:20,gap:8},metric:{fontSize:22,fontWeight:'700',color:'#102B55',marginBottom:5},record:{gap:14,padding:18,borderRadius:20,backgroundColor:'white',borderWidth:1,borderColor:'#E2E8F0'},dateBox:{width:48,alignItems:'center',paddingVertical:7,borderRadius:13,backgroundColor:'#F1F5F9'},day:{fontSize:22,fontWeight:'700',color:'#102B55'},status:{fontSize:12,fontWeight:'600',marginTop:5},times:{flexDirection:'row',paddingTop:12,borderTopWidth:1,borderColor:'#F1F5F9'},time:{fontSize:14,fontWeight:'600',color:'#1E293B',marginTop:5},empty:{alignItems:'center',gap:12,padding:25,backgroundColor:'white',borderRadius:20},error:{color:'#B91C1C',lineHeight:21},refresh:{flexDirection:'row',gap:6,alignItems:'center',padding:10},link:{color:'#15803D',fontWeight:'600'},backdrop:{flex:1,justifyContent:'flex-end',backgroundColor:'#102B5577',paddingTop:80},sheet:{padding:24,paddingBottom:44,gap:20,backgroundColor:'#F5F7FB',borderTopLeftRadius:28,borderTopRightRadius:28},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},dateInput:{flexDirection:'row',justifyContent:'space-between',padding:16,marginTop:8,borderRadius:12,borderWidth:1,borderColor:'#CBD5E1',backgroundColor:'white'},primary:{padding:16,borderRadius:14,alignItems:'center',backgroundColor:'#15803D'},white:{color:'white',fontWeight:'700'},
  headerRegButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: '#DCFCE7', borderWidth: 1, borderColor: '#BBF7D0' },
  headerRegText: { color: '#15803D', fontWeight: '700', fontSize: 12 },
  noticeBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#DCFCE7', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#BBF7D0' },
  noticeText: { color: '#15803D', fontWeight: '600', fontSize: 13, flex: 1 },
});
