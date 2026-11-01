import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Laptop,
  Monitor,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import type { Asset, AssetInput, AssetStatus, Employee, Session } from '@upasthiq/contracts';
import { api, messageOf } from './api';
import { Avatar, Badge, Drawer, Empty, ErrorNotice, Field, Loading, SectionTitle } from './components';
import { formatCurrency, formatDate } from './format';

interface AssetsProps {
  session: Session;
  canManage?: boolean;
}

const blankAsset: AssetInput = {
  name: '',
  category: 'laptop',
  serialNumber: '',
  brand: '',
  model: '',
  purchaseValue: undefined,
  warrantyExpiry: '',
  notes: '',
};

export function Assets({ session, canManage = false }: AssetsProps) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Drawer states
  const [formOpen, setFormOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
  const [formValues, setFormValues] = useState<AssetInput>(blankAsset);
  const [saving, setSaving] = useState(false);

  // Assign Modal
  const [assignAsset, setAssignAsset] = useState<Asset | null>(null);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [assigning, setAssigning] = useState(false);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const res = await api<{ items: Asset[] }>('/assets');
      setAssets(res.items || []);

      if (canManage) {
        const empRes = await api<{ items: Employee[] }>('/employees?page=1&limit=100');
        setEmployees(empRes.items || []);
      }
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [canManage]);

  function openCreate() {
    setEditingAsset(null);
    setFormValues(blankAsset);
    setFormOpen(true);
  }

  function openEdit(asset: Asset) {
    setEditingAsset(asset);
    setFormValues({
      name: asset.name,
      category: asset.category,
      serialNumber: asset.serialNumber || '',
      brand: asset.brand || '',
      model: asset.model || '',
      purchaseValue: asset.purchaseValue,
      warrantyExpiry: asset.warrantyExpiry || '',
      notes: asset.notes || '',
    });
    setFormOpen(true);
  }

  async function handleSaveAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!formValues.name.trim()) return;
    setSaving(true);
    try {
      if (editingAsset) {
        await api(`/assets/${editingAsset.id}`, {
          method: 'PATCH',
          body: formValues,
        });
      } else {
        await api('/assets', {
          method: 'POST',
          body: formValues,
        });
      }
      setFormOpen(false);
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleAssignSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!assignAsset || !selectedEmployeeId) return;
    setAssigning(true);
    try {
      await api(`/assets/${assignAsset.id}/assign`, {
        method: 'POST',
        body: { employeeId: selectedEmployeeId },
      });
      setAssignAsset(null);
      setSelectedEmployeeId('');
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setAssigning(false);
    }
  }

  async function handleReturn(asset: Asset) {
    if (!confirm(`Mark ${asset.name} (${asset.serialNumber || 'N/A'}) as returned to inventory?`)) return;
    try {
      await api(`/assets/${asset.id}/return`, { method: 'POST' });
      await loadData();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  // Filtered Assets
  const filtered = useMemo(() => {
    return assets.filter((a) => {
      const matchesSearch =
        a.name.toLowerCase().includes(search.toLowerCase()) ||
        (a.serialNumber || '').toLowerCase().includes(search.toLowerCase()) ||
        (a.brand || '').toLowerCase().includes(search.toLowerCase()) ||
        (a.model || '').toLowerCase().includes(search.toLowerCase()) ||
        (a.employee ? `${a.employee.firstName} ${a.employee.lastName}`.toLowerCase().includes(search.toLowerCase()) : false);

      const matchesCategory = categoryFilter === 'all' || a.category === categoryFilter;
      const isAvailable = a.status === 'available' || (a.status as string) === 'in_stock';
      const matchesStatus =
        statusFilter === 'all' ||
        a.status === statusFilter ||
        (statusFilter === 'available' && isAvailable);

      return matchesSearch && matchesCategory && matchesStatus;
    });
  }, [assets, search, categoryFilter, statusFilter]);

  // Metric stats
  const stats = useMemo(() => {
    const total = assets.length;
    const assigned = assets.filter((a) => a.status === 'assigned').length;
    const available = assets.filter((a) => a.status === 'available' || (a.status as string) === 'in_stock').length;
    const repair = assets.filter((a) => a.status === 'under_repair').length;
    return { total, assigned, available, repair };
  }, [assets]);

  function getCategoryIcon(cat: string) {
    switch (cat) {
      case 'laptop':
        return <Laptop size={18} />;
      case 'phone':
        return <Smartphone size={18} />;
      case 'monitor':
        return <Monitor size={18} />;
      default:
        return <Cpu size={18} />;
    }
  }

  return (
    <div className="portal-page" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <SectionTitle
        eyebrow="ENTERPRISE ASSET MANAGEMENT"
        title="Company Hardware & Assets"
        description="Catalog, allocate, and monitor corporate devices, laptops, peripherals, and ownership history."
        action={
          canManage ? (
            <button type="button" className="button button-primary" onClick={openCreate}>
              <Plus size={16} /> Register Asset
            </button>
          ) : undefined
        }
      />

      {error && <ErrorNotice message={error} retry={loadData} />}

      {/* Metric Cards */}
      <div className="stat-cards-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
        <div className="stat-card" style={{ background: 'var(--surface)', padding: '18px', borderRadius: '12px', border: '1px solid var(--border)' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>TOTAL ASSETS</span>
          <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--navy)', marginTop: '4px' }}>{stats.total}</div>
        </div>
        <div className="stat-card" style={{ background: 'var(--surface)', padding: '18px', borderRadius: '12px', border: '1px solid var(--border)' }}>
          <span style={{ fontSize: '12px', color: '#16a34a', fontWeight: 600 }}>ASSIGNED TO EMPLOYEES</span>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#16a34a', marginTop: '4px' }}>{stats.assigned}</div>
        </div>
        <div className="stat-card" style={{ background: 'var(--surface)', padding: '18px', borderRadius: '12px', border: '1px solid var(--border)' }}>
          <span style={{ fontSize: '12px', color: '#0284c7', fontWeight: 600 }}>AVAILABLE IN STOCK</span>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#0284c7', marginTop: '4px' }}>{stats.available}</div>
        </div>
        <div className="stat-card" style={{ background: 'var(--surface)', padding: '18px', borderRadius: '12px', border: '1px solid var(--border)' }}>
          <span style={{ fontSize: '12px', color: '#d97706', fontWeight: 600 }}>UNDER REPAIR / RETIRED</span>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#d97706', marginTop: '4px' }}>{stats.repair}</div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="filter-bar" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="search-box" style={{ flex: 1, minWidth: '240px', position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            type="search"
            placeholder="Search by asset name, serial number, brand, or employee…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: '100%', padding: '10px 12px 10px 36px', borderRadius: '8px', border: '1px solid var(--border)' }}
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          style={{ padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '13px' }}
        >
          <option value="all">All Categories</option>
          <option value="laptop">Laptops</option>
          <option value="phone">Phones</option>
          <option value="monitor">Monitors</option>
          <option value="sim">SIM Cards</option>
          <option value="other">Other Peripherals</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '13px' }}
        >
          <option value="all">All Statuses</option>
          <option value="available">Available (In Stock)</option>
          <option value="assigned">Assigned</option>
          <option value="under_repair">Under Repair</option>
          <option value="retired">Retired</option>
        </select>
      </div>

      {/* Main Asset Table */}
      {loading ? (
        <Loading label="Loading hardware inventory…" />
      ) : filtered.length === 0 ? (
        <Empty
          title="No assets found"
          description={search || categoryFilter !== 'all' || statusFilter !== 'all' ? 'No assets matched your search filters.' : 'No company assets registered yet.'}
          action={
            canManage ? (
              <button type="button" className="button button-primary" onClick={openCreate}>
                <Plus size={16} /> Register First Asset
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="table-responsive" style={{ background: 'var(--surface)', borderRadius: '12px', border: '1px solid var(--border)', overflow: 'hidden' }}>
          <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: 'var(--table-header, #f8fafc)', borderBottom: '1px solid var(--border)' }}>
                <th style={{ padding: '14px 18px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>ASSET DETAILS</th>
                <th style={{ padding: '14px 18px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>SERIAL / MODEL</th>
                <th style={{ padding: '14px 18px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>ASSIGNED TO</th>
                <th style={{ padding: '14px 18px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>WARRANTY</th>
                <th style={{ padding: '14px 18px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>STATUS</th>
                {canManage && <th style={{ padding: '14px 18px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textAlign: 'right' }}>ACTIONS</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((asset) => (
                <tr key={asset.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: 'var(--bg-soft, #f1f5f9)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--navy)' }}>
                        {getCategoryIcon(asset.category)}
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--navy)' }}>{asset.name}</div>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{[asset.brand, asset.model].filter(Boolean).join(' · ') || asset.category.toUpperCase()}</div>
                      </div>
                    </div>
                  </td>

                  <td style={{ padding: '14px 18px' }}>
                    {asset.serialNumber ? (
                      <code style={{ fontSize: '12px', padding: '3px 8px', borderRadius: '4px', background: 'var(--bg-soft, #f1f5f9)', color: 'var(--navy)' }}>
                        {asset.serialNumber}
                      </code>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>—</span>
                    )}
                  </td>

                  <td style={{ padding: '14px 18px' }}>
                    {asset.employee ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Avatar name={`${asset.employee.firstName} ${asset.employee.lastName}`} small />
                        <span style={{ fontSize: '13px', fontWeight: 600 }}>{asset.employee.firstName} {asset.employee.lastName}</span>
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>In Stock</span>
                    )}
                  </td>

                  <td style={{ padding: '14px 18px', fontSize: '13px', color: 'var(--text-muted)' }}>
                    {asset.warrantyExpiry ? formatDate(asset.warrantyExpiry) : '—'}
                  </td>

                  <td style={{ padding: '14px 18px' }}>
                    <Badge status={(asset.status === 'available' || (asset.status as string) === 'in_stock') ? 'active' : asset.status === 'assigned' ? 'approved' : asset.status} />
                  </td>

                  {canManage && (
                    <td style={{ padding: '14px 18px', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '8px' }}>
                        {(asset.status === 'available' || (asset.status as string) === 'in_stock') && (
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => { setAssignAsset(asset); setSelectedEmployeeId(''); }}
                            style={{ padding: '6px 10px', fontSize: '12px' }}
                          >
                            <UserCheck size={14} /> Assign
                          </button>
                        )}

                        {asset.status === 'assigned' && (
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => handleReturn(asset)}
                            style={{ padding: '6px 10px', fontSize: '12px', color: '#b45309' }}
                          >
                            <UserX size={14} /> Return
                          </button>
                        )}

                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => openEdit(asset)}
                          style={{ padding: '6px 10px', fontSize: '12px' }}
                        >
                          Edit
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Register / Edit Drawer */}
      {formOpen && (
        <Drawer
          title={editingAsset ? 'Edit Asset Details' : 'Register New Hardware Asset'}
          subtitle="Track enterprise equipment, warranty expiration, and model specifications."
          close={() => setFormOpen(false)}
        >
          <form onSubmit={handleSaveAsset} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <Field label="Asset Name *">
              <input
                type="text"
                required
                value={formValues.name}
                onChange={(e) => setFormValues({ ...formValues, name: e.target.value })}
                placeholder="e.g. MacBook Pro 16-inch M3 Max"
              />
            </Field>

            <Field label="Asset Category *">
              <select
                value={formValues.category}
                onChange={(e) => setFormValues({ ...formValues, category: e.target.value as any })}
              >
                <option value="laptop">Laptop / MacBook</option>
                <option value="phone">Smartphone / Tablet</option>
                <option value="monitor">External Monitor</option>
                <option value="keyboard">Keyboard / Mouse</option>
                <option value="sim">Corporate SIM Card</option>
                <option value="vehicle">Company Vehicle</option>
                <option value="other">Other Peripheral</option>
              </select>
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <Field label="Brand">
                <input
                  type="text"
                  value={formValues.brand || ''}
                  onChange={(e) => setFormValues({ ...formValues, brand: e.target.value })}
                  placeholder="e.g. Apple, Dell"
                />
              </Field>

              <Field label="Model">
                <input
                  type="text"
                  value={formValues.model || ''}
                  onChange={(e) => setFormValues({ ...formValues, model: e.target.value })}
                  placeholder="e.g. Latitude 7420"
                />
              </Field>
            </div>

            <Field label="Serial Number">
              <input
                type="text"
                value={formValues.serialNumber || ''}
                onChange={(e) => setFormValues({ ...formValues, serialNumber: e.target.value })}
                placeholder="e.g. C02G90XXMD6M"
              />
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <Field label="Purchase Value (INR)">
                <input
                  type="number"
                  value={formValues.purchaseValue || ''}
                  onChange={(e) => setFormValues({ ...formValues, purchaseValue: Number(e.target.value) || undefined })}
                  placeholder="e.g. 150000"
                />
              </Field>

              <Field label="Warranty Expiry Date">
                <input
                  type="date"
                  value={formValues.warrantyExpiry || ''}
                  onChange={(e) => setFormValues({ ...formValues, warrantyExpiry: e.target.value })}
                />
              </Field>
            </div>

            <Field label="Notes / Condition">
              <textarea
                rows={3}
                value={formValues.notes || ''}
                onChange={(e) => setFormValues({ ...formValues, notes: e.target.value })}
                placeholder="Accessories included, charger serial, physical condition notes…"
              />
            </Field>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
              <button type="button" className="button button-secondary" onClick={() => setFormOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={saving}>
                {saving ? 'Saving…' : editingAsset ? 'Update Asset' : 'Register Asset'}
              </button>
            </div>
          </form>
        </Drawer>
      )}

      {/* Assign to Employee Drawer */}
      {assignAsset && (
        <Drawer
          title="Assign Asset to Employee"
          subtitle={`Assigning ${assignAsset.name} (${assignAsset.serialNumber || 'No serial'})`}
          close={() => setAssignAsset(null)}
        >
          <form onSubmit={handleAssignSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <Field label="Select Recipient Employee *">
              <select
                required
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
              >
                <option value="">Choose an employee…</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.firstName} {emp.lastName} ({emp.employeeCode} · {emp.department})
                  </option>
                ))}
              </select>
            </Field>

            <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '8px', fontSize: '13px', color: 'var(--text-muted)' }}>
              Assigned assets will be logged into the employee's personal device registry and verified upon offboarding.
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
              <button type="button" className="button button-secondary" onClick={() => setAssignAsset(null)}>
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={assigning || !selectedEmployeeId}>
                {assigning ? 'Assigning…' : 'Confirm Handover'}
              </button>
            </div>
          </form>
        </Drawer>
      )}
    </div>
  );
}
