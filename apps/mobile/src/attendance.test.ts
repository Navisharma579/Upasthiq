import { describe, expect, it } from 'vitest';
import type { AttendanceLiveState, AttendancePolicy } from '@upasthiq/contracts';
import { availableWorkModes, durationLabel, formatTimer, locationInput, nextPunch } from './attendance';

describe('employee attendance controls', () => {
  it('never offers a punch without known server state or during an active break', () => {
    expect(nextPunch(null)).toBeNull();
    expect(nextPunch({ state: 'on_break' } as AttendanceLiveState)).toBeNull();
    expect(nextPunch({ state: 'clocked_in' } as AttendanceLiveState)).toBe('punch-out');
    expect(nextPunch({ state: 'clocked_out' } as AttendanceLiveState)).toBe('punch-in');
  });
  it('shows only policy-permitted work modes and no modes without an active policy', () => {
    expect(availableWorkModes(null)).toEqual([]);
    expect(availableWorkModes({ active: false, allowedModes: ['remote'] } as AttendancePolicy)).toEqual([]);
    expect(availableWorkModes({ active: true, allowedModes: ['office'] } as AttendancePolicy)).toEqual(['office']);
  });
  it('rejects invalid location fixes and preserves device accuracy and timestamp', () => {
    expect(() => locationInput(91, 0, 10, 0)).toThrow('invalid location');
    expect(() => locationInput(12, 77, null, 0)).toThrow('accuracy');
    expect(() => locationInput(12, 77, 10, Number.NaN)).toThrow('timestamp');
    expect(locationInput(12, 77, 10, 0)).toEqual({ latitude: 12, longitude: 77, accuracyMeters: 10, gpsTimestamp: '1970-01-01T00:00:00.000Z' });
  });
  it('formats elapsed time without showing negative totals', () => {
    expect(durationLabel(-5)).toBe('0h 00m');
    expect(durationLabel(7261)).toBe('2h 01m');
  });
  it('formats real-time timer in HH:MM:SS format', () => {
    expect(formatTimer(0)).toBe('00:00:00');
    expect(formatTimer(-10)).toBe('00:00:00');
    expect(formatTimer(45)).toBe('00:00:45');
    expect(formatTimer(65)).toBe('00:01:05');
    expect(formatTimer(3665)).toBe('01:01:05');
    expect(formatTimer(8 * 3600 + 30 * 60 + 15)).toBe('08:30:15');
  });
});
