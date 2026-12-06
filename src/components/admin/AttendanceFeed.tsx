// Papan kehadiran hari ini: satu baris per orang, cap masuk dan pulang pada sumbu jam yang sama.
import React, { useMemo, useState } from 'react';
import { StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Text, TextInput, fieldBox } from '../ui/Text';
import { AttendanceRecord, OfficeSettings, UserProfile } from '../../types/attendance';
import { Badge } from '../ui/Badge';
import { DayRail } from '../ui/DayRail';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { Avatar } from '../ui/Avatar';
import { DepartmentFilter } from '../ui/DepartmentFilter';
import { deptName } from '../../utils/staff';
import { clockWIB, railPos } from '../../utils/rail';
import { t } from '../../i18n';

interface AttendanceFeedProps {
  attendances: AttendanceRecord[];
  employees: UserProfile[];
  /** Karyawan yang libur shift hari ini. */
  offIds: string[];
  offices: OfficeSettings[];
  onSelectRecord: (record: AttendanceRecord) => void;
  onSelectEmployee: (employee: UserProfile) => void;
}

type Filter = 'all' | 'none' | 'luring' | 'daring' | 'izin_sakit';

interface Row {
  id: string;
  name: string;
  detail: string;
  employee?: UserProfile;
  records: AttendanceRecord[];
  clockIn?: AttendanceRecord;
  clockOut?: AttendanceRecord;
}

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Semua' },
  { key: 'none', label: 'Belum absen' },
  { key: 'luring', label: 'Di kantor' },
  { key: 'daring', label: 'Di luar' },
  { key: 'izin_sakit', label: 'Pengajuan' },
];

const isRequest = (r: AttendanceRecord) => r.type === 'izin_sakit' || r.sessionType === 'izin_sakit';
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

const RequestStatus: React.FC<{ record: AttendanceRecord }> = ({ record }) => {
  const kind = record.reason?.includes('[LEMBUR]') ? 'lembur' : record.reason?.includes('[TELAT') ? 'telat' : record.status === 'sakit' ? 'sakit' : 'izin';
  const name = { lembur: 'Lembur', telat: 'Izin telat', sakit: 'Sakit', izin: 'Izin' }[kind];
  if (record.approvalStatus === 'pending') return <Badge type="menunggu" label={`${name}, menunggu`} />;
  if (record.approvalStatus === 'rejected') return <Badge type="ditolak" label={`${name}, ditolak`} />;
  return <Badge type={kind} label={name} />;
};

export const AttendanceFeed: React.FC<AttendanceFeedProps> = ({
  attendances,
  employees,
  offIds,
  offices,
  onSelectRecord,
  onSelectEmployee,
}) => {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [dept, setDept] = useState('');
  const { width } = useWindowDimensions();
  const wide = width >= 1000;

  const rows = useMemo<Row[]>(() => {
    const map = new Map<string, Row>();
    employees.forEach((e) =>
      map.set(e.id, { id: e.id, name: e.fullName, detail: deptName(e.department), employee: e, records: [] })
    );
    attendances.forEach((r) => {
      if (!map.has(r.userId)) map.set(r.userId, { id: r.userId, name: r.userName, detail: r.userEmail, records: [] });
      map.get(r.userId)!.records.push(r);
    });
    const list = Array.from(map.values());
    list.forEach((row) => {
      row.records.sort((a, b) => a.clockInTime.localeCompare(b.clockInTime));
      row.clockIn = row.records.find((r) => !isRequest(r) && r.sessionType === 'masuk');
      row.clockOut = row.records.find((r) => !isRequest(r) && r.sessionType === 'pulang');
    });
    // Yang belum absen di atas karena itu yang perlu ditindak; yang libur paling bawah.
    const rank = (row: Row) => (row.records.length ? 1 : offIds.includes(row.id) ? 2 : 0);
    return list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }, [attendances, employees, offIds]);

  // Sumbu jam: jam kantor ditambah satu jam di tiap ujung, melebar bila ada cap di luar itu.
  const hours = attendances.filter((r) => !isRequest(r)).map((r) => Number(clockWIB(r.clockInTime).slice(0, 2)));
  const startH = Number((offices[0]?.workStartTime || '08:00').slice(0, 2));
  const endH = Number((offices[0]?.workEndTime || '17:00').slice(0, 2));
  const from = Math.max(0, Math.min(startH - 1, ...hours));
  const to = Math.min(23, Math.max(endH + 1, startH + 2, ...hours.map((h) => h + 1)));
  const axis = { start: hh(from), end: hh(to) };
  const step = Math.ceil((to - from) / 5);
  const ticks = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => hh(from + i * step));
  const now = clockWIB(new Date().toISOString());

  const matches = (row: Row, f: Filter) =>
    f === 'all' ? true : f === 'none' ? row.records.length === 0 && !offIds.includes(row.id) : row.records.some((r) => r.type === f);

  const q = search.trim().toLowerCase();
  const inDept = rows.filter((row) => !dept || (row.employee && deptName(row.employee.department) === dept));
  const visible = inDept.filter(
    (row) => matches(row, filter) && (!q || row.name.toLowerCase().includes(q) || (row.employee?.email || row.detail).toLowerCase().includes(q))
  );

  return (
    <View style={styles.board}>
      <View style={styles.tools}>
        <View style={styles.filters}>
          {FILTERS.map((f) => {
            const on = filter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                onPress={() => setFilter(f.key)}
                style={[styles.filter, on && styles.filterOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.filterText, on && styles.filterTextOn]}>
                  {f.label} {inDept.filter((r) => matches(r, f.key)).length}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={styles.finders}>
        <DepartmentFilter people={employees} value={dept} onChange={setDept} style={styles.finder} />
        <View style={[styles.search, styles.finder]} {...fieldBox}>
          <Feather name="search" size={18} color={colors.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari nama"
            placeholderTextColor={colors.muted}
            accessibilityLabel="Cari nama karyawan"
            value={search}
            onChangeText={setSearch}
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('Hapus pencarian')}>
              <Feather name="x" size={18} color={colors.muted} />
            </TouchableOpacity>
          )}
        </View>
        </View>
      </View>

      {wide && visible.length > 0 && (
        <View style={styles.axisRow}>
          <View style={styles.who} />
          <View style={styles.axis}>
            {ticks.map((t) => (
              <Text key={t} style={[styles.tick, { left: `${railPos(t, axis.start, axis.end) * 100}%` }]}>{t}</Text>
            ))}
          </View>
          <View style={styles.result} />
        </View>
      )}

      {visible.length === 0 ? (
        <Text style={styles.empty}>
          {q
            ? `Tidak ada nama yang cocok dengan "${search.trim()}".`
            : filter === 'none'
            ? 'Semua karyawan sudah absen hari ini.'
            : 'Belum ada data untuk pilihan ini.'}
        </Text>
      ) : (
        visible.map((row) => {
          const photo = row.clockIn?.photoUrl || row.records[0]?.photoUrl;
          const place = row.clockIn ? (row.clockIn.type === 'daring' ? 'Di luar kantor' : row.clockIn.officeName) : undefined;
          const rail = row.clockIn ? (
            <DayRail
              compact
              {...axis}
              now={now}
              clockIn={clockWIB(row.clockIn.clockInTime)}
              clockOut={row.clockOut ? clockWIB(row.clockOut.clockInTime) : undefined}
            />
          ) : null;
          return (
            <View key={row.id} style={[styles.row, wide && styles.rowWide]}>
              <View style={styles.rowTop}>
                <TouchableOpacity
                  activeOpacity={0.7}
                  disabled={!row.employee}
                  onPress={() => row.employee && onSelectEmployee(row.employee)}
                  style={[styles.who, !wide && styles.whoNarrow]}
                  accessibilityRole="button"
                  accessibilityLabel={t(`Rekap ${row.name}`)}
                >
                  <Avatar name={row.name} url={photo} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.name} numberOfLines={1}>{row.name}</Text>
                    <Text style={styles.detail} numberOfLines={1}>{place ? `${row.detail}, ${place}` : row.detail}</Text>
                  </View>
                </TouchableOpacity>
                {wide && <View style={{ flex: 1 }}>{rail || <View style={styles.railEmpty} />}</View>}
                <View style={styles.result}>
                  {row.records.length === 0 && (
                    <Badge type="belum_absen" label={offIds.includes(row.id) ? 'Libur' : 'Belum absen'} />
                  )}
                  {row.records.map((r) => (
                    <TouchableOpacity
                      key={r.id}
                      onPress={() => onSelectRecord(r)}
                      hitSlop={6}
                      style={styles.record}
                      accessibilityRole="button"
                      accessibilityLabel={t(`Lihat bukti ${row.name}`)}
                    >
                      {isRequest(r) ? (
                        <RequestStatus record={r} />
                      ) : (
                        <Text style={styles.time}>
                          {r.sessionType === 'pulang' ? 'Pulang' : 'Masuk'} <Text style={styles.timeValue}>{clockWIB(r.clockInTime)}</Text>
                        </Text>
                      )}
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
              {!wide && rail}
            </View>
          );
        })
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  board: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, marginBottom: spacing.lg },
  tools: { gap: spacing.sm, paddingVertical: spacing.sm },
  // Turun baris kalau tidak muat, jangan digulir ke samping: pilihan yang terpotong tidak terlihat
  filters: { flexDirection: 'row', flexWrap: 'wrap' },
  finders: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  finder: { width: 'auto', flexGrow: 1, flexShrink: 1, flexBasis: 240 },
  filter: { minHeight: 44, justifyContent: 'center', marginRight: spacing.lg, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  filterOn: { borderBottomColor: colors.primary },
  filterText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.muted, fontVariant: ['tabular-nums'] },
  filterTextOn: { color: colors.primaryDark, fontWeight: '600' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: touch.inputMinHeight,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: fontSize.sm, color: colors.ink, paddingVertical: 8 },
  axisRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, height: 28 },
  axis: { flex: 1, height: 20, marginHorizontal: 9 },
  tick: { position: 'absolute', width: 48, marginLeft: -24, textAlign: 'center', fontSize: fontSize.xs, color: colors.muted, fontVariant: ['tabular-nums'] },
  row: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 12, gap: 6 },
  rowWide: { paddingVertical: 8 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12, width: 270, minWidth: 0 },
  whoNarrow: { width: 'auto', flex: 1 },
  name: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  detail: { fontSize: fontSize.xs, color: colors.muted, marginTop: 2 },
  railEmpty: { height: 6, borderRadius: 3, marginHorizontal: 9, backgroundColor: colors.surfaceSoft },
  result: { minWidth: 110, alignItems: 'flex-end' },
  record: { minHeight: 26, justifyContent: 'center' },
  time: { fontSize: fontSize.sm, color: colors.muted },
  timeValue: { fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  empty: { fontSize: fontSize.sm, color: colors.muted, paddingVertical: spacing.xl },
});
