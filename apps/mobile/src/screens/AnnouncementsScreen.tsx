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
import type { Announcement, AnnouncementInput, Session } from '@upasthiq/contracts';
import { api, getCached } from '../api';
import { palette } from '../ui';

interface AnnouncementsScreenProps {
  session: Session;
  onError: (e: unknown) => Promise<void>;
  onBack?: () => void;
}

export function AnnouncementsScreen({ session, onError, onBack }: AnnouncementsScreenProps) {
  const isAdmin = ['owner', 'hr'].includes(session.user.role);

  const cachedAnnouncements = getCached<{ items: Announcement[] }>('/announcements')?.items;
  const [announcements, setAnnouncements] = useState<Announcement[]>(() => cachedAnnouncements ?? []);
  const [loading, setLoading] = useState(!cachedAnnouncements);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'urgent' | 'high' | 'normal'>('all');

  // New Announcement Modal (HR/Admin)
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [targetAudience, setTargetAudience] = useState<'all' | 'department' | 'location'>('all');
  const [targetValue, setTargetValue] = useState('');
  const [pinned, setPinned] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Read items state (local)
  const [readIds, setReadIds] = useState<string[]>([]);

  async function loadAnnouncements() {
    try {
      setError('');
      const res = await api<{ items: Announcement[] }>('/announcements');
      setAnnouncements(res.items || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load announcements');
      onError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadAnnouncements();
  }, []);

  function handleMarkRead(id: string) {
    if (!readIds.includes(id)) {
      setReadIds((prev) => [...prev, id]);
    }
  }

  async function handleCreateAnnouncement() {
    if (!title.trim()) {
      Alert.alert('Validation Error', 'Please enter an announcement title.');
      return;
    }
    if (!body.trim()) {
      Alert.alert('Validation Error', 'Please enter announcement details.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: AnnouncementInput & { pinned?: boolean } = {
        title: title.trim(),
        body: body.trim(),
        priority,
        targetAudience,
        targetValue: targetAudience !== 'all' ? targetValue.trim() : undefined,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      };

      await api('/announcements', {
        method: 'POST',
        body: {
          ...payload,
          pinned,
        },
      });

      setModalOpen(false);
      setTitle('');
      setBody('');
      setPriority('normal');
      setTargetAudience('all');
      setTargetValue('');
      setPinned(false);
      await loadAnnouncements();
      Alert.alert('Published', 'Your company announcement has been broadcasted.');
    } catch (err: any) {
      Alert.alert('Failed to Publish', err.message || 'Server error occurred.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    Alert.alert(
      'Delete Announcement',
      'Are you sure you want to remove this announcement permanently?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await api(`/announcements/${id}`, { method: 'DELETE' });
              setAnnouncements((prev) => prev.filter((a) => a.id !== id));
            } catch (err: any) {
              Alert.alert('Delete Failed', err.message || 'Could not delete announcement.');
            }
          },
        },
      ]
    );
  }

  // Filter & Search Logic
  const filtered = useMemo(() => {
    return announcements
      .filter((a) => {
        const matchesSearch =
          a.title.toLowerCase().includes(search.toLowerCase()) ||
          a.body.toLowerCase().includes(search.toLowerCase()) ||
          (a.createdByName || '').toLowerCase().includes(search.toLowerCase());
        const matchesPriority =
          priorityFilter === 'all' ? true : a.priority === priorityFilter;
        return matchesSearch && matchesPriority;
      })
      .sort((a, b) => {
        // Pinned first, then newest
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [announcements, search, priorityFilter]);

  function getPriorityColor(p: string) {
    switch (p) {
      case 'urgent':
        return { bg: '#FEE2E2', text: '#991B1B', border: '#FCA5A5' };
      case 'high':
        return { bg: '#FEF3C7', text: '#92400E', border: '#FCD34D' };
      case 'low':
        return { bg: '#F1F5F9', text: '#475569', border: '#E2E8F0' };
      default:
        return { bg: '#E0F2FE', text: '#0369A1', border: '#BAE6FD' };
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          {onBack ? (
            <Pressable
              accessibilityRole="button"
              onPress={onBack}
              style={styles.backButton}
            >
              <Ionicons name="arrow-back" size={20} color={palette.ink} />
              <Text style={styles.backButtonText}>Workspace</Text>
            </Pressable>
          ) : null}

          {isAdmin ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setModalOpen(true)}
              style={styles.createButton}
            >
              <Ionicons name="megaphone-outline" size={16} color={palette.white} />
              <Text style={styles.createButtonText}>Post Notice</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.title}>Company Announcements</Text>
        <Text style={styles.subtitle}>
          Official organizational bulletins, updates, and policy broadcasts.
        </Text>

        {/* Search Input */}
        <View style={styles.searchRow}>
          <Ionicons name="search" size={16} color={palette.muted} />
          <TextInput
            placeholder="Search bulletins and updates…"
            value={search}
            onChangeText={setSearch}
            style={styles.searchInput}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={16} color={palette.muted} />
            </Pressable>
          ) : null}
        </View>

        {/* Filter Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPriorityFilter('all')}
            style={[styles.chip, priorityFilter === 'all' && styles.chipActive]}
          >
            <Text style={[styles.chipText, priorityFilter === 'all' && styles.chipTextActive]}>
              All ({announcements.length})
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPriorityFilter('urgent')}
            style={[styles.chip, priorityFilter === 'urgent' && styles.chipActive]}
          >
            <Text style={[styles.chipText, priorityFilter === 'urgent' && styles.chipTextActive]}>
              🚨 Urgent
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPriorityFilter('high')}
            style={[styles.chip, priorityFilter === 'high' && styles.chipActive]}
          >
            <Text style={[styles.chipText, priorityFilter === 'high' && styles.chipTextActive]}>
              ⚠️ High
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPriorityFilter('normal')}
            style={[styles.chip, priorityFilter === 'normal' && styles.chipActive]}
          >
            <Text style={[styles.chipText, priorityFilter === 'normal' && styles.chipTextActive]}>
              📢 General
            </Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* Error banner */}
      {error ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={18} color={palette.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {/* Announcements List */}
      {loading && announcements.length === 0 ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={styles.loadingText}>Loading bulletins…</Text>
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="notifications-off-outline" size={44} color={palette.muted} />
          <Text style={styles.emptyTitle}>No announcements found</Text>
          <Text style={styles.emptySub}>
            There are currently no announcements matching your filters.
          </Text>
        </View>
      ) : (
        filtered.map((item) => {
          const colors = getPriorityColor(item.priority);
          const isRead = readIds.includes(item.id);

          return (
            <Pressable
              key={item.id}
              onPress={() => handleMarkRead(item.id)}
              style={[
                styles.card,
                item.pinned && styles.pinnedCard,
                isRead && styles.readCard,
              ]}
            >
              {/* Card Header */}
              <View style={styles.cardHeader}>
                <View style={styles.headerLeft}>
                  {item.pinned ? (
                    <View style={styles.pinBadge}>
                      <Ionicons name="pin" size={12} color="#B45309" />
                      <Text style={styles.pinBadgeText}>PINNED</Text>
                    </View>
                  ) : null}

                  <View
                    style={[
                      styles.priorityBadge,
                      { backgroundColor: colors.bg, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.priorityBadgeText, { color: colors.text }]}>
                      {item.priority.toUpperCase()}
                    </Text>
                  </View>

                  {item.targetAudience !== 'all' ? (
                    <View style={styles.audienceBadge}>
                      <Text style={styles.audienceBadgeText}>
                        {item.targetAudience}: {item.targetValue || 'Specific'}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {isAdmin ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => handleDelete(item.id)}
                    style={styles.deleteButton}
                  >
                    <Ionicons name="trash-outline" size={16} color={palette.error} />
                  </Pressable>
                ) : null}
              </View>

              {/* Title & Body */}
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.cardBody}>{item.body}</Text>

              {/* Footer */}
              <View style={styles.cardFooter}>
                <View style={styles.footerItem}>
                  <Ionicons name="person-circle-outline" size={15} color={palette.muted} />
                  <Text style={styles.footerText}>
                    {item.createdByName || 'HR Operations'}
                  </Text>
                </View>
                <View style={styles.footerItem}>
                  <Ionicons name="time-outline" size={14} color={palette.muted} />
                  <Text style={styles.footerText}>
                    {new Date(item.createdAt).toLocaleDateString()}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        })
      )}

      {/* Composer Modal for HR/Owner */}
      <Modal
        visible={modalOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setModalOpen(false)}
      >
        <ScrollView style={styles.modalContainer} contentContainerStyle={styles.modalContent}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>New Company Announcement</Text>
            <Pressable onPress={() => setModalOpen(false)}>
              <Ionicons name="close" size={24} color={palette.ink} />
            </Pressable>
          </View>

          <View style={styles.modalForm}>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Announcement Title *</Text>
              <TextInput
                placeholder="e.g. Annual Company Offsite 2026 Announcement"
                value={title}
                onChangeText={setTitle}
                style={styles.input}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Message Content *</Text>
              <TextInput
                placeholder="Write the full details of this announcement…"
                value={body}
                onChangeText={setBody}
                multiline
                numberOfLines={6}
                style={[styles.input, { minHeight: 120, textAlignVertical: 'top' }]}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Priority Level</Text>
              <View style={styles.prioritySelector}>
                {(['low', 'normal', 'high', 'urgent'] as const).map((p) => (
                  <Pressable
                    key={p}
                    onPress={() => setPriority(p)}
                    style={[
                      styles.priorityOption,
                      priority === p && styles.priorityOptionActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.priorityOptionText,
                        priority === p && styles.priorityOptionTextActive,
                      ]}
                    >
                      {p.toUpperCase()}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Target Audience</Text>
              <View style={styles.prioritySelector}>
                {(['all', 'department', 'location'] as const).map((a) => (
                  <Pressable
                    key={a}
                    onPress={() => setTargetAudience(a)}
                    style={[
                      styles.priorityOption,
                      targetAudience === a && styles.priorityOptionActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.priorityOptionText,
                        targetAudience === a && styles.priorityOptionTextActive,
                      ]}
                    >
                      {a === 'all' ? 'All Employees' : a.toUpperCase()}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {targetAudience !== 'all' ? (
              <View style={styles.inputGroup}>
                <Text style={styles.label}>
                  {targetAudience === 'department' ? 'Department Name' : 'Office Location'}
                </Text>
                <TextInput
                  placeholder={
                    targetAudience === 'department'
                      ? 'e.g. Engineering, Sales, Product'
                      : 'e.g. Bangalore, Mumbai'
                  }
                  value={targetValue}
                  onChangeText={setTargetValue}
                  style={styles.input}
                />
              </View>
            ) : null}

            <Pressable
              onPress={() => setPinned(!pinned)}
              style={styles.checkboxRow}
            >
              <Ionicons
                name={pinned ? 'checkbox' : 'square-outline'}
                size={20}
                color={pinned ? palette.primary : palette.muted}
              />
              <Text style={styles.checkboxLabel}>Pin this announcement to top</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={handleCreateAnnouncement}
              disabled={submitting}
              style={[styles.publishButton, submitting && { opacity: 0.6 }]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={palette.white} />
              ) : (
                <>
                  <Ionicons name="paper-plane-outline" size={18} color={palette.white} />
                  <Text style={styles.publishButtonText}>Broadcast Notice</Text>
                </>
              )}
            </Pressable>
          </View>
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
  createButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: palette.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  createButtonText: {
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
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 4,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  chipActive: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  chipText: {
    fontSize: 12,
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
  emptySub: {
    fontSize: 13,
    color: palette.muted,
    textAlign: 'center',
  },
  card: {
    backgroundColor: palette.white,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
    gap: 12,
  },
  pinnedCard: {
    borderColor: '#FDE68A',
    backgroundColor: '#FFFDF5',
  },
  readCard: {
    opacity: 0.9,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  pinBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pinBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
  },
  priorityBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  priorityBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  audienceBadge: {
    backgroundColor: palette.soft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  audienceBadgeText: {
    fontSize: 11,
    color: palette.muted,
    fontWeight: '600',
  },
  deleteButton: {
    padding: 4,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: palette.primary,
    letterSpacing: -0.3,
  },
  cardBody: {
    fontSize: 14,
    color: palette.ink,
    lineHeight: 21,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: palette.soft,
  },
  footerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  footerText: {
    fontSize: 12,
    color: palette.muted,
    fontWeight: '500',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: palette.background,
  },
  modalContent: {
    padding: 20,
    paddingBottom: 40,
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
  modalForm: {
    gap: 16,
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
    backgroundColor: palette.white,
  },
  prioritySelector: {
    flexDirection: 'row',
    gap: 8,
  },
  priorityOption: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  priorityOptionActive: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  priorityOptionText: {
    fontSize: 11,
    fontWeight: '700',
    color: palette.muted,
  },
  priorityOptionTextActive: {
    color: palette.white,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  checkboxLabel: {
    fontSize: 14,
    color: palette.ink,
    fontWeight: '500',
  },
  publishButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: palette.primary,
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 8,
  },
  publishButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.white,
  },
});
