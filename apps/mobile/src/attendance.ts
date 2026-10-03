import type { AttendanceLiveState, AttendancePolicy, PunchLocation, WorkMode } from '@upasthiq/contracts';

export function durationLabel(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

export function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600).toString().padStart(2, '0');
  const m = Math.floor((safe % 3600) / 60).toString().padStart(2, '0');
  const s = Math.floor(safe % 60).toString().padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export function availableWorkModes(policy: AttendancePolicy | null): WorkMode[] {
  return policy?.active ? policy.allowedModes.filter(mode => mode === 'office' || mode === 'remote' || mode === 'field') : [];
}

export function nextPunch(live: AttendanceLiveState | null): 'punch-in' | 'punch-out' | null {
  if (!live || live.state === 'on_break') return null;
  return live.state === 'clocked_in' ? 'punch-out' : 'punch-in';
}

export function timeLabel(timestamp: string | undefined, timezone: string): string {
  if (!timestamp) return '—';
  return new Date(timestamp).toLocaleTimeString(undefined, { timeZone: timezone, hour: '2-digit', minute: '2-digit' });
}

export function locationInput(latitude: number, longitude: number, accuracy: number | null, timestamp: number, address?: string): PunchLocation {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new Error('Your device returned an invalid location. Please try again.');
  }
  if (accuracy === null || !Number.isFinite(accuracy) || accuracy < 0) throw new Error('Location accuracy is unavailable. Please try again near an open area.');
  if (!Number.isFinite(timestamp)) throw new Error('Your device returned an invalid location timestamp. Please try again.');
  return { latitude, longitude, accuracyMeters: accuracy, gpsTimestamp: new Date(timestamp).toISOString(), address };
}
