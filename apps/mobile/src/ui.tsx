import React, { ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { PunchLocation } from '@upasthiq/contracts';

export const palette = {
  background: '#F5F7FB', ink: '#1E293B', muted: '#64748B', primary: '#102B55',
  emerald: '#16A34A', emeraldHover: '#15803D', emeraldLight: '#DCFCE7', lime: '#DCFCE7',
  white: '#FFFFFF', border: '#E2E8F0', soft: '#EEF2F6', error: '#DC2626',
  errorBg: '#FEF2F2', errorBorder: '#FECACA',
};

export const styles = StyleSheet.create({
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
  button: { backgroundColor: palette.primary, borderRadius: 12, padding: 16, alignItems: 'center', justifyContent: 'center' },
  secondaryButton: { backgroundColor: palette.soft },
  dangerButton: { backgroundColor: palette.errorBg, borderWidth: 1, borderColor: palette.errorBorder },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  buttonText: { color: palette.white, fontSize: 15, fontWeight: '600' },
  secondaryButtonText: { color: palette.primary },
  dangerButtonText: { color: palette.error },
  notice: { backgroundColor: palette.soft, padding: 16, borderRadius: 12 },
  errorNotice: { backgroundColor: palette.errorBg, borderWidth: 1, borderColor: palette.errorBorder },
  noticeText: { color: palette.primary, fontSize: 14, lineHeight: 20 },
  errorText: { color: palette.error },
  detail: { gap: 4 },
  detailLabel: { fontSize: 11, fontWeight: '600', color: palette.muted, textTransform: 'uppercase' },
  detailValue: { fontSize: 15, color: palette.ink, fontWeight: '500' },
});

export function Button({ children, onPress, busy = false, variant = 'primary', disabled = false }: {
  children: ReactNode; onPress: () => void; busy?: boolean; variant?: 'primary' | 'secondary' | 'danger'; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || busy, busy }}
    disabled={disabled || busy} onPress={onPress}
    style={({ pressed }) => [styles.button, variant === 'secondary' && styles.secondaryButton,
      variant === 'danger' && styles.dangerButton, (disabled || busy) && styles.disabled, pressed && styles.pressed]}>
    {busy ? <ActivityIndicator color={variant === 'secondary' ? palette.primary : palette.white} />
      : <Text style={[styles.buttonText, variant === 'secondary' && styles.secondaryButtonText, variant === 'danger' && styles.dangerButtonText]}>{children}</Text>}
  </Pressable>;
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput {...props} accessibilityLabel={label} placeholderTextColor="#839187" style={[styles.input, props.style]} />
    {hint && <Text style={styles.hint}>{hint}</Text>}
  </View>;
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <View accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite"
    style={[styles.notice, error && styles.errorNotice]}>
    <Text style={[styles.noticeText, error && styles.errorText]}>{children}</Text>
  </View>;
}

export function Detail({ label, value }: { label: string; value?: string }) {
  return <View style={styles.detail}><Text style={styles.detailLabel}>{label}</Text>
    <Text selectable style={styles.detailValue}>{value || 'Not provided'}</Text></View>;
}

export function LocationDetail({ label, location }: { label: string; location?: PunchLocation }) {
  if (!location) return null;
  const address = location.address || (location.latitude.toFixed(4) + ', ' + location.longitude.toFixed(4));
  const url = 'https://www.google.com/maps/search/?api=1&query=' + location.latitude + ',' + location.longitude;
  return (
    <View style={styles.detail}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Pressable onPress={() => Linking.openURL(url)}>
        <Text style={[styles.detailValue, { color: palette.primary, textDecorationLine: 'underline' }]}>📍 {address}</Text>
      </Pressable>
    </View>
  );
}
