import { describe, expect, it } from 'vitest';
import { invitationToken, validateEmail, validateMfa, validatePassword, validatePhone } from './validation';

describe('mobile input validation', () => {
  it('rejects malformed login identifiers without over-restricting valid emails', () => {
    expect(validateEmail(' worker+branch@example.co.in ')).toBeUndefined();
    expect(validateEmail('worker@')).toBeDefined();
    expect(validateEmail('worker @example.com')).toBeDefined();
  });
  it('enforces password length boundaries for account creation', () => {
    expect(validatePassword('a'.repeat(11))).toBeDefined();
    expect(validatePassword('a'.repeat(12))).toBeUndefined();
    expect(validatePassword('a'.repeat(128))).toBeUndefined();
    expect(validatePassword('a'.repeat(129))).toBeDefined();
  });
  it('allows a cleared phone field and rejects script characters', () => {
    expect(validatePhone('')).toBeUndefined();
    expect(validatePhone('+91 98765 43210')).toBeUndefined();
    expect(validatePhone('<script>')).toBeDefined();
  });
  it('preserves leading zeroes in authenticator codes', () => {
    expect(validateMfa('001234')).toBeUndefined();
    expect(validateMfa('12345')).toBeDefined();
    expect(validateMfa('12345x')).toBeDefined();
  });
  it('accepts invitation tokens and extracts them from activation links', () => {
    expect(invitationToken(' raw-token ')).toBe('raw-token');
    expect(invitationToken('http://localhost:5173/activate?token=secure-token')).toBe('secure-token');
    expect(invitationToken('https://example.com/activate')).toBe('');
  });
});
