// Log login. Superadmin: login admin PT. Admin PT: login admin lain dan karyawan di PT-nya (dibatasi RLS).
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Text, TextInput } from '../ui/Text';
import { Card } from '../ui/Card';
import { Choices } from '../ui/Chart';
import { AttendanceService } from '../../services/attendanceService';
import { LoginLog } from '../../types/attendance';
import { colors, fontSize, radius, spacing, touch } from '../../theme';

const when = (iso: string) =>
  new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const AdminLoginLog: React.FC<{ isSuper: boolean }> = ({ isSuper }) => {
  const [logs, setLogs] = useState<LoginLog[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<'all' | 'admin' | 'employee'>('all');

  useEffect(() => {
    AttendanceService.getLoginLogs().then(setLogs).catch((e) => setError(e?.message || 'Gagal memuat log login.'));
  }, []);

  if (error) return <Text style={styles.error}>{error}</Text>;
  if (!logs) return <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />;

  const needle = query.trim().toLowerCase();
  const shown = logs.filter(
    (l) =>
      (role === 'all' || l.role === role) &&
      (!needle || l.userName.toLowerCase().includes(needle) || (l.companyName || '').toLowerCase().includes(needle)),
  );

  return (
    <Card
      title={isSuper ? 'Login admin PT' : 'Login di PT Anda'}
      subtitle={`${shown.length} dari ${logs.length} login terakhir`}
    >
      <View style={styles.toolbar}>
        <View style={styles.search}>
          <Feather name="search" size={18} color={colors.faint} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder={isSuper ? 'Cari nama admin atau PT' : 'Cari nama'}
            accessibilityLabel="Cari log login"
          />
        </View>
        {!isSuper && (
          <Choices
            label="Peran"
            options={[{ value: 'all', label: 'Semua' }, { value: 'admin', label: 'Admin' }, { value: 'employee', label: 'Karyawan' }]}
            value={role}
            onChange={setRole}
          />
        )}
      </View>
      {shown.length === 0 && <Text style={styles.muted}>Belum ada login yang tercatat.</Text>}
      {shown.map((l) => (
        <View key={l.id} style={styles.row}>
          <View style={styles.main}>
            <Text style={styles.name} numberOfLines={1}>{l.userName || 'Tanpa nama'}</Text>
            <Text style={styles.muted} numberOfLines={1}>
              {[isSuper ? l.companyName : l.role === 'admin' ? 'Admin' : 'Karyawan', l.device].filter(Boolean).join('  ·  ')}
            </Text>
          </View>
          <Text style={styles.time}>{when(l.at)}</Text>
        </View>
      ))}
    </Card>
  );
};

const styles = StyleSheet.create({
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md, alignItems: 'center' },
  search: {
    flexGrow: 1, flexBasis: 260, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.inputMinHeight,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 44, fontSize: fontSize.sm, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  main: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  muted: { fontSize: fontSize.sm, color: colors.muted },
  time: { fontSize: fontSize.sm, color: colors.muted, fontVariant: ['tabular-nums'] },
  error: { fontSize: fontSize.sm, color: colors.dangerInk, marginTop: spacing.lg },
});
