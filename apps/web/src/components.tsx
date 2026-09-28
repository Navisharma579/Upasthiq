import { LoaderCircle, AlertCircle, ArrowUpRight, Users, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AuditEvent, Employee } from '@upasthiq/contracts';
import { formatDate, humanize, initials } from './format';

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand" style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
      <img
        src="/logo.png"
        alt="Upasthiq"
        style={{
          width: compact ? '32px' : '38px',
          height: compact ? '32px' : '38px',
          borderRadius: '8px',
          objectFit: 'contain',
          backgroundColor: '#ffffff',
          boxShadow: '0 1px 3px rgba(0,0,0,0.12)',
        }}
      />
      {!compact && (
        <span style={{ fontSize: '1.25rem', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--navy, #102B55)' }}>
          Upasthiq<span className="brand-dot" style={{ color: '#16a34a' }}>.</span>
        </span>
      )}
    </div>
  );
}
export function Loading({ label = 'Loading your workspace…' }: { label?: string }) { return <div className="loading" role="status"><LoaderCircle className="spin" size={22}/><span>{label}</span></div>; }
export function ErrorNotice({ message, retry }: { message: string; retry?: () => void }) { return <div className="error-notice" role="alert"><AlertCircle size={18}/><span>{message}</span>{retry && <button type="button" onClick={retry}>Try again</button>}</div>; }
export function Empty({ title, description, action }: { title: string; description: string; action?: ReactNode }) { return <div className="empty"><span className="empty-icon"><Users size={26}/></span><h3>{title}</h3><p>{description}</p>{action}</div>; }
export function Badge({ status }: { status: string }) { return <span className={`badge badge-${status}`}><i/>{humanize(status)}</span>; }
export function Avatar({ name, small = false }: { name: string; small?: boolean }) { const hue = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 4; return <span className={`avatar avatar-${hue}${small ? ' avatar-small' : ''}`}>{initials(name)}</span>; }
export function Person({ employee }: { employee: Employee }) { return <div className="person"><Avatar name={`${employee.firstName} ${employee.lastName}`}/><div><strong>{employee.firstName} {employee.lastName}</strong><span>{employee.email}</span></div></div>; }
export function ActivityList({ items }: { items: AuditEvent[] }) { return items.length ? <div className="activity-list">{items.map(item => <div className="activity-item" key={item.id}><span className="activity-dot"/><div><strong>{humanize(item.action)}</strong><p>{item.actorName} <span>·</span> {item.targetLabel}</p><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</time></div></div>)}</div> : <p className="quiet-note">Workspace activity will appear here as your team gets started.</p>; }
export function SectionTitle({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description: string; action?: ReactNode }) { return <div className="section-title"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1><p>{description}</p></div>{action}</div>; }
export function Field({ label, error, children, hint }: { label: string; error?: string; children: ReactNode; hint?: string }) { return <label className={`field${error ? ' field-error' : ''}`}><span>{label}</span>{children}{error ? <small role="alert">{error}</small> : hint ? <small>{hint}</small> : null}</label>; }
export function Drawer({ title, subtitle, children, close }: { title: string; subtitle: string; children: ReactNode; close: () => void }) { return <div className="drawer-backdrop" onClick={event => { if (event.target === event.currentTarget) close(); }}><section className="drawer" role="dialog" aria-modal="true" aria-label={title} onKeyDown={event => { if (event.key === 'Escape') close(); }}><div className="drawer-header"><div><h2>{title}</h2><p>{subtitle}</p></div><button className="icon-button" aria-label="Close panel" onClick={close}><X size={20}/></button></div>{children}</section></div>; }
export function DatePill() { return <span className="date-pill"><span className="live-dot"/>{formatDate(new Date().toISOString())}</span>; }
export function ArrowLink({ children, onClick }: { children: ReactNode; onClick: () => void }) { return <button className="text-button" onClick={onClick}>{children}<ArrowUpRight size={16}/></button>; }
