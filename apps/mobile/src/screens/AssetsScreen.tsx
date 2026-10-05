import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Asset, AssetInput, AssetStatus, Session } from '@upasthiq/contracts';
import { api, getCached } from '../api';
import { palette } from '../ui';

interface AssetsScreenProps {
  session: Session;
  onError: (e: unknown) => Promise<void>;
  onBack?: () => void;
}

export function AssetsScreen({ session, onError, onBack }: AssetsScreenProps) {
  const isAdmin = ['owner', 'hr'].includes(session.user.role);
  const myEmployeeId = session.user.employeeId;

  const [tab, setTab] = useState<'my_assets' | 'all_assets'>(
    isAdmin && !myEmployeeId ? 'all_assets' : 'my_assets'
  );

  const cachedAssets = getCached<{ items: Asset[] }>('/assets')?.items;
  const cachedEmployees = getCached<{ items: any[] }>('/employees')?.items;

  const [assets, setAssets] = useState<Asset[]>(() => cachedAssets ?? []);
  const [employees, setEmployees] = useState<{ id: string; firstName: string; lastName: string; employeeCode: string }[]>(() => cachedEmployees ?? []);
  const [loading, setLoading] = useState(!cachedAssets);
  const [error, setError] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Register Asset Modal
  const [registerOpen, setRegisterOpen] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AssetInput['category']>('laptop');
  const [serialNumber, setSerialNumber] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [purchaseValue, setPurchaseValue] = useState('');
  const [warrantyExpiry, setWarrantyExpiry] = useState('');
  const [notes, setNotes] = useState('');
  const [registering, setRegistering] = useState(false);

  // Assign Modal
  const [assignModalAsset, setAssignModalAsset] = useState<Asset | null>(null);
  const [assignEmployeeId, setAssignEmployeeId] = useState('');
  const [assigning, setAssigning] = useState(false);

  async function loadData() {
    try {
      setError('');
      if (!cachedAssets && assets.length === 0) setLoading(true);
      const res = await api<{ items: Asset[] }>('/assets');
      setAssets(res.items || []);

      if (isAdmin) {
        const empRes = await api<{ items: any[] }>('/employees');
        setEmployees(empRes.items || []);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load company assets');
      onError(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleRegisterAsset() {
    if (!name.trim()) {
      Alert.alert('Validation Error', 'Asset name is required.');
      return;
    }

    setRegistering(true);
    try {
      const payload: AssetInput = {
        name: name.trim(),
        category,
        serialNumber: serialNumber.trim() || undefined,
        brand: brand.trim() || undefined,
        model: model.trim() || undefined,
        purchaseValue: purchaseValue ? Number(purchaseValue) : undefined,
        warrantyExpiry: warrantyExpiry.trim() || undefined,
        notes: notes.trim() || undefined,
      };

      await api('/assets', {
        method: 'POST',
        body: payload,
      });

      setRegisterOpen(false);
      setName('');
      setCategory('laptop');
      setSerialNumber('');
      setBrand('');
      setModel('');
      setPurchaseValue('');
      setWarrantyExpiry('');
      setNotes('');
      await loadData();
      Alert.alert('Asset Registered', 'Asset has been added to inventory.');
    } catch (err: any) {
      Alert.alert('Registration Failed', err.message || 'Server error.');
    } finally {
      setRegistering(false);
    }
  }

  async function handleAssignSubmit() {
    if (!assignModalAsset || !assignEmployeeId) {
      Alert.alert('Validation Error', 'Please select an employee.');
      return;
    }

    setAssigning(true);
    try {
      await api(`/assets/${assignModalAsset.id}/assign`, {
        method: 'POST',
        body: { employeeId: assignEmployeeId },
      });

      setAssignModalAsset(null);
      setAssignEmployeeId('');
      await loadData();
      Alert.alert('Asset Assigned', 'Asset was successfully assigned.');
    } catch (err: any) {
      Alert.alert('Assignment Failed', err.message || 'Could not assign asset.');
    } finally {
      setAssigning(false);
    }
  }

  async function handleReturnAsset(asset: Asset) {
    Alert.alert(
      'Return Asset',
      `Mark ${asset.name} (${asset.serialNumber || 'N/A'}) as returned to company inventory?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Return to Stock',
          style: 'default',
          onPress: async () => {
            try {
              await api(`/assets/${asset.id}/return`, { method: 'POST' });
              await loadData();
              Alert.alert('Returned', 'Asset has been moved back to available inventory.');
            } catch (err: any) {
              Alert.alert('Return Failed', err.message || 'Server error.');
            }
          },
        },
      ]
    );
  }

  // Filtered Assets
  const filteredAssets = useMemo(() => {
    let list = assets;
    if (tab === 'my_assets' && myEmployeeId) {
      list = list.filter((a) => a.assignedTo === myEmployeeId);
    }
    if (categoryFilter !== 'all') {
      list = list.filter((a) => a.category === categoryFilter);
    }
    if (statusFilter !== 'all') {
      list = list.filter((a) => a.status === statusFilter);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          (a.serialNumber || '').toLowerCase().includes(q) ||
          (a.brand || '').toLowerCase().includes(q) ||
          (a.model || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [assets, tab, myEmployeeId, categoryFilter, statusFilter, search]);

  // Inventory stats
  const stats = useMemo(() => {
    const total = assets.length;
    const assigned = assets.filter((a) => a.status === 'assigned').length;
    const available = assets.filter((a) => a.status === 'available').length;
    const repair = assets.filter((a) => a.status === 'under_repair').length;
    return { total, assigned, available, repair };
  }, [assets]);

  function getCategoryIcon(cat: string): any {
    switch (cat) {
      case 'laptop':
        return 'laptop-outline';
      case 'phone':
        return 'phone-portrait-outline';
      case 'monitor':
        return 'desktop-outline';
      case 'sim':
        return 'cellular-outline';
      case 'vehicle':
        return 'car-outline';
      default:
        return 'hardware-chip-outline';
    }
  }

  function getStatusBadge(st: AssetStatus) {
    switch (st) {
      case 'available':
        return { bg: '#DCFCE7', text: '#166534', label: 'In Stock' };
      case 'assigned':
        return { bg: '#E0F2FE', text: '#0369A1', label: 'Assigned' };
      case 'under_repair':
        return { bg: '#FEF3C7', text: '#92400E', label: 'Repair' };
      case 'retired':
        return { bg: '#F1F5F9', text: '#475569', label: 'Retired' };
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          {onBack ? (
            <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
              <Ionicons name="arrow-back" size={20} color={palette.ink} />
              <Text style={styles.backButtonText}>Workspace</Text>
            </Pressable>
          ) : null}

          {isAdmin ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setRegisterOpen(true)}
              style={styles.addButton}
            >
              <Ionicons name="add" size={18} color={palette.white} />
              <Text style={styles.addButtonText}>Add Asset</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.title}>Company Asset Management</Text>
        <Text style={styles.subtitle}>
          Track company-issued hardware, laptops, peripherals, and equipment.
        </Text>

        {/* View Switcher */}
        {isAdmin && myEmployeeId ? (
          <View style={styles.tabs}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setTab('my_assets')}
              style={[styles.tab, tab === 'my_assets' && styles.activeTab]}
            >
              <Ionicons
                name="person-outline"
                size={16}
                color={tab === 'my_assets' ? palette.primary : palette.muted}
              />
              <Text style={[styles.tabText, tab === 'my_assets' && styles.activeTabText]}>
                My Devices
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => setTab('all_assets')}
              style={[styles.tab, tab === 'all_assets' && styles.activeTab]}
            >
              <Ionicons
                name="business-outline"
                size={16}
                color={tab === 'all_assets' ? palette.primary : palette.muted}
              />
              <Text style={[styles.tabText, tab === 'all_assets' && styles.activeTabText]}>
                Company Inventory ({stats.total})
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* Stats Row for Admin */}
        {isAdmin && tab === 'all_assets' ? (
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statNumber}>{stats.total}</Text>
              <Text style={styles.statLabel}>Total</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statNumber, { color: '#166534' }]}>{stats.assigned}</Text>
              <Text style={styles.statLabel}>Assigned</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statNumber, { color: '#0369A1' }]}>{stats.available}</Text>
              <Text style={styles.statLabel}>In Stock</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statNumber, { color: '#92400E' }]}>{stats.repair}</Text>
              <Text style={styles.statLabel}>Repair</Text>
            </View>
          </View>
        ) : null}

        {/* Search */}
        <View style={styles.searchRow}>
          <Ionicons name="search" size={16} color={palette.muted} />
          <TextInput
            placeholder="Search assets by name, brand or serial…"
            value={search}
            onChangeText={setSearch}
            style={styles.searchInput}
          />
        </View>

        {/* Category Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
          {['all', 'laptop', 'phone', 'monitor', 'sim', 'other'].map((cat) => (
            <Pressable
              key={cat}
              onPress={() => setCategoryFilter(cat)}
              style={[styles.chip, categoryFilter === cat && styles.chipActive]}
            >
              <Text style={[styles.chipText, categoryFilter === cat && styles.chipTextActive]}>
                {cat === 'all' ? 'All Types' : cat.toUpperCase()}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {/* Error */}
      {error ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={18} color={palette.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {/* Loading */}
      {loading && assets.length === 0 ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={styles.loadingText}>Loading assets…</Text>
        </View>
      ) : filteredAssets.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="laptop-outline" size={44} color={palette.muted} />
          <Text style={styles.emptyTitle}>
            {tab === 'my_assets' ? 'No assets assigned' : 'No assets found'}
          </Text>
          <Text style={styles.emptySubtitle}>
            {tab === 'my_assets'
              ? 'You do not have any company hardware assigned currently.'
              : 'No assets matched your search and filter criteria.'}
          </Text>
        </View>
      ) : (
        /* Asset Card List */
        filteredAssets.map((asset) => {
          const badge = getStatusBadge(asset.status);
          const icon = getCategoryIcon(asset.category);

          return (
            <View key={asset.id} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.iconBox}>
                  <Ionicons name={icon} size={22} color={palette.primary} />
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.assetName}>{asset.name}</Text>
                  <Text style={styles.assetMeta}>
                    {[asset.brand, asset.model].filter(Boolean).join(' · ') || asset.category.toUpperCase()}
                  </Text>
                </View>

                <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                  <Text style={[styles.statusBadgeText, { color: badge.text }]}>
                    {badge.label}
                  </Text>
                </View>
              </View>

              <View style={styles.detailGrid}>
                {asset.serialNumber ? (
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>Serial No:</Text>
                    <Text style={styles.detailValue}>{asset.serialNumber}</Text>
                  </View>
                ) : null}

                {asset.warrantyExpiry ? (
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>Warranty:</Text>
                    <Text style={styles.detailValue}>{asset.warrantyExpiry}</Text>
                  </View>
                ) : null}

                {asset.employee ? (
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>Assigned To:</Text>
                    <Text style={styles.detailValue}>
                      {asset.employee.firstName} {asset.employee.lastName}
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Admin Actions */}
              {isAdmin ? (
                <View style={styles.actionRow}>
                  {asset.status === 'available' ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setAssignModalAsset(asset)}
                      style={styles.assignButton}
                    >
                      <Ionicons name="person-add-outline" size={15} color={palette.white} />
                      <Text style={styles.assignButtonText}>Assign Employee</Text>
                    </Pressable>
                  ) : asset.status === 'assigned' ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => handleReturnAsset(asset)}
                      style={styles.returnButton}
                    >
                      <Ionicons name="return-down-back-outline" size={15} color="#B45309" />
                      <Text style={styles.returnButtonText}>Mark Return</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })
      )}

      {/* Assign Modal */}
      <Modal
        visible={Boolean(assignModalAsset)}
        animationType="slide"
        presentationStyle="formSheet"
        onRequestClose={() => setAssignModalAsset(null)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Assign Asset to Employee</Text>
            <Pressable onPress={() => setAssignModalAsset(null)}>
              <Ionicons name="close" size={24} color={palette.ink} />
            </Pressable>
          </View>

          <View style={{ gap: 16 }}>
            <Text style={styles.assignPrompt}>
              Assigning <Text style={{ fontWeight: '700' }}>{assignModalAsset?.name}</Text> (Serial: {assignModalAsset?.serialNumber || 'N/A'})
            </Text>

            <Text style={styles.label}>Select Employee:</Text>
            <ScrollView style={{ maxHeight: 280 }}>
              {employees.map((emp) => (
                <Pressable
                  key={emp.id}
                  onPress={() => setAssignEmployeeId(emp.id)}
                  style={[
                    styles.empOption,
                    assignEmployeeId === emp.id && styles.empOptionActive,
                  ]}
                >
                  <Ionicons
                    name={assignEmployeeId === emp.id ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={assignEmployeeId === emp.id ? palette.emerald : palette.muted}
                  />
                  <Text style={styles.empOptionName}>
                    {emp.firstName} {emp.lastName} ({emp.employeeCode})
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <Pressable
              accessibilityRole="button"
              onPress={handleAssignSubmit}
              disabled={assigning || !assignEmployeeId}
              style={[styles.confirmAssignButton, (assigning || !assignEmployeeId) && { opacity: 0.5 }]}
            >
              {assigning ? (
                <ActivityIndicator size="small" color={palette.white} />
              ) : (
                <Text style={styles.confirmAssignText}>Confirm Assignment</Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Register Asset Modal */}
      <Modal
        visible={registerOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setRegisterOpen(false)}
      >
        <ScrollView style={styles.modalContainer} contentContainerStyle={{ paddingBottom: 40, gap: 14 }}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Register New Asset</Text>
            <Pressable onPress={() => setRegisterOpen(false)}>
              <Ionicons name="close" size={24} color={palette.ink} />
            </Pressable>
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Asset Name *</Text>
            <TextInput
              placeholder="e.g. MacBook Pro 16-inch M3"
              value={name}
              onChangeText={setName}
              style={styles.input}
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Category</Text>
            <View style={styles.categoryRow}>
              {(['laptop', 'phone', 'monitor', 'sim', 'other'] as const).map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setCategory(c)}
                  style={[styles.catChip, category === c && styles.catChipActive]}
                >
                  <Text style={[styles.catChipText, category === c && styles.catChipTextActive]}>
                    {c.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={styles.inputGrid}>
            <View style={styles.inputHalf}>
              <Text style={styles.label}>Brand</Text>
              <TextInput placeholder="e.g. Apple, Dell" value={brand} onChangeText={setBrand} style={styles.input} />
            </View>
            <View style={styles.inputHalf}>
              <Text style={styles.label}>Model</Text>
              <TextInput placeholder="e.g. Latitude 5420" value={model} onChangeText={setModel} style={styles.input} />
            </View>
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>Serial Number</Text>
            <TextInput placeholder="e.g. C02G90XXMD6M" value={serialNumber} onChangeText={setSerialNumber} style={styles.input} />
          </View>

          <View style={styles.inputGrid}>
            <View style={styles.inputHalf}>
              <Text style={styles.label}>Purchase Value (₹)</Text>
              <TextInput keyboardType="numeric" placeholder="e.g. 120000" value={purchaseValue} onChangeText={setPurchaseValue} style={styles.input} />
            </View>
            <View style={styles.inputHalf}>
              <Text style={styles.label}>Warranty Expiry</Text>
              <TextInput placeholder="YYYY-MM-DD" value={warrantyExpiry} onChangeText={setWarrantyExpiry} style={styles.input} />
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={handleRegisterAsset}
            disabled={registering}
            style={[styles.saveButton, registering && { opacity: 0.6 }]}
          >
            {registering ? (
              <ActivityIndicator size="small" color={palette.white} />
            ) : (
              <Text style={styles.saveButtonText}>Save to Inventory</Text>
            )}
          </Pressable>
        </ScrollView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.background,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  header: {
    backgroundColor: palette.white,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
    gap: 12,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: palette.soft,
  },
  backButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.ink,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: palette.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  addButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.white,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: palette.primary,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13,
    color: palette.muted,
    lineHeight: 18,
  },
  tabs: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: palette.soft,
    padding: 4,
    borderRadius: 10,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
  },
  activeTab: {
    backgroundColor: palette.white,
    elevation: 1,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.muted,
  },
  activeTabText: {
    color: palette.primary,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 4,
  },
  statBox: {
    flex: 1,
    backgroundColor: palette.soft,
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
  },
  statNumber: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.primary,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: palette.muted,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: palette.white,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: palette.ink,
    padding: 0,
  },
  filterScroll: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 2,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  chipActive: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
    color: palette.muted,
  },
  chipTextActive: {
    color: palette.white,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 12,
    borderRadius: 10,
  },
  errorText: {
    fontSize: 13,
    color: palette.error,
  },
  loadingBox: {
    padding: 40,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    color: palette.muted,
  },
  emptyBox: {
    padding: 40,
    alignItems: 'center',
    gap: 8,
    backgroundColor: palette.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.ink,
  },
  emptySubtitle: {
    fontSize: 13,
    color: palette.muted,
    textAlign: 'center',
  },
  card: {
    backgroundColor: palette.white,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: palette.border,
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: palette.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assetName: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.primary,
  },
  assetMeta: {
    fontSize: 12,
    color: palette.muted,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  detailGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: palette.soft,
  },
  detailItem: {
    flexDirection: 'row',
    gap: 4,
  },
  detailLabel: {
    fontSize: 12,
    color: palette.muted,
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.ink,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 4,
  },
  assignButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: palette.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  assignButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.white,
  },
  returnButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  returnButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: palette.white,
    padding: 20,
    gap: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.primary,
  },
  assignPrompt: {
    fontSize: 14,
    color: palette.ink,
  },
  empOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: palette.soft,
  },
  empOptionActive: {
    backgroundColor: '#F0FDF4',
  },
  empOptionName: {
    fontSize: 14,
    color: palette.ink,
    fontWeight: '500',
  },
  confirmAssignButton: {
    backgroundColor: palette.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  confirmAssignText: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.white,
  },
  inputGroup: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.ink,
  },
  input: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: palette.ink,
  },
  inputGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  inputHalf: {
    flex: 1,
    gap: 6,
  },
  categoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  catChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: palette.border,
  },
  catChipActive: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  catChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: palette.muted,
  },
  catChipTextActive: {
    color: palette.white,
  },
  saveButton: {
    backgroundColor: palette.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 10,
  },
  saveButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.white,
  },
});
