import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { CompanyHoliday, Session } from '@upasthiq/contracts';
import { api, getCached } from '../api';
import { palette } from '../ui';

interface HolidaysScreenProps {
  session?: Session;
  onError?: (e: unknown) => Promise<void>;
  onBack?: () => void;
}

export function HolidaysScreen({ session, onError, onBack }: HolidaysScreenProps) {
  const cachedHolidays = getCached<{ items: CompanyHoliday[] }>('/holidays')?.items;
  const [holidays, setHolidays] = useState<CompanyHoliday[]>(() => cachedHolidays ?? []);
  const [loading, setLoading] = useState(!cachedHolidays);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | 'mandatory' | 'floating' | 'upcoming'>('all');
  const [optedFloatingIds, setOptedFloatingIds] = useState<string[]>([]);
  const [optingId, setOptingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadHolidays() {
      try {
        const response = await api<any>('/holidays');
        if (active) {
          const list: CompanyHoliday[] = response.items || response || [];
          setHolidays(list);
        }
      } catch (err: any) {
        if (active) {
          setError(err.message || 'Error fetching holidays');
          if (onError) onError(err);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    loadHolidays();
    return () => {
      active = false;
    };
  }, []);

  // Today in YYYY-MM-DD
  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  // Find next upcoming holiday
  const nextHoliday = useMemo(() => {
    return holidays
      .filter((h) => h.date >= todayStr)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
  }, [holidays, todayStr]);

  // Days until next holiday
  const daysUntilNext = useMemo(() => {
    if (!nextHoliday) return null;
    const diffMs = new Date(nextHoliday.date).getTime() - new Date(todayStr).getTime();
    return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
  }, [nextHoliday, todayStr]);

  // Filtered Holidays
  const filteredHolidays = useMemo(() => {
    return holidays.filter((h) => {
      if (filter === 'mandatory') return !h.isFloating && h.type !== 'optional';
      if (filter === 'floating') return Boolean(h.isFloating || h.type === 'optional');
      if (filter === 'upcoming') return h.date >= todayStr;
      return true;
    });
  }, [holidays, filter, todayStr]);

  // Group by Month (e.g. "October 2026")
  const groupedByMonth = useMemo(() => {
    const groups: { monthKey: string; monthName: string; items: CompanyHoliday[] }[] = [];
    const map = new Map<string, CompanyHoliday[]>();

    filteredHolidays.forEach((h) => {
      const d = new Date(h.date);
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const monthName = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      if (!map.has(monthKey)) {
        map.set(monthKey, []);
        groups.push({ monthKey, monthName, items: map.get(monthKey)! });
      }
      map.get(monthKey)!.push(h);
    });

    return groups;
  }, [filteredHolidays]);

  // Handle opt-in for floating holiday
  async function handleToggleFloating(holiday: CompanyHoliday) {
    const isOpted = optedFloatingIds.includes(holiday.id);
    setOptingId(holiday.id);
    try {
      if (isOpted) {
        setOptedFloatingIds((prev) => prev.filter((id) => id !== holiday.id));
        Alert.alert('Holiday Unselected', `You have unselected ${holiday.name}.`);
      } else {
        if (optedFloatingIds.length >= 2) {
          Alert.alert(
            'Limit Reached',
            'You can select a maximum of 2 floating/restricted holidays per calendar year according to company policy.'
          );
          return;
        }
        setOptedFloatingIds((prev) => [...prev, holiday.id]);
        Alert.alert(
          'Floating Holiday Selected',
          `You have opted for ${holiday.name} on ${holiday.date}. This will be reflected in your schedule.`
        );
      }
    } finally {
      setOptingId(null);
    }
  }

  // Check if a holiday creates a long weekend (falls on Friday or Monday)
  function isLongWeekend(holiday: CompanyHoliday): boolean {
    const d = new Date(holiday.date);
    const day = d.getDay(); // 1 = Mon, 5 = Fri
    return day === 1 || day === 5;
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

          <View style={styles.yearBadge}>
            <Ionicons name="calendar" size={14} color={palette.emerald} />
            <Text style={styles.yearBadgeText}>{new Date().getFullYear()} Calendar</Text>
          </View>
        </View>

        <Text style={styles.title}>Company Holidays</Text>
        <Text style={styles.subtitle}>
          Official holiday calendar, mandatory observances, and floating holiday selections.
        </Text>

        {/* Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => setFilter('all')}
            style={[styles.filterChip, filter === 'all' && styles.filterChipActive]}
          >
            <Text
              style={[
                styles.filterChipText,
                filter === 'all' && styles.filterChipTextActive,
              ]}
            >
              All ({holidays.length})
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => setFilter('upcoming')}
            style={[styles.filterChip, filter === 'upcoming' && styles.filterChipActive]}
          >
            <Text
              style={[
                styles.filterChipText,
                filter === 'upcoming' && styles.filterChipTextActive,
              ]}
            >
              Upcoming
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => setFilter('mandatory')}
            style={[styles.filterChip, filter === 'mandatory' && styles.filterChipActive]}
          >
            <Text
              style={[
                styles.filterChipText,
                filter === 'mandatory' && styles.filterChipTextActive,
              ]}
            >
              Public / Mandatory
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => setFilter('floating')}
            style={[styles.filterChip, filter === 'floating' && styles.filterChipActive]}
          >
            <Text
              style={[
                styles.filterChipText,
                filter === 'floating' && styles.filterChipTextActive,
              ]}
            >
              Floating / Optional
            </Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* Error banner */}
      {error ? (
        <View style={styles.errorNotice}>
          <Ionicons name="alert-circle-outline" size={18} color={palette.error} />
          <Text style={styles.errorNoticeText}>{error}</Text>
        </View>
      ) : null}

      {/* Next Upcoming Holiday Hero Card */}
      {nextHoliday && !loading ? (
        <View style={styles.heroCard}>
          <View style={styles.heroHeader}>
            <View style={styles.heroIconBox}>
              <Ionicons name="sparkles" size={20} color="#15803D" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroEyebrow}>NEXT UPCOMING HOLIDAY</Text>
              <Text style={styles.heroTitle}>{nextHoliday.name}</Text>
            </View>
            <View style={styles.countdownBadge}>
              <Text style={styles.countdownNumber}>
                {daysUntilNext === 0 ? 'Today!' : `${daysUntilNext}d`}
              </Text>
              <Text style={styles.countdownSub}>
                {daysUntilNext === 0 ? '' : 'remaining'}
              </Text>
            </View>
          </View>

          <View style={styles.heroDetails}>
            <View style={styles.heroDetailItem}>
              <Ionicons name="calendar-outline" size={15} color={palette.muted} />
              <Text style={styles.heroDetailText}>{nextHoliday.date}</Text>
            </View>
            <View style={styles.heroDetailItem}>
              <Ionicons name="time-outline" size={15} color={palette.muted} />
              <Text style={styles.heroDetailText}>{nextHoliday.dayOfWeek}</Text>
            </View>
            {isLongWeekend(nextHoliday) ? (
              <View style={styles.longWeekendPill}>
                <Ionicons name="airplane-outline" size={13} color="#B45309" />
                <Text style={styles.longWeekendText}>Long Weekend!</Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Loading indicator */}
      {loading && holidays.length === 0 ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={palette.primary} />
          <Text style={styles.loadingText}>Loading company holiday calendar…</Text>
        </View>
      ) : groupedByMonth.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="calendar-clear-outline" size={40} color={palette.muted} />
          <Text style={styles.emptyTitle}>No holidays found</Text>
          <Text style={styles.emptySubtitle}>
            No company holidays match your selected filter criteria.
          </Text>
        </View>
      ) : (
        /* Monthly Grouped Holiday List */
        groupedByMonth.map((group) => (
          <View key={group.monthKey} style={styles.monthSection}>
            <View style={styles.monthHeader}>
              <Text style={styles.monthTitle}>{group.monthName}</Text>
              <View style={styles.monthCountBadge}>
                <Text style={styles.monthCountText}>
                  {group.items.length} {group.items.length === 1 ? 'day' : 'days'}
                </Text>
              </View>
            </View>

            <View style={styles.holidayCardsList}>
              {group.items.map((holiday) => {
                const isPast = holiday.date < todayStr;
                const isFloating = Boolean(holiday.isFloating || holiday.type === 'optional');
                const isOpted = optedFloatingIds.includes(holiday.id);
                const longWk = isLongWeekend(holiday);
                const dayNum = holiday.date.split('-')[2];

                return (
                  <View
                    key={holiday.id || holiday.date}
                    style={[styles.holidayCard, isPast && styles.holidayCardPast]}
                  >
                    <View style={styles.dateBlock}>
                      <Text style={[styles.dateBlockNum, isPast && styles.textMuted]}>
                        {dayNum}
                      </Text>
                      <Text style={[styles.dateBlockDay, isPast && styles.textMuted]}>
                        {holiday.dayOfWeek ? holiday.dayOfWeek.slice(0, 3).toUpperCase() : 'DAY'}
                      </Text>
                    </View>

                    <View style={styles.holidayMain}>
                      <View style={styles.holidayTitleRow}>
                        <Text
                          style={[
                            styles.holidayName,
                            isPast && styles.textMuted,
                          ]}
                        >
                          {holiday.name}
                        </Text>
                      </View>

                      <View style={styles.badgeRow}>
                        {isFloating ? (
                          <View style={styles.floatingBadge}>
                            <Text style={styles.floatingBadgeText}>Optional / Floating</Text>
                          </View>
                        ) : (
                          <View style={styles.mandatoryBadge}>
                            <Text style={styles.mandatoryBadgeText}>Mandatory Holiday</Text>
                          </View>
                        )}

                        {longWk ? (
                          <View style={styles.longWkSmallPill}>
                            <Text style={styles.longWkSmallText}>Long Weekend</Text>
                          </View>
                        ) : null}

                        {isPast ? (
                          <View style={styles.pastBadge}>
                            <Text style={styles.pastBadgeText}>Observed</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>

                    {/* Floating Holiday Opt-in Action */}
                    {isFloating && !isPast ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => handleToggleFloating(holiday)}
                        disabled={optingId === holiday.id}
                        style={[
                          styles.optInButton,
                          isOpted && styles.optInButtonActive,
                        ]}
                      >
                        {optingId === holiday.id ? (
                          <ActivityIndicator size="small" color={isOpted ? '#FFF' : palette.primary} />
                        ) : (
                          <>
                            <Ionicons
                              name={isOpted ? 'checkmark-circle' : 'add-circle-outline'}
                              size={16}
                              color={isOpted ? '#FFF' : palette.primary}
                            />
                            <Text
                              style={[
                                styles.optInButtonText,
                                isOpted && styles.optInButtonTextActive,
                              ]}
                            >
                              {isOpted ? 'Selected' : 'Select'}
                            </Text>
                          </>
                        )}
                      </Pressable>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ))
      )}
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
    gap: 16,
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
  yearBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  yearBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803D',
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
  filterScroll: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 4,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  filterChipActive: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
  },
  filterChipTextActive: {
    color: palette.white,
  },
  errorNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 14,
    borderRadius: 12,
  },
  errorNoticeText: {
    color: palette.error,
    fontSize: 13,
  },
  heroCard: {
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
    gap: 12,
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  heroIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: '#15803D',
    letterSpacing: 0.8,
  },
  heroTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.primary,
  },
  countdownBadge: {
    alignItems: 'center',
    backgroundColor: palette.white,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  countdownNumber: {
    fontSize: 14,
    fontWeight: '800',
    color: '#15803D',
  },
  countdownSub: {
    fontSize: 9,
    color: palette.muted,
  },
  heroDetails: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#DCFCE7',
  },
  heroDetailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroDetailText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.ink,
  },
  longWeekendPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  longWeekendText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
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
  monthSection: {
    gap: 8,
  },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  monthTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: palette.primary,
    letterSpacing: -0.3,
  },
  monthCountBadge: {
    backgroundColor: palette.soft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  monthCountText: {
    fontSize: 11,
    fontWeight: '600',
    color: palette.muted,
  },
  holidayCardsList: {
    gap: 8,
  },
  holidayCard: {
    backgroundColor: palette.white,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: palette.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  holidayCardPast: {
    opacity: 0.6,
    backgroundColor: '#F8FAFC',
  },
  dateBlock: {
    width: 44,
    height: 48,
    backgroundColor: palette.soft,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateBlockNum: {
    fontSize: 18,
    fontWeight: '800',
    color: palette.primary,
    lineHeight: 22,
  },
  dateBlockDay: {
    fontSize: 9,
    fontWeight: '700',
    color: palette.muted,
  },
  holidayMain: {
    flex: 1,
    gap: 4,
  },
  holidayTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  holidayName: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.ink,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  mandatoryBadge: {
    backgroundColor: '#E0E7FF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  mandatoryBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#3730A3',
  },
  floatingBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  floatingBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#92400E',
  },
  longWkSmallPill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  longWkSmallText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#166534',
  },
  pastBadge: {
    backgroundColor: palette.soft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  pastBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: palette.muted,
  },
  optInButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: palette.primary,
    backgroundColor: palette.white,
  },
  optInButtonActive: {
    backgroundColor: palette.primary,
    borderColor: palette.primary,
  },
  optInButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.primary,
  },
  optInButtonTextActive: {
    color: palette.white,
  },
  textMuted: {
    color: palette.muted,
  },
});
