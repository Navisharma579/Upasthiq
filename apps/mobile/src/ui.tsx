import React, { ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { PunchLocation } from '@upasthiq/contracts';

export const palette = {
  background: '#F8FAFC', ink: '#0F172A', muted: '#64748B', primary: '#0F172A',
  emerald: '#10B981', emeraldHover: '#059669', emeraldLight: '#D1FAE5', lime: '#D1FAE5',
  white: '#FFFFFF', border: '#E2E8F0', soft: '#F1F5F9', error: '#EF4444',
  errorBg: '#FEF2F2', errorBorder: '#FCA5A5',
};

export const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: palette.background }, grow: { flex: 1 },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 24, gap: 24 },
  loadingScreen: { flex: 1, backgroundColor: palette.background, justifyContent: 'center', alignItems: 'center', gap: 30, padding: 24 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  brandGlyph: { color: palette.emeraldLight, fontSize: 24, fontWeight: '900', lineHeight: 28 },
  brandName: { fontSize: 28, letterSpacing: -1.2, fontWeight: '900', color: palette.primary }, brandDot: { color: palette.emerald },
  previewPill: { marginLeft: 'auto', backgroundColor: palette.soft, borderRadius: 24, paddingHorizontal: 12, paddingVertical: 8 },
  previewText: { color: palette.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  previewCaption: { fontSize: 11, color: palette.muted, marginTop: -11 },
  authIntro: { paddingTop: 12, gap: 16 },
  authTitle: { fontSize: 48, lineHeight: 52, letterSpacing: -2, fontWeight: '800', color: palette.primary },
  eyebrow: { fontSize: 10, letterSpacing: 1.5, color: palette.primary, fontWeight: '800' },
  eyebrowRow: { flexDirection: 'row', gap: 8, alignItems: 'center' }, miniDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.emerald },
  body: { color: palette.muted, fontSize: 15, lineHeight: 24 },
  card: { backgroundColor: palette.white, borderRadius: 28, padding: 24, borderWidth: 1, borderColor: palette.border, gap: 20, shadowColor: palette.ink, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.04, shadowRadius: 12, elevation: 3 },
  cardTitle: { fontSize: 24, fontWeight: '800', color: palette.primary, letterSpacing: -0.6 },
  field: { gap: 10 }, label: { fontSize: 13, fontWeight: '700', color: palette.ink },
  input: { borderColor: palette.border, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15, color: palette.ink, minHeight: 52, backgroundColor: palette.white },
  hint: { color: palette.muted, fontSize: 12, lineHeight: 18 },
  button: { backgroundColor: palette.primary, borderRadius: 16, padding: 18, alignItems: 'center', justifyContent: 'center', shadowColor: palette.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 8, elevation: 4 },
  secondaryButton: { backgroundColor: palette.soft, shadowOpacity: 0, elevation: 0 },
  dangerButton: { backgroundColor: palette.errorBg, borderWidth: 1.5, borderColor: palette.errorBorder, shadowOpacity: 0, elevation: 0 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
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
