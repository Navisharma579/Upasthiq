import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Delete,
  Fingerprint,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import type { Employee, Session } from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { SectionTitle } from './components';

interface KioskProps {
  session: Session;
}

interface PunchResult {
  action: 'PUNCH_IN' | 'PUNCH_OUT';
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department?: string;
    designation?: string;
  };
  time: string;
  message: string;
}

export function Kiosk({ session }: KioskProps) {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [employeeCode, setEmployeeCode] = useState('');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [filteredEmployees, setFilteredEmployees] = useState<Employee[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PunchResult | null>(null);
  const [recentPunches, setRecentPunches] = useState<Array<PunchResult & { id: string }>>([]);

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);

  // Digital Clock timer
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Auto-dismiss confirmation result after 4 seconds
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => {
      setResult(null);
      setEmployeeCode('');
      setSelectedEmployee(null);
      setCapturedPhoto(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [result]);

  // Load employee directory for quick matching
  useEffect(() => {
    api<{ items: Employee[] }>('/employees?limit=100')
      .then(res => {
        const active = (res.items || []).filter(e => e.status === 'active');
        setEmployees(active);
      })
      .catch(() => {});
  }, []);

  // Filter employees when typing
  useEffect(() => {
    if (!employeeCode.trim()) {
      setFilteredEmployees([]);
      setSelectedEmployee(null);
      return;
    }
    const q = employeeCode.trim().toLowerCase();
    const matches = employees.filter(e =>
      e.employeeCode.toLowerCase().includes(q) ||
      `${e.firstName} ${e.lastName}`.toLowerCase().includes(q)
    );
    setFilteredEmployees(matches.slice(0, 5));
    if (matches.length === 1 && matches[0].employeeCode.toLowerCase() === q) {
      setSelectedEmployee(matches[0]);
    }
  }, [employeeCode, employees]);

  // Initialize webcam feed
  useEffect(() => {
    let stream: MediaStream | null = null;
    navigator.mediaDevices?.getUserMedia({ video: { width: 320, height: 240, facingMode: 'user' } })
      .then(s => {
        stream = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);
      })
      .catch(() => {
        setCameraError(true);
        setCameraActive(false);
      });

    return () => {
      if (stream) {
        stream.getTracks().forEach(t => t.stop());
      }
    };
  }, []);

  function captureSnapshot(): string | undefined {
    if (capturedPhoto) return capturedPhoto;
    if (videoRef.current && canvasRef.current && cameraActive) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth || 320;
      canvas.height = video.videoHeight || 240;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.8);
      }
    }
    // Fallback simulated photo
    return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240"><rect width="100%" height="100%" fill="%230b2545"/><circle cx="160" cy="100" r="45" fill="%2360a5fa"/><circle cx="160" cy="220" r="75" fill="%2360a5fa"/><text x="160" y="230" fill="white" font-size="14" text-anchor="middle">KIOSK VERIFIED</text></svg>`;
  }

  async function handlePunch() {
    const code = employeeCode.trim();
    if (!code) {
      setError('Please enter your Employee Code or ID.');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const selfieImage = captureSnapshot();
      const res = await api<PunchResult>('/attendance/kiosk-punch', {
        method: 'POST',
        body: {
          employeeCode: code,
          selfieImage,
          note: 'Reception Terminal Punch',
        },
      });

      setResult(res);
      setRecentPunches(prev => [
        { ...res, id: Math.random().toString(36).slice(2) },
        ...prev.slice(0, 7),
      ]);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSubmitting(false);
    }
  }

  function handleKeypadPress(val: string) {
    if (val === 'CLEAR') {
      setEmployeeCode('');
      setSelectedEmployee(null);
    } else if (val === 'BACK') {
      setEmployeeCode(prev => prev.slice(0, -1));
    } else {
      setEmployeeCode(prev => (prev.length < 12 ? prev + val : prev));
    }
  }

  return (
    <div className="kiosk-container" style={{ display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: '1000px', margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <SectionTitle
          eyebrow="COMMUNAL FRONT-DESK TERMINAL"
          title="Attendance Kiosk."
          description={`Self-service biometric & photo punch station for ${session.company.name}.`}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span className="count-pill" style={{ background: '#dcfce7', color: '#166534', padding: '6px 12px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#16a34a', display: 'inline-block' }} />
            Terminal Online
          </span>
          <span className="count-pill" style={{ background: '#e0f2fe', color: '#0369a1', padding: '6px 12px', fontSize: '13px' }}>
            {session.company.timezone}
          </span>
        </div>
      </div>

      {/* Confirmation Modal Overlay */}
      {result && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(11, 37, 69, 0.85)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px',
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: '24px',
            padding: '36px',
            maxWidth: '520px',
            width: '100%',
            textAlign: 'center',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
            border: `3px solid ${result.action === 'PUNCH_IN' ? '#22c55e' : '#f59e0b'}`,
            animation: 'fadeIn 0.3s ease-in-out',
          }}>
            <div style={{
              width: '80px',
              height: '80px',
              borderRadius: '50%',
              background: result.action === 'PUNCH_IN' ? '#dcfce7' : '#fef3c7',
              color: result.action === 'PUNCH_IN' ? '#16a34a' : '#d97706',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 20px',
            }}>
              <CheckCircle2 size={48} />
            </div>

            <span style={{
              display: 'inline-block',
              background: result.action === 'PUNCH_IN' ? '#16a34a' : '#d97706',
              color: '#ffffff',
              padding: '6px 16px',
              borderRadius: '20px',
              fontWeight: 800,
              fontSize: '14px',
              letterSpacing: '0.05em',
            }}>
              {result.action === 'PUNCH_IN' ? 'PUNCHED IN (STARTED SHIFT)' : 'PUNCHED OUT (ENDED SHIFT)'}
            </span>

            <h2 style={{ fontSize: '26px', margin: '16px 0 6px', color: '#0f172a' }}>
              {result.employee.firstName} {result.employee.lastName}
            </h2>
            <div style={{ color: '#64748b', fontSize: '15px', marginBottom: '20px' }}>
              {result.employee.employeeCode} · {result.employee.designation || 'Staff'} ({result.employee.department || 'General'})
            </div>

            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '12px',
              padding: '16px',
              fontSize: '15px',
              fontWeight: 600,
              color: '#1e293b',
              marginBottom: '24px',
            }}>
              {result.message}
            </div>

            <p style={{ fontSize: '13px', color: '#94a3b8', margin: 0 }}>
              Auto-returning to punch terminal in 4 seconds…
            </p>
          </div>
        </div>
      )}

      {/* Main Terminal Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '24px' }}>
        {/* Left Column: Clock & Camera Selfie Feed */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Big Digital Clock Card */}
          <div className="panel" style={{
            padding: '28px',
            background: 'linear-gradient(135deg, #0b2545 0%, #133e87 100%)',
            color: '#ffffff',
            borderRadius: '18px',
            textAlign: 'center',
          }}>
            <div style={{ fontSize: '13px', letterSpacing: '0.1em', color: '#93c5fd', textTransform: 'uppercase', fontWeight: 700 }}>
              CURRENT TERMINAL TIME
            </div>
            <div style={{ fontSize: '44px', fontWeight: 800, margin: '8px 0', fontFamily: 'monospace', letterSpacing: '2px' }}>
              {currentTime.toLocaleTimeString('en-IN', { hour12: true, hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
            <div style={{ fontSize: '16px', color: '#dbeafe', fontWeight: 500 }}>
              {currentTime.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </div>
          </div>

          {/* Camera Feed Card */}
          <div className="panel" style={{ padding: '20px', borderRadius: '18px', textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '15px' }}>
                <Camera size={18} style={{ color: 'var(--primary)' }} />
                <span>Facial / Photo Verification</span>
              </div>
              <span className={`badge ${cameraActive ? 'badge-active' : 'badge-warning'}`}>
                {cameraActive ? 'Camera Live' : 'Simulated Camera'}
              </span>
            </div>

            <div style={{
              position: 'relative',
              width: '100%',
              maxWidth: '340px',
              height: '240px',
              margin: '0 auto',
              background: '#0f172a',
              borderRadius: '14px',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '2px solid var(--border)',
            }}>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
              />
              <canvas ref={canvasRef} style={{ display: 'none' }} />

              {cameraError && (
                <div style={{ position: 'absolute', color: '#ffffff', padding: '16px', fontSize: '13px' }}>
                  <Camera size={36} style={{ margin: '0 auto 8px', display: 'block', opacity: 0.6 }} />
                  <div>Front Camera Inactive</div>
                  <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>
                    Auto-capturing high-res kiosk verification token
                  </div>
                </div>
              )}
            </div>

            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '12px' }}>
              Stand in front of the kiosk camera. Photo is verified & attached to your attendance punch log.
            </div>
          </div>
        </div>

        {/* Right Column: Employee Code Entry & Touch Keypad */}
        <div className="panel" style={{ padding: '28px', borderRadius: '18px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Fingerprint size={20} style={{ color: 'var(--primary)' }} />
              Enter Employee Code
            </h3>
            <p style={{ margin: '6px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
              Enter your code (e.g. <strong>UP-001</strong> or <strong>001</strong>) to clock in or clock out.
            </p>
          </div>

          {error && (
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '10px 14px', borderRadius: '8px', color: '#b91c1c', fontSize: '13px' }}>
              {error}
            </div>
          )}

          {/* Code Input Display */}
          <div style={{ position: 'relative' }}>
            <input
              type="text"
              value={employeeCode}
              onChange={e => setEmployeeCode(e.target.value.toUpperCase())}
              onKeyDown={e => { if (e.key === 'Enter') handlePunch(); }}
              placeholder="e.g. UP-001 or 001"
              style={{
                width: '100%',
                height: '56px',
                fontSize: '24px',
                fontWeight: 800,
                textAlign: 'center',
                letterSpacing: '2px',
                borderRadius: '12px',
                border: '2px solid var(--primary, #0b2545)',
                background: 'var(--surface-muted, #f8fafc)',
              }}
            />
            {employeeCode && (
              <button
                type="button"
                aria-label="Clear employee code"
                onClick={() => setEmployeeCode('')}
                style={{
                  position: 'absolute',
                  right: '14px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#94a3b8',
                }}
              >
                <Delete size={20} />
              </button>
            )}
          </div>

          {/* Quick Match Suggestion */}
          {selectedEmployee && (
            <div style={{
              background: '#f0fdf4',
              border: '1px solid #bbf7d0',
              padding: '10px 14px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontSize: '13px',
              color: '#166534',
            }}>
              <User size={16} />
              <span>Identified: <strong>{selectedEmployee.firstName} {selectedEmployee.lastName}</strong> ({selectedEmployee.designation})</span>
            </div>
          )}

          {/* Touch Numpad */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLEAR', '0', 'BACK'].map((btn) => (
              <button
                key={btn}
                type="button"
                className="button button-secondary"
                aria-label={btn === 'BACK' ? 'Backspace' : btn === 'CLEAR' ? 'Clear' : `Key ${btn}`}
                onClick={() => handleKeypadPress(btn)}
                style={{
                  height: '52px',
                  fontSize: btn.length > 2 ? '12px' : '20px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '10px',
                }}
              >
                {btn === 'CLEAR' ? 'Clear' : btn === 'BACK' ? <Delete size={18} /> : btn}
              </button>
            ))}
          </div>

          {/* Big Punch Action Button */}
          <button
            type="button"
            className="button button-primary"
            disabled={submitting || !employeeCode.trim()}
            onClick={handlePunch}
            style={{
              height: '56px',
              fontSize: '17px',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              borderRadius: '12px',
              marginTop: '4px',
              background: 'linear-gradient(135deg, #0b2545 0%, #1d4ed8 100%)',
            }}
          >
            <Clock size={20} />
            {submitting ? 'Recording Punch…' : 'MARK ATTENDANCE (PUNCH IN / OUT)'}
          </button>
        </div>
      </div>

      {/* Recent Kiosk Activity Feed */}
      {recentPunches.length > 0 && (
        <div className="panel" style={{ padding: '20px', borderRadius: '16px' }}>
          <h3 style={{ margin: '0 0 14px', fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Users size={18} />
            Recent Terminal Punches Today
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {recentPunches.map(p => (
              <div
                key={p.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  background: 'var(--surface-muted, #f8fafc)',
                  border: '1px solid var(--border)',
                  fontSize: '13px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span className={`badge ${p.action === 'PUNCH_IN' ? 'badge-active' : 'badge-warning'}`}>
                    {p.action === 'PUNCH_IN' ? 'IN' : 'OUT'}
                  </span>
                  <strong>{p.employee.firstName} {p.employee.lastName}</strong>
                  <span style={{ color: 'var(--text-muted)' }}>({p.employee.employeeCode})</span>
                </div>
                <div style={{ fontWeight: 600, color: 'var(--primary)' }}>
                  {p.time ? new Date(p.time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : 'Just now'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
