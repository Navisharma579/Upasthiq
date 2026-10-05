import { useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Session } from '@upasthiq/contracts';
import { api } from './api';

type CorrectionType = 'missed_punch_in' | 'missed_punch_out' | 'geofence_exception' | 'on_duty';

const CORRECTION_OPTIONS: { id: CorrectionType; label: string; description: string }[] = [
  { id: 'missed_punch_in', label: 'Missed Punch In', description: 'Forgot to punch in at start of shift' },
  { id: 'missed_punch_out', label: 'Missed Punch Out', description: 'Forgot to punch out at end of shift' },
  { id: 'geofence_exception', label: 'Location Exception', description: 'Punched outside geofence due to network/GPS issue' },
  { id: 'on_duty', label: 'On Duty / Outdoor', description: 'Worked offsite, client visit, or business travel' },
];

export function RegularizationModal({
  visible,
  initialDate,
  session: _session,
  onClose,
  onSuccess,
}: {
  visible: boolean;
  initialDate?: string;
  session: Session;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [date, setDate] = useState(() => initialDate || new Date().toISOString().slice(0, 10));
  const [type, setType] = useState<CorrectionType>('missed_punch_in');
  const [requestedIn, setRequestedIn] = useState('09:30');
  const [requestedOut, setRequestedOut] = useState('18:30');
  const [reason, setReason] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

  async function submit() {
    setError('');
    const cleanDate = date.trim();
    if (!dateRegex.test(cleanDate)) {
      setError('Enter date in YYYY-MM-DD format (e.g. 2026-10-02).');
      return;
    }
    if (type === 'missed_punch_in' && !timeRegex.test(requestedIn.trim())) {
      setError('Enter valid 24-hour punch-in time in HH:mm format (e.g. 09:30).');
      return;
    }
    if (type === 'missed_punch_out' && !timeRegex.test(requestedOut.trim())) {
      setError('Enter valid 24-hour punch-out time in HH:mm format (e.g. 18:30).');
      return;
    }
    if (type === 'geofence_exception' || type === 'on_duty') {
      if (requestedIn.trim() && !timeRegex.test(requestedIn.trim())) {
        setError('Enter valid punch-in time in HH:mm format.');
        return;
      }
      if (requestedOut.trim() && !timeRegex.test(requestedOut.trim())) {
        setError('Enter valid punch-out time in HH:mm format.');
        return;
      }
    }
    if (!reason.trim()) {
      setError('Please provide a reason for the attendance correction.');
      return;
    }

    setBusy(true);
    try {
      const payload: Record<string, string> = {
        date: cleanDate,
        type,
        reason: reason.trim(),
      };
      if (type === 'missed_punch_in' || type === 'geofence_exception' || type === 'on_duty') {
        if (requestedIn.trim()) payload.requestedIn = requestedIn.trim();
      }
      if (type === 'missed_punch_out' || type === 'geofence_exception' || type === 'on_duty') {
        if (requestedOut.trim()) payload.requestedOut = requestedOut.trim();
      }
      if (attachmentUrl) {
        payload.attachmentUrl = attachmentUrl;
      }

      await api('/attendance/regularize', {
        method: 'POST',
        body: payload,
      });

      onSuccess(`Attendance correction request submitted for ${cleanDate}.`);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to submit correction request.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.sheet}>
          <View style={s.header}>
            <View>
              <Text style={s.title}>Request Correction</Text>
              <Text style={s.subtitle}>Attendance Regularization</Text>
            </View>
            <Pressable onPress={onClose} style={s.closeButton} accessibilityLabel="Close modal">
              <Ionicons name="close" size={22} color="#64748B" />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.form}>
            {error ? (
              <View style={s.errorBox}>
                <Ionicons name="alert-circle" size={18} color="#DC2626" />
                <Text style={s.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={s.field}>
              <Text style={s.label}>Attendance Date (YYYY-MM-DD)</Text>
              <TextInput
                value={date}
                onChangeText={setDate}
                placeholder="2026-10-02"
                style={s.input}
                maxLength={10}
              />
            </View>

            <View style={s.field}>
              <Text style={s.label}>Correction Type</Text>
              <View style={s.typeGrid}>
                {CORRECTION_OPTIONS.map(opt => {
                  const selected = type === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => setType(opt.id)}
                      style={[s.typeCard, selected && s.typeCardSelected]}
                    >
                      <View style={s.typeRow}>
                        <View style={[s.radioCircle, selected && s.radioCircleSelected]}>
                          {selected && <View style={s.radioDot} />}
                        </View>
                        <Text style={[s.typeLabel, selected && s.typeLabelSelected]}>{opt.label}</Text>
                      </View>
                      <Text style={s.typeDesc}>{opt.description}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {(type === 'missed_punch_in' || type === 'geofence_exception' || type === 'on_duty') && (
              <View style={s.field}>
                <Text style={s.label}>Requested Punch In (HH:mm · 24-hr)</Text>
                <TextInput
                  value={requestedIn}
                  onChangeText={setRequestedIn}
                  placeholder="09:30"
                  style={s.input}
                  maxLength={5}
                />
              </View>
            )}

            {(type === 'missed_punch_out' || type === 'geofence_exception' || type === 'on_duty') && (
              <View style={s.field}>
                <Text style={s.label}>Requested Punch Out (HH:mm · 24-hr)</Text>
                <TextInput
                  value={requestedOut}
                  onChangeText={setRequestedOut}
                  placeholder="18:30"
                  style={s.input}
                  maxLength={5}
                />
              </View>
            )}

            <View style={s.field}>
              <Text style={s.label}>Reason for Correction</Text>
              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder="Explain why punch was missed or delayed..."
                style={[s.input, s.textarea]}
                multiline
                numberOfLines={3}
                maxLength={250}
              />
              <Text style={s.counter}>{reason.length}/250 characters</Text>
            </View>

            <View style={s.field}>
              <Text style={s.label}>Supporting Proof / Gate Pass</Text>
              {attachmentUrl ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F8FAFC', padding: 8, borderRadius: 10, borderWidth: 1, borderColor: '#CBD5E1' }}>
                  <Image source={{ uri: attachmentUrl }} style={{ width: 36, height: 36, borderRadius: 6, backgroundColor: '#E2E8F0' }} />
                  <Text style={{ flex: 1, fontSize: 12, color: '#16A34A', fontWeight: '600' }}>Proof Attached</Text>
                  <Pressable onPress={() => setAttachmentUrl(undefined)} style={{ padding: 6 }}>
                    <Ionicons name="trash-outline" size={18} color="#DC2626" />
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  onPress={() => {
                    setAttachmentUrl('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#0284C7', borderStyle: 'dashed', backgroundColor: '#F0F9FF' }}
                >
                  <Ionicons name="camera-outline" size={16} color="#0284C7" />
                  <Text style={{ fontSize: 12, fontWeight: '600', color: '#0284C7' }}>Attach Document / Proof</Text>
                </Pressable>
              )}
            </View>

            <Pressable
              onPress={submit}
              disabled={busy}
              style={[s.submitButton, busy && { opacity: 0.6 }]}
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={s.submitButtonText}>Submit Correction Request</Text>
              )}
            </Pressable>

            <Pressable onPress={onClose} disabled={busy} style={s.cancelButton}>
              <Text style={s.cancelButtonText}>Cancel</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(16, 43, 85, 0.65)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '90%', padding: 22 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 12, borderBottomWidth: 1, borderColor: '#F1F5F9' },
  title: { fontSize: 20, fontWeight: '700', color: '#102B55' },
  subtitle: { fontSize: 12, color: '#64748B', marginTop: 2 },
  closeButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  form: { gap: 16, paddingBottom: 30 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FEF2F2', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#FECACA' },
  errorText: { color: '#DC2626', fontSize: 13, flex: 1 },
  field: { gap: 7 },
  label: { fontSize: 12, fontWeight: '700', color: '#1E293B' },
  input: { borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: '#1E293B', backgroundColor: '#FFFFFF' },
  textarea: { height: 75, textAlignVertical: 'top' },
  counter: { fontSize: 11, color: '#94A3B8', textAlign: 'right' },
  typeGrid: { gap: 8 },
  typeCard: { padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#F8FAFC', gap: 4 },
  typeCardSelected: { borderColor: '#16A34A', backgroundColor: '#F0FDF4' },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  radioCircle: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#94A3B8', alignItems: 'center', justifyContent: 'center' },
  radioCircleSelected: { borderColor: '#16A34A' },
  radioDot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: '#16A34A' },
  typeLabel: { fontSize: 13, fontWeight: '700', color: '#334155' },
  typeLabelSelected: { color: '#15803D' },
  typeDesc: { fontSize: 11, color: '#64748B', paddingLeft: 26 },
  submitButton: { backgroundColor: '#16A34A', paddingVertical: 15, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  submitButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  cancelButton: { paddingVertical: 12, alignItems: 'center' },
  cancelButtonText: { color: '#64748B', fontSize: 13, fontWeight: '600' },
});
