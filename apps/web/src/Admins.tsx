import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Plus, ShieldCheck } from 'lucide-react';
import { api, messageOf } from './api';
import { Avatar, Drawer, Empty, ErrorNotice, Field, Loading, SectionTitle } from './components';

interface AdminAccount { id: string; name: string; email: string; role: 'hr'; active: boolean; }

export function Admins() {
  const [items, setItems] = useState<AdminAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [creating, setCreating] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    api<{items: AdminAccount[]}>('/admins', { signal: controller.signal })
      .then(data => setItems(data.items))
      .catch(error => { if (error.name !== 'AbortError') setError(messageOf(error)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);
  return <>
    <SectionTitle eyebrow="ACCESS MANAGEMENT" title="Sub Admins" description="Delegate employee administration to trusted members of your team." action={<button className="button button-primary" onClick={() => setCreating(true)}><Plus size={17}/>Add sub admin</button>}/>
    {notice && <div className="success-notice" role="status"><Check size={17}/><span>{notice}</span></div>}
    {error && <ErrorNotice message={error} retry={() => setRevision(revision + 1)}/>}
    <section className="panel"><div className="panel-header"><div><h2>Administrative accounts</h2><p>Only a Super Admin can create Sub Admin accounts.</p></div><ShieldCheck size={20}/></div>
      {loading ? <Loading label="Loading administrative accounts…"/> : items.length ? <div className="table-scroll"><table><thead><tr><th>Name</th><th>Work email</th><th>Role</th><th>Status</th></tr></thead><tbody>{items.map(admin => <tr key={admin.id}><td><div className="person"><Avatar name={admin.name}/><strong>{admin.name}</strong></div></td><td>{admin.email}</td><td>Sub Admin</td><td><span className={`badge badge-${admin.active ? 'active' : 'suspended'}`}>{admin.active ? 'Active' : 'Inactive'}</span></td></tr>)}</tbody></table></div> : !error && <Empty title="Choose who helps run your team." description="Sub Admins can create, edit and delete employees. They cannot create other administrative accounts."/>}
    </section>
    {creating && <AdminForm close={() => setCreating(false)} saved={name => { setCreating(false); setNotice(`Sub Admin account created for ${name}. They can sign in with their work email and the password you set.`); setRevision(revision + 1); }}/>} 
  </>;
}

function AdminForm({ close, saved }: { close: () => void; saved: (name: string) => void }) {
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [confirmation, setConfirmation] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (password !== confirmation) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try { await api('/admins', { method: 'POST', body: { name: name.trim(), email: email.trim(), password } }); setPassword(''); setConfirmation(''); saved(name.trim()); }
    catch (error) { setError(messageOf(error)); } finally { setBusy(false); }
  }
  return <Drawer title="Add sub admin" subtitle="Grant access to manage employees in this company." close={() => { if (!busy) close(); }}><form className="employee-form" onSubmit={submit}><div className="drawer-body">
    {error && <ErrorNotice message={error}/>}
    <Field label="Full name"><input autoFocus required maxLength={120} autoComplete="name" value={name} onChange={event => setName(event.target.value)}/></Field>
    <Field label="Work email"><input required type="email" maxLength={254} autoComplete="email" value={email} onChange={event => setEmail(event.target.value)}/></Field>
    <Field label="Password" hint="At least 12 characters. Share it with the account holder through a secure channel."><input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)}/></Field>
    <Field label="Confirm password"><input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
    <div className="quiet-note"><ShieldCheck size={16}/> Role: Sub Admin. This account can manage employees; creating administrators is reserved for the Super Admin.</div>
  </div><div className="drawer-footer"><button type="button" className="button button-secondary" disabled={busy} onClick={close}>Cancel</button><button className="button button-primary" disabled={busy}>{busy ? 'Creating…' : 'Create sub admin'}<Check size={16}/></button></div></form></Drawer>;
}
