import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { ArrowRight, Building2, Eye, EyeOff, ShieldCheck, Users, Check } from 'lucide-react';
import type { Session } from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { Brand, ErrorNotice, Field } from './components';

export function Auth({ onSession }: { onSession: (session: Session) => void }) {
  const queryParams = new URLSearchParams(window.location.search);
  const token = queryParams.get('token');
  const activating = window.location.pathname === '/activate' && Boolean(token);
  const resetting = window.location.pathname === '/reset-password' && Boolean(token);

  const [mode, setMode] = useState<'login' | 'forgot'>(resetting ? 'login' : 'login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resetLink, setResetLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [values, setValues] = useState({ name: '', email: '', password: '', confirmPassword: '', companyId: '' });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');

    try {
      if (mode === 'forgot') {
        const res = await api<{ ok: boolean; resetUrl?: string; message: string }>('/auth/forgot-password', {
          method: 'POST',
          body: { email: values.email.trim() },
        });
        setNotice(res.message || 'Password reset link generated.');
        if (res.resetUrl) setResetLink(res.resetUrl);
        return;
      }

      if (resetting) {
        if (values.password !== values.confirmPassword) {
          setError('Passwords do not match.');
          return;
        }
        if (values.password.length < 6) {
          setError('Password must be at least 6 characters.');
          return;
        }
        const session = await api<Session>('/auth/reset-password', {
          method: 'POST',
          body: { token, password: values.password, client: 'web' },
        });
        window.history.replaceState({}, '', '/');
        onSession(session);
        return;
      }

      if (activating) {
        const session = await api<Session>('/invitations/accept', {
          method: 'POST',
          body: { token, name: values.name.trim(), password: values.password, client: 'web' },
        });
        window.history.replaceState({}, '', '/');
        onSession(session);
        return;
      }

      // Normal login
      const payload = {
        email: values.email.trim(),
        password: values.password,
        ...(values.companyId.trim() ? { companyId: values.companyId.trim() } : {}),
        client: 'web',
      };
      const session = await api<Session>('/auth/login', { method: 'POST', body: payload });
      window.history.replaceState({}, '', '/');
      onSession(session);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  function input(key: keyof typeof values) {
    return {
      value: values[key],
      onChange: (event: ChangeEvent<HTMLInputElement>) => setValues({ ...values, [key]: event.target.value }),
    };
  }

  return (
    <div className="auth-layout">
      <aside className="auth-story">
        <Brand />
        <div className="story-content">
          <span className="story-tag"><span /> YOUR PEOPLE WORKSPACE</span>
          <h1>Good work starts<br />with your people.</h1>
          <p>A connected home for your workday.<br />Your team. Your attendance. Your progress.</p>
          <div className="story-illustration" aria-hidden="true">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="illustration-center"><Users size={43} /></div>
            <span className="illustration-chip chip-one"><Building2 size={18} /> One connected workplace</span>
            <span className="illustration-chip chip-two"><ShieldCheck size={18} /> Access built around your role</span>
            <span className="illustration-dot dot-one" />
            <span className="illustration-dot dot-two" />
          </div>
        </div>
        <div className="story-footer">Built for a better workday.<span>UPASTHIQ</span></div>
      </aside>

      <main className="auth-main">
        <div className="auth-mobile-brand"><Brand /></div>
        <div className="auth-form-wrap">
          <span className="eyebrow">
            {resetting ? 'ACCOUNT RECOVERY' : activating ? 'WELCOME TO UPASTHIQ' : mode === 'forgot' ? 'FORGOT PASSWORD' : 'WELCOME TO UPASTHIQ'}
          </span>
          <h2>
            {resetting
              ? 'Set a new password.'
              : activating
              ? 'You’re invited.'
              : mode === 'forgot'
              ? 'Reset your password.'
              : 'Sign in to your workspace.'}
          </h2>
          <p className="auth-description">
            {resetting
              ? 'Enter your new password to regain access to your account.'
              : activating
              ? 'Set up your account to join your team.'
              : mode === 'forgot'
              ? 'Enter your registered work email to receive password reset instructions.'
              : 'Use the account provided by your administrator.'}
          </p>

          {error && <ErrorNotice message={error} />}

          {notice && (
            <div className="success-notice" role="status" style={{ marginBottom: '20px' }}>
              <Check size={17} />
              <div>
                <strong>{notice}</strong>
                {resetLink && (
                  <div style={{ marginTop: '10px' }}>
                    <p className="quiet-note" style={{ margin: '0 0 8px 0' }}>Development reset link:</p>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <a href={resetLink} className="button button-primary" style={{ fontSize: '13px', padding: '6px 12px' }}>
                        Open reset link
                      </a>
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ fontSize: '13px', padding: '6px 12px' }}
                        onClick={() => {
                          navigator.clipboard.writeText(resetLink);
                          setCopied(true);
                          setTimeout(() => setCopied(false), 2000);
                        }}
                      >
                        {copied ? 'Copied!' : 'Copy link'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <form onSubmit={submit} className="auth-form">
            {mode === 'forgot' ? (
              <>
                <Field label="Work email">
                  <input
                    type="email"
                    required
                    maxLength={254}
                    autoComplete="email"
                    placeholder="name@company.com"
                    autoFocus
                    {...input('email')}
                  />
                </Field>
                <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ flex: 1 }}
                    onClick={() => { setMode('login'); setError(''); setNotice(''); }}
                  >
                    Back to sign in
                  </button>
                  <button className="button button-primary auth-submit" style={{ flex: 1 }} disabled={busy}>
                    {busy ? 'Generating…' : 'Get reset link'}
                    <ArrowRight size={18} />
                  </button>
                </div>
              </>
            ) : resetting ? (
              <>
                <Field label="New password" hint="At least 6 characters.">
                  <span className="password-field">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="Enter new password"
                      autoFocus
                      {...input('password')}
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </span>
                </Field>
                <Field label="Confirm new password">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    maxLength={128}
                    autoComplete="new-password"
                    placeholder="Confirm new password"
                    {...input('confirmPassword')}
                  />
                </Field>
                <button className="button button-primary auth-submit" disabled={busy}>
                  {busy ? 'Updating…' : 'Update password & sign in'}
                  <ArrowRight size={18} />
                </button>
              </>
            ) : (
              <>
                {activating ? (
                  <Field label="Your full name">
                    <input required maxLength={120} autoComplete="name" placeholder="First and last name" {...input('name')} />
                  </Field>
                ) : (
                  <Field label="Work email">
                    <input type="email" required maxLength={254} autoComplete="email" placeholder="you@company.com" {...input('email')} />
                  </Field>
                )}

                <Field label="Password" hint={activating ? 'At least 12 characters.' : undefined}>
                  <span className="password-field">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={activating ? 12 : 1}
                      maxLength={128}
                      autoComplete={activating ? 'new-password' : 'current-password'}
                      placeholder={activating ? 'Create a strong password' : 'Enter your password'}
                      {...input('password')}
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </span>
                </Field>

                {!activating && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '-6px', marginBottom: '8px' }}>
                    <button
                      type="button"
                      className="text-button"
                      style={{ fontSize: '13px', color: 'var(--primary, #0284c7)' }}
                      onClick={() => { setMode('forgot'); setError(''); setNotice(''); }}
                    >
                      Forgot password?
                    </button>
                  </div>
                )}

                {!activating && (
                  <details className="tenant-disclosure">
                    <summary>Part of more than one company?</summary>
                    <Field label="Company ID" hint="Only needed when your email belongs to multiple workspaces.">
                      <input {...input('companyId')} placeholder="Company ID from your administrator" />
                    </Field>
                  </details>
                )}

                <button className="button button-primary auth-submit" disabled={busy}>
                  {busy ? 'Please wait…' : activating ? 'Join your team' : 'Sign in'}
                  <ArrowRight size={18} />
                </button>
              </>
            )}
          </form>

          {mode === 'login' && !activating && !resetting && (
            <p className="auth-switch">Need access? Contact your administrator.</p>
          )}

          <div className="auth-security">
            <ShieldCheck size={17} />
            <span>Your access is limited to your assigned role.</span>
          </div>
        </div>
        <div className="auth-bottom">
          <span>Upasthiq · People and attendance</span>
          <span>Web + mobile, connected.</span>
        </div>
      </main>
    </div>
  );
}

export function Mfa({ session, onSession, logout }: { session: Session; onSession: (session: Session) => void; logout: () => void }) {
  const [enrollment, setEnrollment] = useState<{secret: string; uri: string} | null>(null);
  const [code, setCode] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function enroll() { setError(''); setBusy(true); try { setEnrollment(await api('/auth/mfa/enroll', { method: 'POST' })); } catch (error) { setError(messageOf(error)); } finally { setBusy(false); } }
  async function verify(event: FormEvent) { event.preventDefault(); setError(''); setBusy(true); try { onSession(await api<Session>('/auth/mfa/verify', { method: 'POST', body: { code } })); } catch (error) { setError(messageOf(error)); } finally { setBusy(false); } }
  return <main className="mfa-page"><Brand/><section className="mfa-card"><span className="empty-icon"><ShieldCheck size={30}/></span><span className="eyebrow">ONE MORE STEP</span><h1>{session.user.mfaEnabled ? 'Verify it’s you.' : 'Protect your workspace.'}</h1><p>{session.user.mfaEnabled ? 'Enter the six-digit code from your authenticator app.' : 'Your role requires two-factor authentication. Connect an authenticator app to keep your team’s information protected.'}</p>{error && <ErrorNotice message={error}/>}<p className="quiet-note">Signed in as {session.user.email}</p>{!session.user.mfaEnabled && !enrollment && <button className="button button-primary" disabled={busy} onClick={enroll}>{busy ? 'Setting up…' : 'Set up authenticator'}<ArrowRight size={16}/></button>}{enrollment && <div className="mfa-enrollment"><p>In your authenticator app, add a time-based account using this setup key:</p><code className="setup-key">{enrollment.secret}</code><a className="text-button" href={enrollment.uri}>Open authenticator app <ArrowRight size={14}/></a><p className="quiet-note">Keep this key private. It will not be shown again after verification.</p></div>}{(session.user.mfaEnabled || enrollment) && <form onSubmit={verify}><Field label="Authentication code"><input className="code-input" autoFocus required pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ''))}/></Field><button className="button button-primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify and continue'}<Check size={17}/></button></form>}<button className="text-button mfa-signout" onClick={logout}>Sign out</button></section></main>;
}
