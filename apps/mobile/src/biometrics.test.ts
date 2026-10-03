import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (key: string) => (key.includes('punch') ? 'true' : 'false')),
  setItemAsync: vi.fn(async () => {}),
  deleteItemAsync: vi.fn(async () => {}),
}));

vi.mock('expo-local-authentication', () => ({
  hasHardwareAsync: vi.fn(async () => true),
  isEnrolledAsync: vi.fn(async () => true),
  supportedAuthenticationTypesAsync: vi.fn(async () => [1]), // Fingerprint
  authenticateAsync: vi.fn(async () => ({ success: true })),
  AuthenticationType: {
    FINGERPRINT: 1,
    FACIAL_RECOGNITION: 2,
    IRIS: 3,
  },
}));

import {
  checkBiometrics,
  authenticateWithBiometrics,
  isBiometricPunchRequired,
  setBiometricPunchRequired,
} from './biometrics';

describe('Biometrics Authentication Module (biometrics.ts)', () => {
  it('detects available biometric hardware on device', async () => {
    const status = await checkBiometrics();
    expect(status.hasHardware).toBe(true);
    expect(status.isEnrolled).toBe(true);
    expect(status.isAvailable).toBe(true);
    expect(status.biometryType).toBe('fingerprint');
  });

  it('authenticates user with biometric prompt successfully', async () => {
    const result = await authenticateWithBiometrics('Confirm Punch-In');
    expect(result.success).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it('reads and writes biometric punch preferences securely', async () => {
    const isRequired = await isBiometricPunchRequired();
    expect(isRequired).toBe(true);

    await setBiometricPunchRequired(false);
  });
});
