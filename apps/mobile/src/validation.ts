export function validateEmail(value: string): string | undefined {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
    ? undefined : 'Enter a valid email address.';
}

export function validatePassword(value: string): string | undefined {
  if (value.length < 12 || value.length > 128) return 'Use a password with 12–128 characters.';
  return undefined;
}

export function validatePhone(value: string): string | undefined {
  return !value.trim() || /^\+?[0-9 ()-]{7,25}$/.test(value.trim())
    ? undefined : 'Enter a phone number with 7–25 digits, spaces, brackets or dashes.';
}

export function validateMfa(value: string): string | undefined {
  return /^\d{6}$/.test(value.trim()) ? undefined : 'Enter the six-digit code from your authenticator.';
}

export function initials(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'U';
}

export function readableStatus(value: string): string {
  return value.replaceAll('_', ' ').replace(/^./, char => char.toUpperCase());
}

export function invitationToken(value: string): string {
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  try { return new URL(trimmed).searchParams.get('token') ?? ''; }
  catch { return ''; }
}
