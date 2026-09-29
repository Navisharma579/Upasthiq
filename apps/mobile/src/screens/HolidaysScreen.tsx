import React, { useState, useEffect } from 'react';
import { View, FlatList, ActivityIndicator, Text } from 'react-native';
import type { Session } from '@upasthiq/contracts';
import { Button, Notice, Detail, palette, styles } from '../ui';
import { api } from '../api';

interface HolidaysScreenProps {
  session: Session;
  onError: (e: unknown) => Promise<void>;
}

export function HolidaysScreen({ session, onError }: HolidaysScreenProps) {
  const [holidays, setHolidays] = useState<any[]>([]);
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
            {holiday.description ? <Detail label="Description" value={holiday.description} /> : null}
          </View>
        ))
      )}
    </View>
  );
}
