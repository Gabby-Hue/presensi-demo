// Grafik kehadiran. Admin cabang: per hari, bulan, departemen. Admin pusat: ditambah per PT.
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from '../ui/Text';
import { AttendanceRecord, OfficeSettings, ShiftSwap, UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { Card } from '../ui/Card';
import { Choices, Donut, Part, RankBars, StackedColumns } from '../ui/Chart';
import { Stats } from '../ui/Stats';
import { SelectDropdown } from '../ui/SelectDropdown';
import { chartColors, colors, fontSize, spacing } from '../../theme';
import { todayWIB } from '../../utils/dates';
import { deptName } from '../../utils/staff';
import { swapOverrides } from '../../utils/shifts';
import { DayPoint, Insights, buildInsights, foldParts, monthStart, sumByMonth } from '../../utils/insights';
import { DAY_PALETTE } from '../user/MonthAttendanceCalendar';
import { readableDates } from './LeaveDetailModal';

interface Props {
  currentAdmin: UserProfile;
  users: UserProfile[];
  offices: OfficeSettings[];
  /** Diisi untuk admin pusat. */
  companies?: Array<{ id: string; name: string }>;
}

type Group = 'day' | 'month' | 'company' | 'dept';
type Measure = 'rate' | 'active' | 'staff' | 'hadir' | 'telat' | 'izin' | 'alpha';
type Counts = Omit<DayPoint, 'date'>;
type GroupData = { staff: UserProfile[]; data: Insights };

const MONTHS = 6;
const RANGES = [7, 14, 30].map((n) => ({ value: n, label: `${n} hari` }));
const SHAPES = [
  { value: 'bar', label: 'Batang' },
  { value: 'pie', label: 'Lingkaran' },
] as const;
const MEASURES: Array<{ value: Measure; label: string; unit: string; hint: string; percent?: boolean }> = [
  { value: 'rate', label: 'Tingkat kehadiran', unit: '', hint: 'Jumlah hadir dibagi jumlah hari kerja wajib.', percent: true },
  { value: 'active', label: 'Karyawan aktif', unit: '', hint: 'Karyawan yang absen masuk minimal sekali dalam rentang ini.', percent: true },
  { value: 'staff', label: 'Jumlah karyawan', unit: 'karyawan', hint: 'Karyawan yang terdaftar sekarang.' },
  { value: 'hadir', label: 'Hadir', unit: 'kali hadir', hint: 'Jumlah absen masuk, tepat waktu maupun telat.' },
  { value: 'telat', label: 'Telat', unit: 'kali telat', hint: 'Jumlah absen masuk yang lewat batas telat.' },
  { value: 'izin', label: 'Izin atau sakit', unit: 'hari izin', hint: 'Hari kerja dengan izin atau sakit yang disetujui.' },
  { value: 'alpha', label: 'Alpa', unit: 'hari alpa', hint: 'Hari kerja tanpa absen dan tanpa izin. Hari ini belum dihitung.' },
];

const statusParts = (c: Counts): Part[] => [
  { key: 'tepat', label: 'Tepat waktu', value: c.tepat, color: DAY_PALETTE.lengkap.bg },
  { key: 'telat', label: 'Telat', value: c.telat, color: DAY_PALETTE.telat.bg },
  { key: 'izin', label: 'Izin atau sakit', value: c.izin, color: DAY_PALETTE.izin.bg },
  { key: 'alpha', label: 'Alpa', value: c.alpha, color: DAY_PALETTE.absen.bg },
];
const monthName = (m: string, long?: boolean) =>
  new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1).toLocaleDateString('id-ID', long ? { month: 'long', year: 'numeric' } : { month: 'short' });
const deptOf = (u: UserProfile) => deptName(u.department);

export const AdminInsights: React.FC<Props> = ({ currentAdmin, users, offices, companies }) => {
  const isSuper = !!companies;
  const companyId = currentAdmin.companyId || undefined;
  const [group, setGroup] = useState<Group>(isSuper ? 'company' : 'day');
  const [shape, setShape] = useState<'bar' | 'pie'>('bar');
  const [range, setRange] = useState(30);
  const [measure, setMeasure] = useState<Measure>('rate');
  const [pt, setPt] = useState('');
  const [month, setMonth] = useState('');
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [swaps, setSwaps] = useState<ShiftSwap[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const today = todayWIB();
  const firstMonth = monthStart(today, MONTHS - 1);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      // Mundur sebulan lagi: izin panjang bisa dimulai sebelum rentang grafik
      AttendanceService.getAllAttendances({ startDate: monthStart(today, MONTHS), companyId, strict: true }),
      AttendanceService.getShifts(companyId).catch(() => [] as WorkShift[]),
      AttendanceService.getShiftSwaps({ companyId, status: ['approved'], fromDate: firstMonth }).catch(() => [] as ShiftSwap[]),
    ])
      .then(([recs, sh, sw]) => {
        setRecords(recs);
        setShifts(sh);
        setSwaps(sw);
        setError(null);
      })
      .catch((e) => setError('Data grafik gagal dimuat. Periksa koneksi internet lalu buka lagi halaman ini. (' + (e?.message || e) + ')'))
      .finally(() => setLoading(false));
  }, [companyId]);

  const people = useMemo(() => {
    const scope = users.filter((u) => u.role === 'employee' && (!pt || u.companyId === pt || group === 'company'));
    return swaps.length ? scope.map((u) => ({ ...u, shiftOverrides: swapOverrides(swaps, u.id) })) : scope;
  }, [users, swaps, pt, group]);

  const from = todayWIB(new Date(Date.now() - (range - 1) * 86400e3));
  const build = (list: UserProfile[], start: string) => buildInsights(list, records, shifts, offices, start, today);

  const data = useMemo(() => build(people, from), [people, records, shifts, offices, from, today]);
  const best = useMemo(() => build(people, today.slice(0, 8) + '01').leaderboard.slice(0, 10), [people, records, shifts, offices, today]);
  const months = useMemo(
    () => (group === 'month' ? sumByMonth(build(people, firstMonth).days) : []),
    [group, people, records, shifts, offices, firstMonth, today]
  );

  // Urutan tetap (terbanyak karyawannya dulu), supaya warna satu kelompok tidak berubah saat ukurannya diganti
  const groups = useMemo(() => {
    if (group !== 'company' && group !== 'dept') return [];
    const list =
      group === 'company'
        ? (companies || []).map((c) => ({ key: c.id, label: c.name, staff: people.filter((u) => u.companyId === c.id) }))
        : [...new Set(people.map(deptOf))].map((d) => ({ key: d, label: d, staff: people.filter((u) => deptOf(u) === d) }));
    return list
      .sort((a, b) => b.staff.length - a.staff.length || a.label.localeCompare(b.label))
      .map((g) => ({ ...g, data: build(g.staff, from) }));
  }, [group, companies, people, records, shifts, offices, from, today]);

  const grouped = group === 'company' || group === 'dept';
  // Persentase tidak bisa dijumlah menjadi satu lingkaran
  const measures = shape === 'pie' ? MEASURES.filter((m) => !m.percent) : MEASURES;
  const m = measures.find((x) => x.value === measure) || measures[0];
  const valueOf = (g: GroupData): number => {
    const t = g.data.totals;
    if (m.value === 'rate') return g.data.attendanceRate;
    if (m.value === 'active') return g.staff.length ? (g.data.leaderboard.length / g.staff.length) * 100 : 0;
    if (m.value === 'staff') return g.staff.length;
    return m.value === 'hadir' ? t.tepat + t.telat : t[m.value];
  };
  const textOf = (g: GroupData) =>
    g.staff.length === 0
      ? 'Belum ada karyawan'
      : m.value === 'rate'
      ? `${g.data.attendanceRate}%`
      : m.value === 'active'
      ? `${g.data.leaderboard.length} dari ${g.staff.length} orang`
      : valueOf(g).toLocaleString('id-ID');

  const shownMonth = months.find((x) => x.month === month) || months[months.length - 1];
  const groupOptions: Array<{ value: Group; label: string }> = [
    ...(isSuper ? [{ value: 'company' as const, label: 'Per PT' }] : []),
    { value: 'day', label: 'Per hari' },
    { value: 'month', label: 'Per bulan' },
    { value: 'dept', label: 'Per departemen' },
  ];

  return (
    <>
      <Card>
        <View style={styles.filters}>
          <Choices label="Kelompokkan" options={groupOptions} value={group} onChange={setGroup} />
          <Choices label="Bentuk grafik" options={SHAPES} value={shape} onChange={setShape} />
          {group !== 'month' && <Choices label="Rentang waktu" options={RANGES} value={range} onChange={setRange} />}
        </View>
        {(grouped || isSuper) && (
          <View style={styles.pickers}>
            {grouped && (
              <View style={styles.picker}>
                <Text style={styles.label}>Yang dibandingkan</Text>
                <SelectDropdown
                  options={measures.map(({ value, label }) => ({ value, label }))}
                  value={m.value}
                  onChange={(v) => setMeasure(v as Measure)}
                  accessibilityLabel={`Yang dibandingkan: ${m.label}`}
                />
              </View>
            )}
            {companies && group !== 'company' && (
              <View style={styles.picker}>
                <Text style={styles.label}>PT</Text>
                <SelectDropdown
                  options={[{ value: '', label: 'Semua PT' }, ...companies.map((c) => ({ value: c.id, label: c.name }))]}
                  value={pt}
                  onChange={setPt}
                  accessibilityLabel="Pilih PT"
                />
              </View>
            )}
          </View>
        )}

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 80 }} />
        ) : error ? (
          <Text style={styles.error} accessibilityRole="alert">{error}</Text>
        ) : people.length === 0 ? (
          <Text style={[styles.hint, { marginTop: spacing.lg }]}>Belum ada karyawan untuk ditampilkan.</Text>
        ) : grouped ? (
          <>
            <Text style={styles.section}>{m.label} per {group === 'company' ? 'PT' : 'departemen'}</Text>
            <Text style={styles.hint}>{m.hint}</Text>
            {shape === 'pie' ? (
              <Donut unit={m.unit} parts={foldParts(groups.map((g) => ({ key: g.key, label: g.label, value: valueOf(g) })), chartColors, colors.muted)} />
            ) : (
              <RankBars
                max={m.percent ? 100 : undefined}
                rows={[...groups].sort((a, b) => valueOf(b) - valueOf(a)).map((g) => ({ key: g.key, label: g.label, value: valueOf(g), text: textOf(g) }))}
              />
            )}
          </>
        ) : group === 'month' ? (
          <>
            <Text style={styles.section}>Kehadiran {shape === 'pie' && shownMonth ? monthName(shownMonth.month, true) : 'per bulan'}</Text>
            {shape === 'pie' ? (
              <>
                <Choices
                  label="Bulan"
                  options={months.map((x) => ({ value: x.month, label: monthName(x.month) }))}
                  value={shownMonth?.month || ''}
                  onChange={setMonth}
                />
                {shownMonth && <Donut unit="hari kerja" parts={statusParts(shownMonth)} />}
              </>
            ) : (
              <StackedColumns
                columns={months.map((x) => ({ key: x.month, tick: monthName(x.month), name: monthName(x.month, true), parts: statusParts(x) }))}
                hint="Ketuk batang untuk melihat angka per bulan."
              />
            )}
          </>
        ) : (
          <>
            <Text style={styles.section}>Kehadiran {range} hari terakhir</Text>
            <View style={styles.figures}>
              <Stats
                items={[
                  { label: 'Tingkat kehadiran', value: data.attendanceRate + '%' },
                  { label: 'Telat', value: data.totals.telat, color: DAY_PALETTE.telat.bg },
                  { label: 'Izin atau sakit', value: data.totals.izin, color: DAY_PALETTE.izin.bg },
                  { label: 'Alpa', value: data.totals.alpha, color: DAY_PALETTE.absen.bg },
                ]}
              />
            </View>
            {shape === 'pie' ? (
              <Donut unit="hari kerja" parts={statusParts(data.totals)} />
            ) : (
              <StackedColumns
                columns={data.days.map((d, i) => ({
                  key: d.date,
                  tick: range <= 14 || i % 5 === 0 ? String(Number(d.date.slice(8))) : '',
                  name: readableDates(d.date),
                  parts: statusParts(d),
                }))}
                hint="Ketuk batang untuk melihat angka per hari."
              />
            )}
          </>
        )}
      </Card>

      {!loading && !error && people.length > 0 && (
        <View style={styles.columns}>
          <Card
            style={styles.column}
            title="Karyawan terbaik bulan ini"
            subtitle="Tepat waktu menambah 3 poin, telat menambah 1 poin, alpa mengurangi 5 poin. Izin dan sakit tidak mengurangi."
          >
            {best.length === 0 ? (
              <Text style={styles.hint}>Belum ada kehadiran bulan ini.</Text>
            ) : (
              best.map((x) => (
                <PersonRow
                  key={x.user.id}
                  rank={x.rank}
                  user={x.user}
                  value={x.score + ' poin'}
                  detail={`${x.tepat} tepat waktu, ${x.telat} telat, ${x.alpha} alpa`}
                  withCompany={isSuper}
                />
              ))
            )}
          </Card>
          <Card style={styles.column} title="Perlu perhatian" subtitle={`Dalam ${range} hari terakhir.`}>
            <TopList title="Paling sering telat" items={data.topTelat} unit="kali" withCompany={isSuper} />
            <TopList title="Paling sering alpa" items={data.topAlpha} unit="hari" withCompany={isSuper} />
          </Card>
        </View>
      )}
    </>
  );
};

const PersonRow: React.FC<{ rank: number; user: UserProfile; value: string; detail?: string; withCompany: boolean }> = ({ rank, user, value, detail, withCompany }) => (
  <View style={styles.person}>
    <Text style={styles.rank}>{rank}</Text>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={styles.name} numberOfLines={1}>{user.fullName}</Text>
      <Text style={styles.detail}>{[withCompany ? user.companyName : null, deptOf(user), detail].filter(Boolean).join(', ')}</Text>
    </View>
    <Text style={styles.value}>{value}</Text>
  </View>
);

const TopList: React.FC<{ title: string; items: Array<{ user: UserProfile; count: number }>; unit: string; withCompany: boolean }> = ({ title, items, unit, withCompany }) => (
  <View style={{ marginBottom: spacing.lg }}>
    <Text style={[styles.section, { marginTop: 0 }]}>{title}</Text>
    {items.length === 0 ? (
      <Text style={styles.hint}>Tidak ada di rentang ini.</Text>
    ) : (
      items.map((x, i) => <PersonRow key={x.user.id} rank={i + 1} user={x.user} value={x.count + ' ' + unit} withCompany={withCompany} />)
    )}
  </View>
);

const styles = StyleSheet.create({
  error: { color: colors.dangerInk, fontSize: fontSize.sm, lineHeight: 22, marginTop: spacing.lg },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pickers: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: spacing.md, marginTop: spacing.md, zIndex: 10 },
  picker: { flexGrow: 1, flexBasis: 240, maxWidth: 360 },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: spacing.xs },
  section: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink, marginTop: spacing.xl, marginBottom: spacing.xs },
  hint: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22, marginBottom: spacing.sm },
  figures: { marginTop: spacing.xs, marginBottom: spacing.xl },
  columns: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: spacing.lg },
  column: { flexGrow: 1, flexShrink: 1, flexBasis: 320, minWidth: 0 },
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  rank: { width: 22, fontSize: fontSize.sm, color: colors.muted, fontVariant: ['tabular-nums'] },
  name: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  detail: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 21 },
  value: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
});
