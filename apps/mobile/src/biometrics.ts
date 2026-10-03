import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const BIOMETRIC_PUNCH_KEY = 'upasthiq_biometric_punch_enabled';
const BIOMETRIC_LOCK_KEY = 'upasthiq_biometric_lock_enabled';

export interface BiometricStatus {
  isAvailable: boolean;
  hasHardware: boolean;
  isEnrolled: boolean;
  biometryType?: 'fingerprint' | 'facial' | 'iris' | 'none';
}

/**
 * Dynamically resolves LocalAuthentication to support both native devices
 * and graceful fallback on web/emulators without crashing.
 */
async function getLocalAuth() {
  if (Platform.OS === 'web') return null;
  try {
    const LocalAuth = await import('expo-local-authentication');
    return LocalAuth;
  } catch {
    return null;
  }
}

export async function checkBiometrics(): Promise<BiometricStatus> {
  const LocalAuth = await getLocalAuth();
  if (!LocalAuth) {
    return {
      isAvailable: false,
      hasHardware: false,
      isEnrolled: false,
      biometryType: 'none',
    };
  }

  try {
    const hasHardware = await LocalAuth.hasHardwareAsync();
    const isEnrolled = await LocalAuth.isEnrolledAsync();
    const types = await LocalAuth.supportedAuthenticationTypesAsync();

    let biometryType: BiometricStatus['biometryType'] = 'none';
    if (types.includes(LocalAuth.AuthenticationType.FACIAL_RECOGNITION)) {
      biometryType = 'facial';
    } else if (types.includes(LocalAuth.AuthenticationType.FINGERPRINT)) {
      biometryType = 'fingerprint';
    } else if (types.includes(LocalAuth.AuthenticationType.IRIS)) {
      biometryType = 'iris';
    }

    return {
      isAvailable: hasHardware && isEnrolled,
      hasHardware,
      isEnrolled,
      biometryType,
    };
  } catch {
    return {
      isAvailable: false,
      hasHardware: false,
      isEnrolled: false,
      biometryType: 'none',
    };
  }
}

export async function authenticateWithBiometrics(
  reason = 'Verify your identity for Upasthiq'
): Promise<{ success: boolean; error?: string }> {
  const LocalAuth = await getLocalAuth();
  if (!LocalAuth) {
    // Graceful fallback for non-native/web
    return { success: true };
  }

  try {
    const hasHardware = await LocalAuth.hasHardwareAsync();
    const isEnrolled = await LocalAuth.isEnrolledAsync();

    if (!hasHardware || !isEnrolled) {
      return { success: true }; // Skip if not available on device
    }

    const result = await LocalAuth.authenticateAsync({
      promptMessage: reason,
      cancelLabel: 'Cancel',
      fallbackLabel: 'Use Device PIN',
      disableDeviceFallback: false,
    });

    if (result.success) {
      return { success: true };
    } else {
      return {
        success: false,
        error: result.error || 'Biometric authentication was cancelled or failed.',
      };
    }
  } catch (err: any) {
    return { success: false, error: err.message || 'Authentication error' };
  }
}

export async function isBiometricPunchRequired(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const val = await SecureStore.getItemAsync(BIOMETRIC_PUNCH_KEY);
    return val === 'true';
  } catch {
    return false;
  }
}

export async function setBiometricPunchRequired(enabled: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await SecureStore.setItemAsync(BIOMETRIC_PUNCH_KEY, enabled ? 'true' : 'false');
  } catch {}
}

export async function isAppLockEnabled(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const val = await SecureStore.getItemAsync(BIOMETRIC_LOCK_KEY);
    return val === 'true';
  } catch {
    return false;
  }
}

export async function setAppLockEnabled(enabled: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await SecureStore.setItemAsync(BIOMETRIC_LOCK_KEY, enabled ? 'true' : 'false');
  } catch {}
}
