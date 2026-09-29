import React, { useState, useEffect } from 'react';
import { View, Text } from 'react-native';
import type { Session } from '@upasthiq/contracts';
import { Button, Notice, Detail, palette, styles } from '../ui';
import { api } from '../api';

export function LeavesScreen({ session, onError }: { session: Session, onError: (e: unknown) => Promise<void> }) {
  const [balances, setBalances] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadData() {
      try {
        const bal = await api<any>('/leaves/balances');
        if (active) {
            setBalances(bal.balances || bal.items || bal);
        }
      } catch (err: any) {
        if (active) setError(err.message || 'Error');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadData();
    return () => { active = false; };
  }, []);

  return (
    <View style={{ gap: 16 }}>
      <Text style={styles.cardTitle}>Leave Balances</Text>
      {error ? <Notice error>{error}</Notice> : null}
      {!loading && balances.map((b, i) => (
        <View key={b.id || i} style={styles.card}>
          <Text style={styles.label}>{b.name}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Detail label="Available" value={String(b.available)} />
            <Detail label="Accrued" value={String(b.accrued)} />
            <Detail label="Consumed" value={String(b.consumed)} />
          </View>
        </View>
      ))}
    </View>
  );
}
