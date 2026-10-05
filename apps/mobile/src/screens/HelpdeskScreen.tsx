import React, { useEffect, useState } from 'react';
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
import type { Session, Ticket, TicketCategory, TicketComment, TicketStatus } from '@upasthiq/contracts';
import { api, getCached } from '../api';
import { palette } from '../ui';

interface HelpdeskScreenProps {
  session: Session;
  onError: (e: unknown) => Promise<void>;
  onBack?: () => void;
}

const CATEGORIES: { id: TicketCategory; label: string; icon: string }[] = [
  { id: 'payroll', label: 'Payroll & Salary', icon: 'wallet-outline' },
  { id: 'leave', label: 'Leave & Absence', icon: 'calendar-outline' },
  { id: 'attendance', label: 'Attendance & Punch', icon: 'time-outline' },
  { id: 'it_support', label: 'IT & Equipment', icon: 'laptop-outline' },
  { id: 'benefits', label: 'Benefits & Claims', icon: 'shield-checkmark-outline' },
  { id: 'policy', label: 'Company Policy', icon: 'document-text-outline' },
  { id: 'grievance', label: 'Grievance / HR', icon: 'people-outline' },
  { id: 'other', label: 'Other Inquiries', icon: 'help-circle-outline' },
];

export function HelpdeskScreen({ session, onError, onBack }: HelpdeskScreenProps) {
  const currentRole = session.user.role;
  const isManager = ['owner', 'hr'].includes(currentRole);

  const cachedTickets = getCached<{ items: Ticket[] }>('/tickets?limit=50')?.items;

  // Data state
  const [tickets, setTickets] = useState<Ticket[]>(() => cachedTickets ?? []);
  const [loading, setLoading] = useState(!cachedTickets);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  // Status Filter: 'all' | 'open' | 'in_progress' | 'resolved' | 'closed'
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [viewScope, setViewScope] = useState<'all' | 'mine'>('all');

  // Raise Ticket Modal
  const [raiseModalOpen, setRaiseModalOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>('attendance');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high'>('normal');
  const [description, setDescription] = useState('');
  const [raising, setRaising] = useState(false);
  const [raiseError, setRaiseError] = useState('');

  // Ticket Thread & Details Modal
  const [activeTicket, setActiveTicket] = useState<Ticket | null>(null);
  const [comments, setComments] = useState<TicketComment[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState(false);

  async function loadTickets(isRefresh = false) {
    if (isRefresh) setRefreshing(true);
    else if (!cachedTickets && tickets.length === 0) setLoading(true);
    setError('');

    try {
      const params = new URLSearchParams();
      params.set('limit', '50');
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (viewScope === 'mine') params.set('mine', 'true');

      const res = await api<{ items: Ticket[]; total: number }>(`/tickets?${params.toString()}`);
      setTickets(res.items || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load tickets';
      setError(msg);
      await onError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void loadTickets();
  }, [statusFilter, viewScope]);

  // Load Ticket Details & Conversation
  async function openTicketThread(ticket: Ticket) {
    setActiveTicket(ticket);
    setThreadLoading(true);
    setComments([]);
    setReplyText('');
    try {
      const res = await api<{ ticket: Ticket; comments: TicketComment[] }>(`/tickets/${ticket.id}`);
      setActiveTicket(res.ticket);
      setComments(res.comments || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load ticket conversation');
    } finally {
      setThreadLoading(false);
    }
  }

  // Handle Raise Ticket Submit
  async function handleRaiseTicket() {
    setRaiseError('');
    if (subject.trim().length < 4) {
      setRaiseError('Subject must be at least 4 characters long.');
      return;
    }
    if (description.trim().length < 10) {
      setRaiseError('Please describe your issue in more detail (min 10 characters).');
      return;
    }

    setRaising(true);
    try {
      await api('/tickets', {
        method: 'POST',
        body: {
          subject: subject.trim(),
          category,
          priority,
          description: description.trim(),
        },
      });

      setRaiseModalOpen(false);
      setSubject('');
      setDescription('');
      setPriority('normal');
      setSuccessNotice('Your support ticket has been submitted successfully.');
      await loadTickets(true);
    } catch (err) {
      setRaiseError(err instanceof Error ? err.message : 'Failed to submit ticket');
    } finally {
      setRaising(false);
    }
  }

  // Handle Send Reply
  async function handleSendReply() {
    if (!activeTicket) return;
    if (!replyText.trim()) return;

    setReplySubmitting(true);
    try {
      await api(`/tickets/${activeTicket.id}/comments`, {
        method: 'POST',
        body: {
          body: replyText.trim(),
          isInternal: false,
        },
      });

      setReplyText('');
      // Reload comments
      const res = await api<{ ticket: Ticket; comments: TicketComment[] }>(`/tickets/${activeTicket.id}`);
      setComments(res.comments || []);
      setSuccessNotice('Reply posted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post reply');
    } finally {
      setReplySubmitting(false);
    }
  }

  // Handle Update Status (Admin)
  async function handleUpdateStatus(newStatus: TicketStatus) {
    if (!activeTicket) return;
    setStatusUpdating(true);
    try {
      const res = await api<{ ticket: Ticket }>(`/tickets/${activeTicket.id}`, {
        method: 'PATCH',
        body: {
          status: newStatus,
          resolution: newStatus === 'resolved' ? 'Resolved by Administration' : undefined,
        },
      });
      setActiveTicket(res.ticket);
      setSuccessNotice(`Ticket marked as ${newStatus}.`);
      await loadTickets(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update ticket status');
    } finally {
      setStatusUpdating(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={localStyles.container}>
      {/* Header Bar */}
      <View style={localStyles.header}>
        {onBack && (
          <Pressable accessibilityRole="button" onPress={onBack} style={localStyles.backButton}>
            <Ionicons name="arrow-back" size={20} color={palette.primary} />
            <Text style={localStyles.backText}>Back</Text>
          </Pressable>
        )}
        <View style={{ flex: 1 }}>
          <Text style={localStyles.title}>Helpdesk & Support</Text>
          <Text style={localStyles.subtitle}>
            {isManager
              ? 'Review employee inquiries, respond to tickets, and track resolutions.'
              : 'Submit inquiries for attendance, leave, payroll, or IT assistance.'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => void loadTickets(true)}
          disabled={loading || refreshing}
          style={localStyles.refreshButton}
        >
          <Ionicons
            name="refresh-outline"
            size={20}
            color={refreshing ? palette.muted : palette.primary}
          />
        </Pressable>
      </View>

      {/* Notices */}
      {error ? (
        <View style={localStyles.errorCard}>
          <Ionicons name="alert-circle" size={18} color="#DC2626" />
          <Text style={localStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      {successNotice ? (
        <View style={localStyles.successCard}>
          <Ionicons name="checkmark-circle" size={18} color="#16A34A" />
          <Text style={localStyles.successText}>{successNotice}</Text>
          <Pressable onPress={() => setSuccessNotice('')} style={{ marginLeft: 'auto' }}>
            <Ionicons name="close" size={16} color="#16A34A" />
          </Pressable>
        </View>
      ) : null}

      {/* Raise Ticket Primary Button */}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setRaiseError('');
          setRaiseModalOpen(true);
        }}
        style={localStyles.raiseBtn}
      >
        <Ionicons name="add-circle" size={20} color="#FFFFFF" />
        <Text style={localStyles.raiseBtnText}>Raise Support Ticket</Text>
      </Pressable>

      {/* Scope Switcher if Manager (All vs My Tickets) */}
      {isManager && (
        <View style={localStyles.scopeRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setViewScope('all')}
            style={[localStyles.scopePill, viewScope === 'all' && localStyles.activeScopePill]}
          >
            <Text style={[localStyles.scopePillText, viewScope === 'all' && localStyles.activeScopePillText]}>
              All Company Tickets
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setViewScope('mine')}
            style={[localStyles.scopePill, viewScope === 'mine' && localStyles.activeScopePill]}
          >
            <Text style={[localStyles.scopePillText, viewScope === 'mine' && localStyles.activeScopePillText]}>
              Raised By Me
            </Text>
          </Pressable>
        </View>
      )}

      {/* Status Filter Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={localStyles.statusScroll}>
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'open', label: 'Open' },
            { id: 'in_progress', label: 'In Progress' },
            { id: 'resolved', label: 'Resolved' },
            { id: 'closed', label: 'Closed' },
          ] as const
        ).map(item => {
          const isSelected = statusFilter === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => setStatusFilter(item.id)}
              style={[localStyles.statusTab, isSelected && localStyles.activeStatusTab]}
            >
              <Text style={[localStyles.statusTabText, isSelected && localStyles.activeStatusTabText]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Loading Indicator */}
      {loading && !refreshing && tickets.length === 0 ? (
        <View style={localStyles.loadingContainer}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={localStyles.loadingText}>Loading support tickets…</Text>
        </View>
      ) : null}

      {/* Tickets List */}
      <View style={{ gap: 12 }}>
          {tickets.length === 0 ? (
            <View style={localStyles.emptyCard}>
              <Ionicons name="chatbubbles-outline" size={32} color={palette.muted} />
              <Text style={localStyles.emptyText}>No support tickets found.</Text>
            </View>
          ) : (
            tickets.map(ticket => {
              const isOpen = ticket.status === 'open';
              const isInProgress = ticket.status === 'in_progress';
              const isResolved = ticket.status === 'resolved';

              let statusBg = '#F1F5F9';
              let statusColor = '#475569';
              if (isOpen) {
                statusBg = '#FEF3C7';
                statusColor = '#92400E';
              } else if (isInProgress) {
                statusBg = '#DBEAFE';
                statusColor = '#1E40AF';
              } else if (isResolved) {
                statusBg = '#DCFCE7';
                statusColor = '#166534';
              }

              let priorityColor = '#64748B';
              if (ticket.priority === 'high') priorityColor = '#DC2626';
              else if (ticket.priority === 'normal') priorityColor = '#2563EB';

              return (
                <View key={ticket.id} style={localStyles.ticketCard}>
                  {/* Header Row */}
                  <View style={localStyles.ticketHeaderRow}>
                    <View style={localStyles.categoryBadge}>
                      <Text style={localStyles.categoryBadgeText}>
                        {ticket.category.toUpperCase().replace('_', ' ')}
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', marginLeft: 'auto' }}>
                      <Text style={[localStyles.priorityText, { color: priorityColor }]}>
                        ● {ticket.priority.toUpperCase()}
                      </Text>
                      <View style={[localStyles.statusPill, { backgroundColor: statusBg }]}>
                        <Text style={[localStyles.statusPillText, { color: statusColor }]}>
                          {ticket.status.toUpperCase().replace('_', ' ')}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {/* Subject & Description */}
                  <Text style={localStyles.ticketSubject}>{ticket.subject}</Text>
                  <Text style={localStyles.ticketDesc} numberOfLines={2}>
                    {ticket.description}
                  </Text>

                  {/* Footer Row */}
                  <View style={localStyles.ticketFooterRow}>
                    <Text style={localStyles.ticketMeta}>
                      Raised by {ticket.raisedByName || 'Colleague'} · {ticket.createdAt.slice(0, 10)}
                    </Text>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void openTicketThread(ticket)}
                      style={localStyles.openThreadBtn}
                    >
                      <Ionicons name="chatbubble-ellipses-outline" size={14} color={palette.primary} />
                      <Text style={localStyles.openThreadBtnText}>Conversation</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </View>


      {/* Raise Ticket Modal */}
      <Modal
        visible={raiseModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setRaiseModalOpen(false)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            <View style={localStyles.modalHeader}>
              <Text style={localStyles.modalTitle}>Raise Support Ticket</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setRaiseModalOpen(false)}
                style={localStyles.closeModalBtn}
              >
                <Ionicons name="close" size={20} color={palette.muted} />
              </Pressable>
            </View>

            {raiseError ? (
              <View style={localStyles.errorCard}>
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={localStyles.errorText}>{raiseError}</Text>
              </View>
            ) : null}

            <ScrollView contentContainerStyle={{ gap: 14 }}>
              {/* Category Picker */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Category *</Text>
                <View style={localStyles.categoryGrid}>
                  {CATEGORIES.map(c => {
                    const isSelected = category === c.id;
                    return (
                      <Pressable
                        key={c.id}
                        accessibilityRole="button"
                        onPress={() => setCategory(c.id)}
                        style={[localStyles.categoryChip, isSelected && localStyles.activeCategoryChip]}
                      >
                        <Text
                          style={[
                            localStyles.categoryChipText,
                            isSelected && localStyles.activeCategoryChipText,
                          ]}
                        >
                          {c.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Subject */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Subject *</Text>
                <TextInput
                  value={subject}
                  onChangeText={setSubject}
                  placeholder="e.g. Discrepancy in September attendance punches"
                  style={localStyles.textInput}
                />
              </View>

              {/* Priority */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Priority *</Text>
                <View style={localStyles.priorityRow}>
                  {(
                    [
                      { id: 'low', label: 'Low' },
                      { id: 'normal', label: 'Normal' },
                      { id: 'high', label: 'High (Urgent)' },
                    ] as const
                  ).map(p => {
                    const isSel = priority === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        accessibilityRole="button"
                        onPress={() => setPriority(p.id)}
                        style={[localStyles.priorityOption, isSel && localStyles.activePriorityOption]}
                      >
                        <Text
                          style={[
                            localStyles.priorityOptionText,
                            isSel && localStyles.activePriorityOptionText,
                          ]}
                        >
                          {p.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Description */}
              <View style={localStyles.formGroup}>
                <Text style={localStyles.formLabel}>Detailed Description *</Text>
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  numberOfLines={4}
                  placeholder="Provide all relevant details, dates, or error messages so HR/IT can assist you promptly."
                  style={[localStyles.textInput, { height: 90, textAlignVertical: 'top' }]}
                />
              </View>

              {/* Actions */}
              <View style={localStyles.modalActionsRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setRaiseModalOpen(false)}
                  style={localStyles.secondaryModalBtn}
                >
                  <Text style={localStyles.secondaryModalBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleRaiseTicket()}
                  disabled={raising}
                  style={localStyles.primaryModalBtn}
                >
                  {raising ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={localStyles.primaryModalBtnText}>Submit Ticket</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Ticket Conversation & Details Modal */}
      <Modal
        visible={Boolean(activeTicket)}
        animationType="slide"
        transparent
        onRequestClose={() => setActiveTicket(null)}
      >
        <View style={localStyles.modalOverlay}>
          <View style={localStyles.modalContent}>
            {activeTicket && (
              <>
                <View style={localStyles.modalHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={localStyles.modalTitle}>{activeTicket.subject}</Text>
                    <Text style={localStyles.modalSubtitle}>
                      {activeTicket.category.toUpperCase().replace('_', ' ')} ·{' '}
                      {activeTicket.status.toUpperCase()}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setActiveTicket(null)}
                    style={localStyles.closeModalBtn}
                  >
                    <Ionicons name="close" size={20} color={palette.muted} />
                  </Pressable>
                </View>

                <ScrollView contentContainerStyle={{ gap: 12 }}>
                  {/* Original Description Card */}
                  <View style={localStyles.threadOriginalCard}>
                    <Text style={localStyles.threadOriginalHeader}>
                      {activeTicket.raisedByName} · {activeTicket.createdAt.slice(0, 16).replace('T', ' ')}
                    </Text>
                    <Text style={localStyles.threadOriginalBody}>{activeTicket.description}</Text>
                  </View>

                  {/* Admin Status Controls */}
                  {isManager && (
                    <View style={localStyles.adminStatusBox}>
                      <Text style={localStyles.adminStatusTitle}>Admin Status Control:</Text>
                      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                        {activeTicket.status !== 'in_progress' && (
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => void handleUpdateStatus('in_progress')}
                            disabled={statusUpdating}
                            style={[localStyles.statusActionBtn, { backgroundColor: '#DBEAFE' }]}
                          >
                            <Text style={[localStyles.statusActionBtnText, { color: '#1E40AF' }]}>
                              Mark In Progress
                            </Text>
                          </Pressable>
                        )}
                        {activeTicket.status !== 'resolved' && (
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => void handleUpdateStatus('resolved')}
                            disabled={statusUpdating}
                            style={[localStyles.statusActionBtn, { backgroundColor: '#DCFCE7' }]}
                          >
                            <Text style={[localStyles.statusActionBtnText, { color: '#166534' }]}>
                              Mark Resolved
                            </Text>
                          </Pressable>
                        )}
                        {activeTicket.status !== 'closed' && (
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => void handleUpdateStatus('closed')}
                            disabled={statusUpdating}
                            style={[localStyles.statusActionBtn, { backgroundColor: '#F1F5F9' }]}
                          >
                            <Text style={[localStyles.statusActionBtnText, { color: '#475569' }]}>
                              Close
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  )}

                  {/* Replies Timeline */}
                  <Text style={localStyles.timelineHeading}>
                    Conversation ({comments.length} replies)
                  </Text>

                  {threadLoading ? (
                    <ActivityIndicator size="small" color={palette.primary} />
                  ) : comments.length === 0 ? (
                    <Text style={localStyles.emptyRepliesText}>No replies yet on this ticket.</Text>
                  ) : (
                    comments.map(c => (
                      <View key={c.id} style={localStyles.commentCard}>
                        <View style={localStyles.commentHeader}>
                          <Text style={localStyles.commentAuthor}>{c.authorName}</Text>
                          <Text style={localStyles.commentTime}>
                            {c.createdAt.slice(0, 16).replace('T', ' ')}
                          </Text>
                        </View>
                        <Text style={localStyles.commentBody}>{c.body}</Text>
                      </View>
                    ))
                  )}

                  {/* Reply Input Box */}
                  <View style={localStyles.replyInputBox}>
                    <TextInput
                      value={replyText}
                      onChangeText={setReplyText}
                      multiline
                      numberOfLines={2}
                      placeholder="Type a reply…"
                      style={localStyles.replyTextInput}
                    />
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void handleSendReply()}
                      disabled={replySubmitting || !replyText.trim()}
                      style={[
                        localStyles.sendReplyBtn,
                        (!replyText.trim() || replySubmitting) && { opacity: 0.5 },
                      ]}
                    >
                      {replySubmitting ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Ionicons name="send" size={16} color="#FFFFFF" />
                      )}
                    </Pressable>
                  </View>
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: '#EEF2F6',
  },
  backText: {
    color: palette.primary,
    fontWeight: '600',
    fontSize: 13,
    marginLeft: 4,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: palette.primary,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 2,
    lineHeight: 16,
  },
  refreshButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#EEF2F6',
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 12,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    flex: 1,
  },
  successCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 10,
    padding: 12,
  },
  successText: {
    color: '#166534',
    fontSize: 13,
    flex: 1,
  },
  raiseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: palette.primary,
    borderRadius: 12,
    paddingVertical: 13,
    shadowColor: palette.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  raiseBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  scopeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  scopePill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#EEF2F6',
    alignItems: 'center',
  },
  activeScopePill: {
    backgroundColor: palette.primary,
  },
  scopePillText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  activeScopePillText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  statusScroll: {
    gap: 6,
    paddingVertical: 2,
  },
  statusTab: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    backgroundColor: '#EEF2F6',
  },
  activeStatusTab: {
    backgroundColor: palette.primary,
  },
  statusTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  activeStatusTabText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  loadingContainer: {
    padding: 40,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 13,
    color: palette.muted,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    color: palette.muted,
    textAlign: 'center',
  },
  ticketCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 8,
  },
  ticketHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  categoryBadge: {
    backgroundColor: '#F1F5F9',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  categoryBadgeText: {
    color: palette.primary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  priorityText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusPill: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  ticketSubject: {
    fontSize: 15,
    fontWeight: '800',
    color: palette.ink,
  },
  ticketDesc: {
    fontSize: 12,
    color: palette.muted,
    lineHeight: 18,
  },
  ticketFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
    paddingTop: 8,
    marginTop: 2,
  },
  ticketMeta: {
    fontSize: 11,
    color: '#94A3B8',
  },
  openThreadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: '#EEF2F6',
  },
  openThreadBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.primary,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '90%',
    gap: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.primary,
  },
  modalSubtitle: {
    fontSize: 12,
    color: palette.muted,
    marginTop: 2,
  },
  closeModalBtn: {
    padding: 4,
  },
  formGroup: {
    gap: 6,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.ink,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  categoryChip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  activeCategoryChip: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  categoryChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: palette.muted,
  },
  activeCategoryChipText: {
    color: '#166534',
    fontWeight: '700',
  },
  priorityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  priorityOption: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
  },
  activePriorityOption: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  priorityOptionText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  activePriorityOptionText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: palette.ink,
    backgroundColor: '#FFFFFF',
  },
  modalActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
    paddingBottom: 16,
  },
  secondaryModalBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#EEF2F6',
    alignItems: 'center',
  },
  secondaryModalBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: palette.primary,
  },
  primaryModalBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: palette.primary,
  },
  primaryModalBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  threadOriginalCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  threadOriginalHeader: {
    fontSize: 11,
    color: palette.muted,
    fontWeight: '600',
  },
  threadOriginalBody: {
    fontSize: 13,
    color: palette.ink,
    lineHeight: 18,
  },
  adminStatusBox: {
    backgroundColor: '#EFF6FF',
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  adminStatusTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E40AF',
  },
  statusActionBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  statusActionBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  timelineHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.ink,
    marginTop: 4,
  },
  emptyRepliesText: {
    fontSize: 12,
    color: palette.muted,
    fontStyle: 'italic',
    paddingVertical: 8,
  },
  commentCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  commentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  commentAuthor: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.primary,
  },
  commentTime: {
    fontSize: 10,
    color: palette.muted,
  },
  commentBody: {
    fontSize: 13,
    color: palette.ink,
    lineHeight: 18,
  },
  replyInputBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
    paddingBottom: 16,
  },
  replyTextInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    backgroundColor: '#FFFFFF',
    maxHeight: 70,
  },
  sendReplyBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
