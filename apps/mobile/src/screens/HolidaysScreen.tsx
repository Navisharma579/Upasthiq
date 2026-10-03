import React, { useState, useEffect } from 'react';
import { View, ActivityIndicator, Text } from 'react-native';
import type { CompanyHoliday, Session } from '@upasthiq/contracts';
import { Notice, Detail, palette, styles } from '../ui';
import { api } from '../api';

interface HolidaysScreenProps {
  session?: Session;
  onError?: (e: unknown) => Promise<void>;
}

export function HolidaysScreen({ session: _session, onError: _onError }: HolidaysScreenProps) {
  const [holidays, setHolidays] = useState<CompanyHoliday[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadHolidays() {
      try {
        const response = await api<any>('/holidays');
        if (active) {
            setHolidays(response.items || response);
        }
      } catch (err: any) {
        if (active) {
            setError(err.message || 'Error fetching holidays');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    loadHolidays();
    return () => { active = false; };
  }, []);

  return (
    <View style={{ gap: 16 }}>
      <Text style={styles.cardTitle}>Holiday Calendar</Text>
      {error ? <Notice error>{error}</Notice> : null}
      {loading ? (
        <ActivityIndicator size="large" color={palette.primary} />
      ) : (
        holidays.map((holiday, i) => (
          <View key={holiday.id || i} style={styles.card}>
            <Text style={styles.label}>{holiday.date}</Text>
            <Detail label="Name" value={holiday.name} />
            <Detail label="Type" value={holiday.type} />
            <Detail label="Day" value={holiday.dayOfWeek} />
            {holiday.isFloating ? <Detail label="Note" value="Optional / Floating holiday" /> : null}
          </View>
        ))
      )}
    </View>
  );
}
