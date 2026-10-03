import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { checkPassword, decryptSecret, encryptSecret, hashPassword, newTotpSecret, totpAt, verifyTotp } from './security.js';
import { emptyState, Store } from './store.js';

const MFA_TEST_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('Authentication & Security Practical Verification & Manual Audit', () => {
  it('1. Cryptographic Password Hashing & Verification', async () => {
    const pwd = 'StrongPassword#2026';
    const hashed = await hashPassword(pwd);
    expect(hashed).toMatch(/^scrypt:[a-f0-9]+:[a-f0-9]+$/);

    // Valid password check
    const isValid = await checkPassword(pwd, hashed);
    expect(isValid).toBe(true);

    // Invalid password check
    const isWrong = await checkPassword('WrongPassword#123', hashed);
    expect(isWrong).toBe(false);

    // Malformed hash checks
    expect(await checkPassword(pwd, 'invalid:hash')).toBe(false);
    expect(await checkPassword(pwd, 'bcrypt:123:456')).toBe(false);
    expect(await checkPassword(pwd, '')).toBe(false);
  });

  it('2. AES-256-GCM Secret Encryption & TOTP Verification', () => {
    const secret = newTotpSecret();
    expect(secret.length).toBeGreaterThanOrEqual(16);

    // Encrypt & Decrypt
    const encrypted = encryptSecret(secret, MFA_TEST_KEY);
    expect(encrypted.split(':')).toHaveLength(3); // iv:tag:ciphertext

    const decrypted = decryptSecret(encrypted, MFA_TEST_KEY);
    expect(decrypted).toBe(secret);

    // TOTP Code generation and verification
    const now = Date.now();
    const currentStep = Math.floor(now / 30000);
    const code = totpAt(secret, currentStep);

    // Verify valid code
    const verifiedStep = verifyTotp(secret, code, now, -1);
    expect(verifiedStep).toBe(currentStep);

    // Anti-Replay test: verifiedStep <= lastStep should fail
    const replayStep = verifyTotp(secret, code, now, currentStep);
    expect(replayStep).toBeUndefined();

    // Wrong code test
    expect(verifyTotp(secret, '000000', now, -1)).toBeUndefined();
  });

  it('3. Full Authentication Lifecycle: Login, CSRF, MFA & Logout', async () => {
    const store = new Store(emptyState());
    const app = await buildApp({ store, mfaEncryptionKey: MFA_TEST_KEY, demoMode: true });

    // Seed Owner User
    const passwordHash = await hashPassword('AdminPass#123456');
    await store.transaction(async state => {
      state.companies.push({ id: 'comp-1', name: 'Test Corp', timezone: 'Asia/Kolkata', currency: 'INR', active: true });
      state.users.push({ id: 'user-1', name: 'Super Admin', email: 'owner@testcorp.com', passwordHash, active: true });
      state.memberships.push({ id: 'mem-1', companyId: 'comp-1', userId: 'user-1', role: 'owner', active: true });
    });

    // 3a. Invalid Credentials Login
    const failedLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'owner@testcorp.com', password: 'WrongPassword', client: 'web' },
    });
    expect(failedLogin.statusCode).toBe(401);
    expect(failedLogin.json().code).toBe('INVALID_CREDENTIALS');

    // 3b. Successful Web Login
    const webLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'owner@testcorp.com', password: 'AdminPass#123456', client: 'web' },
    });
    expect(webLogin.statusCode).toBe(200);
    const loginData = webLogin.json();
    expect(loginData.user.email).toBe('owner@testcorp.com');
    expect(loginData.csrfToken).toBeDefined();

    // Check Set-Cookie header
    const cookies = webLogin.cookies;
    const sessionCookie = cookies.find(c => c.name === 'upasthiq_session');
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie?.httpOnly).toBe(true);

    const csrfToken = loginData.csrfToken;
    const cookieHeader = `upasthiq_session=${sessionCookie?.value}`;

    // 3c. CSRF Protection Check on State-Mutating Web Request
    // Request WITHOUT CSRF token should be rejected (HTTP 403)
    const csrfMissing = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie: cookieHeader },
    });
    expect(csrfMissing.statusCode).toBe(403);
    expect(csrfMissing.json().code).toBe('CSRF_REQUIRED');

    // Request WITH WRONG CSRF token should be rejected (HTTP 403)
    const csrfWrong = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie: cookieHeader, 'x-csrf-token': 'invalid-csrf-token' },
    });
    expect(csrfWrong.statusCode).toBe(403);
    expect(csrfWrong.json().code).toBe('CSRF_REQUIRED');

    // Request WITH VALID CSRF token should succeed
    const meRes = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { cookie: cookieHeader },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.email).toBe('owner@testcorp.com');

    // 3d. Mobile Authentication via Bearer Token
    const mobileLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'owner@testcorp.com', password: 'AdminPass#123456', client: 'mobile' },
    });
    expect(mobileLogin.statusCode).toBe(200);
    const mobileToken = mobileLogin.json().token;
    expect(mobileToken).toBeDefined();

    // Mobile request using Bearer header (no CSRF header needed)
    const mobileMe = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { authorization: `Bearer ${mobileToken}` },
    });
    expect(mobileMe.statusCode).toBe(200);
    expect(mobileMe.json().user.email).toBe('owner@testcorp.com');

    // 3e. MFA Enrollment & Enforcement
    // Enroll MFA
    const enrollRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/mfa/enroll',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
    });
    expect(enrollRes.statusCode).toBe(200);
    const totpSecret = enrollRes.json().secret;
    expect(totpSecret).toBeDefined();

    // Generate valid TOTP code and verify
    const currentStep = Math.floor(Date.now() / 30000);
    const totpCode = totpAt(totpSecret, currentStep);

    const verifyRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/mfa/verify',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
      payload: { code: totpCode },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().user.mfaEnabled).toBe(true);

    // Replay TOTP code should fail
    const verifyReplay = await app.inject({
      method: 'POST',
      url: '/v1/auth/mfa/verify',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
      payload: { code: totpCode },
    });
    expect(verifyReplay.statusCode).toBe(400);
    expect(verifyReplay.json().code).toBe('MFA_INVALID');

    // 3f. Logout & Session Destruction
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken },
    });
    expect(logoutRes.statusCode).toBe(200);

    // Access after logout should return HTTP 401 SESSION_EXPIRED
    const postLogoutMe = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { cookie: cookieHeader },
    });
    expect(postLogoutMe.statusCode).toBe(401);
  });

  it('4. Password Reset Workflow', async () => {
    const store = new Store(emptyState());
    const app = await buildApp({ store, demoMode: true });

    const passwordHash = await hashPassword('OriginalPass#123');
    await store.transaction(async state => {
      state.companies.push({ id: 'comp-1', name: 'Test Corp', timezone: 'Asia/Kolkata', currency: 'INR', active: true });
      state.users.push({ id: 'user-1', name: 'Alice Smith', email: 'alice@testcorp.com', passwordHash, active: true });
      state.memberships.push({ id: 'mem-1', companyId: 'comp-1', userId: 'user-1', role: 'employee', active: true });
    });

    // 4a. Forgot Password Request
    const forgotRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/forgot-password',
      payload: { email: 'alice@testcorp.com' },
    });
    expect(forgotRes.statusCode).toBe(200);
    const resetUrl: string = forgotRes.json().resetUrl;
    expect(resetUrl).toContain('reset-password?token=');
    const token = new URL(resetUrl).searchParams.get('token')!;

    // 4b. Forgot Password for Non-existent Email (User Enumeration Defense)
    const forgotUnknown = await app.inject({
      method: 'POST',
      url: '/v1/auth/forgot-password',
      payload: { email: 'nonexistent@testcorp.com' },
    });
    expect(forgotUnknown.statusCode).toBe(200);
    expect(forgotUnknown.json().resetUrl).toBeUndefined();

    // 4c. Reset Password with Valid Token
    const resetRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/reset-password',
      payload: { token, password: 'NewPassword#2026', client: 'web' },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.json().user.email).toBe('alice@testcorp.com');

    // 4d. Token Reuse Prevention
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/v1/auth/reset-password',
      payload: { token, password: 'AnotherPassword#2026', client: 'web' },
    });
    expect(reuseRes.statusCode).toBe(400);
    expect(reuseRes.json().code).toBe('INVALID_TOKEN');

    // 4e. Login with New Password
    const newLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'alice@testcorp.com', password: 'NewPassword#2026', client: 'web' },
    });
    expect(newLogin.statusCode).toBe(200);
  });

  it('5. Tenant Isolation & Role-Based Access Control (RBAC)', async () => {
    const store = new Store(emptyState());
    const app = await buildApp({ store, demoMode: true });

    const pwdHash = await hashPassword('UserPass#123456');

    await store.transaction(async state => {
      // Company 1
      state.companies.push({ id: 'comp-1', name: 'Company Alpha', timezone: 'Asia/Kolkata', currency: 'INR', active: true });
      state.users.push({ id: 'user-owner-1', name: 'Owner Alpha', email: 'owner@alpha.com', passwordHash: pwdHash, active: true });
      state.memberships.push({ id: 'mem-owner-1', companyId: 'comp-1', userId: 'user-owner-1', role: 'owner', active: true });

      state.users.push({ id: 'user-emp-1', name: 'Emp Alpha', email: 'emp@alpha.com', passwordHash: pwdHash, active: true });
      state.employees.push({
        id: 'emp-doc-1', companyId: 'comp-1', employeeCode: 'EMP001', firstName: 'Emp', lastName: 'Alpha', email: 'emp@alpha.com',
        department: 'Engineering', designation: 'Developer', employmentType: 'full_time', joinedOn: '2026-01-01', status: 'active', office: 'Headquarters',
        version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z'
      });
      state.memberships.push({ id: 'mem-emp-1', companyId: 'comp-1', userId: 'user-emp-1', employeeId: 'emp-doc-1', role: 'employee', active: true });

      // Company 2
      state.companies.push({ id: 'comp-2', name: 'Company Beta', timezone: 'Asia/Kolkata', currency: 'INR', active: true });
      state.users.push({ id: 'user-owner-2', name: 'Owner Beta', email: 'owner@beta.com', passwordHash: pwdHash, active: true });
      state.memberships.push({ id: 'mem-owner-2', companyId: 'comp-2', userId: 'user-owner-2', role: 'owner', active: true });
    });

    // Login as Employee Alpha
    const empLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'emp@alpha.com', password: 'UserPass#123456', client: 'web' },
    });
    const empSessionCookie = empLogin.cookies.find(c => c.name === 'upasthiq_session')!.value;
    const empCookieHeader = `upasthiq_session=${empSessionCookie}`;
    const empCsrf = empLogin.json().csrfToken;

    // 5a. Employee Restricted from Admin Route
    const empAdminAccess = await app.inject({
      method: 'GET',
      url: '/v1/admins',
      headers: { cookie: empCookieHeader },
    });
    expect(empAdminAccess.statusCode).toBe(403);
    expect(empAdminAccess.json().code).toBe('FORBIDDEN');

    // 5b. Employee Restricted from Creating Employees
    const empCreateEmp = await app.inject({
      method: 'POST',
      url: '/v1/employees',
      headers: { cookie: empCookieHeader, 'x-csrf-token': empCsrf },
      payload: {
        employeeCode: 'HACK001', firstName: 'Attacker', lastName: 'X', email: 'hack@alpha.com',
        department: 'Eng', designation: 'Dev', employmentType: 'full_time', joinedOn: '2026-01-01', status: 'active', office: 'HQ'
      }
    });
    expect(empCreateEmp.statusCode).toBe(403);
    expect(empCreateEmp.json().code).toBe('FORBIDDEN');

    // Login as Owner Beta (Company 2)
    const betaLogin = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'owner@beta.com', password: 'UserPass#123456', client: 'web' },
    });
    const betaSessionCookie = betaLogin.cookies.find(c => c.name === 'upasthiq_session')!.value;
    const betaCookieHeader = `upasthiq_session=${betaSessionCookie}`;

    // 5c. Tenant Isolation: Owner Beta attempts to access Company Alpha employee (emp-doc-1)
    const crossTenantGet = await app.inject({
      method: 'GET',
      url: '/v1/employees/emp-doc-1',
      headers: { cookie: betaCookieHeader },
    });
    expect(crossTenantGet.statusCode).toBe(404);
    expect(crossTenantGet.json().code).toBe('NOT_FOUND');
  });

  it('6. Security Headers Verification', async () => {
    const store = new Store(emptyState());
    const app = await buildApp({ store, demoMode: true });

    const res = await app.inject({
      method: 'GET',
      url: '/v1/health/live',
    });

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-frame-options']).toBe('DENY');
  });
});
