// Leaderboard karyawan: podium bulan berjalan + juara tiap bulan 12 bulan terakhir. Skor sama dengan Employee of the Month admin (utils/insights).
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from '../ui/Text';
import { Feather } from '@expo/vector-icons';
import { Insights, buildInsights, monthStart } from '../../utils/insights';
import { OfficeSettings, ShiftSwap, UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { swapOverrides } from '../../utils/shifts';
import { todayWIB } from '../../utils/dates';
import { colors, fontSize, spacing } from '../../theme';
import { Modal } from '../ui/Modal';
import { Avatar } from '../ui/Avatar';
import { SelectDropdown } from '../ui/SelectDropdown';
import { t } from '../../i18n';

export type LeaderRow = Insights['leaderboard'][number];
export type BestMonth = { month: string; row: LeaderRow };
/** Peringkat per bulan: indeks 0 = bulan ini, 1 = bulan lalu, dst. */
export type MonthBoard = { month: string; rows: LeaderRow[] };

const HISTORY = 12;
const monthLabel = (m: string) =>
  new Date(m + 'T00:00:00Z').toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayBefore = (d: string) => new Date(Date.parse(d + 'T00:00:00Z') - 86400e3).toISOString().slice(0, 10);

/** Peringkat bulan ini + juara tiap bulan 12 bulan terakhir, untuk satu perusahaan. rows null = masih memuat. */
export function useLeaderboard(user: UserProfile, offices: OfficeSettings[]): { rows: LeaderRow[] | null; history: BestMonth[]; boards: MonthBoard[] } {
  const [state, setState] = useState<{ rows: LeaderRow[] | null; history: BestMonth[]; boards: MonthBoard[] }>({ rows: null, history: [], boards: [] });
  useEffect(() => {
    const companyId = user.companyId || undefined;
    const today = todayWIB();
    const from = monthStart(today, HISTORY);
    let alive = true;
    Promise.all([
      AttendanceService.getColleagues(),
      AttendanceService.getAttendanceBrief(from),
      AttendanceService.getShifts(companyId).catch(() => [] as WorkShift[]),
      AttendanceService.getShiftSwaps({ companyId, status: ['approved'], fromDate: from }).catch(() => [] as ShiftSwap[]),
    ])
      .then(([users, recs, shifts, swaps]) => {
        const withSwaps = users.map((u) => ({ ...u, shiftOverrides: swapOverrides(swaps, u.id) }));
        const rows = buildInsights(withSwaps, recs, shifts, offices, monthStart(today, 0), today).leaderboard;
        const boards: MonthBoard[] = [{ month: monthStart(today, 0), rows }];
        for (let k = 1; k <= HISTORY; k++) {
          const start = monthStart(today, k);
          boards.push({ month: start, rows: buildInsights(withSwaps, recs, shifts, offices, start, dayBefore(monthStart(today, k - 1))).leaderboard });
        }
        const history = boards.slice(1).filter((b) => b.rows[0]).map((b) => ({ month: b.month, row: b.rows[0] }));
        if (alive) setState({ rows, history, boards });
      })
      .catch(() => alive && setState({ rows: [], history: [], boards: [] }));
    return () => {
      alive = false;
    };
  }, [user.id, user.companyId, offices]);
  return state;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  user: UserProfile;
  rows: LeaderRow[] | null;
  history: BestMonth[];
  boards: MonthBoard[];
}

// Urutan tampil podium: juara 2 kiri, juara 1 tengah, juara 3 kanan
const PODIUM = [
  { place: 1, height: 70, color: '#C9CED6' }, // perak
  { place: 0, height: 100, color: '#F2C94C' }, // emas
  { place: 2, height: 50, color: '#D4935E' }, // perunggu
];

export const Podium: React.FC<{ top: LeaderRow[]; meId: string; visible: boolean }> = ({ top, meId, visible }) => {
  const rise = useRef(PODIUM.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (!visible) return;
    rise.forEach((v) => v.setValue(0));
    // juara 3 naik duluan, juara 1 terakhir
    Animated.stagger(180, [2, 0, 1].map((i) => Animated.spring(rise[i], { toValue: 1, friction: 6, useNativeDriver: false }))).start();
  }, [visible, top.length]);
  return (
    <View style={styles.podium}>
      {PODIUM.map((p, i) => {
        const x = top[p.place];
        if (!x) return <View key={i} style={styles.slot} />;
        const first = p.place === 0;
        return (
          <View key={x.user.id} style={styles.slot}>
            <Animated.View style={{ alignItems: 'center', opacity: rise[i] }}>
              {first && <Feather name="award" size={22} color={p.color} style={{ marginBottom: 4 }} />}
              <View style={[styles.ring, { borderColor: p.color }, first && styles.ringFirst]}>
                <Avatar name={x.user.fullName} url={x.user.avatarUrl} size={first ? 64 : 52} />
              </View>
              <Text style={styles.podName} numberOfLines={2}>
                {x.user.fullName}
                {x.user.id === meId ? ' (Anda)' : ''}
              </Text>
              <View style={[styles.pill, { backgroundColor: p.color }]}>
                <Text style={styles.pillText}>{x.score} poin</Text>
              </View>
            </Animated.View>
            <Animated.View
              style={[
                styles.block,
                { backgroundColor: p.color, height: rise[i].interpolate({ inputRange: [0, 1], outputRange: [0, p.height] }) },
              ]}
            >
              <Text style={styles.blockNum}>{x.rank}</Text>
            </Animated.View>
          </View>
        );
      })}
    </View>
  );
};

export const LeaderboardModal: React.FC<Props> = ({ visible, onClose, user, rows: current, history, boards }) => {
  const [pick, setPick] = useState(0);
  const [howOpen, setHowOpen] = useState(false);
  const rows = current === null ? null : boards[pick]?.rows || current;
  const me = rows?.find((r) => r.user.id === user.id);
  return (
    <Modal visible={visible} onClose={onClose} title="Peringkat">
      {boards.length > 1 && (
        <View style={styles.monthPick}>
          <SelectDropdown
            options={boards.map((b, k) => ({ value: String(k), label: k === 0 ? 'Bulan ini' : monthLabel(b.month) }))}
            value={String(pick)}
            onChange={(v) => setPick(Number(v))}
            icon="calendar"
            placeholder="Pilih bulan"
            accessibilityLabel="Bulan peringkat"
          />
        </View>
      )}
      {rows === null ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />
      ) : (
        <View>
          {rows.length > 0 ? (
            <Podium key={pick} top={rows.slice(0, 3)} meId={user.id} visible={visible} />
          ) : (
            <Text style={styles.hint}>Belum ada kehadiran di bulan ini.</Text>
          )}
          <Text style={styles.me}>
            {me
              ? `Anda peringkat ${me.rank} dari ${rows.length} karyawan, dengan ${me.score} poin.`
              : pick === 0
                ? 'Anda belum punya kehadiran bulan ini. Absen masuk untuk ikut peringkat.'
                : 'Anda tidak masuk peringkat bulan ini.'}
          </Text>
          <TouchableOpacity
            onPress={() => setHowOpen(!howOpen)}
            style={styles.how}
            accessibilityRole="button"
            accessibilityState={{ expanded: howOpen }}
          >
            <Feather name="info" size={16} color={colors.primaryDark} />
            <Text style={styles.howText}>Cara hitung poin</Text>
            <Feather name={howOpen ? 'chevron-up' : 'chevron-down'} size={16} color={colors.primaryDark} />
          </TouchableOpacity>
          {howOpen && (
            <Text style={styles.hint}>
              Tepat waktu tambah 3 poin, telat tambah 1, alpa kurang 5. Izin dan sakit yang disetujui tidak mengurangi poin. Lembur tidak dihitung. Poin
              bulan ini dihitung ulang tiap ada absen.
            </Text>
          )}
          {rows.slice(3).map((x) => {
            const mine = x.user.id === user.id;
            return (
              <View key={x.user.id} style={[styles.card, mine && styles.rowMine]}>
                <Text style={[styles.rank, mine && styles.mine]}>{x.rank}</Text>
                <Avatar name={x.user.fullName} url={x.user.avatarUrl} size={32} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.name, mine && styles.mine]}>
                    {x.user.fullName}
                    {mine ? ' (Anda)' : ''}
                  </Text>
                  <Text style={styles.sub}>
                    {[x.user.department, `${x.tepat} tepat waktu`, `${x.telat} telat`, `${x.alpha} alpa`].filter(Boolean).join(', ')}
                  </Text>
                </View>
                <Text style={[styles.score, mine && styles.mine]}>{x.score} poin</Text>
              </View>
            );
          })}

          <Text style={styles.section}>Karyawan terbaik 12 bulan terakhir</Text>
          {history.length === 0 ? (
            <Text style={styles.hint}>Belum ada data bulan-bulan sebelumnya.</Text>
          ) : (
            history.map(({ month, row }) => (
              <View key={month} style={styles.card}>
                <Avatar name={row.user.fullName} url={row.user.avatarUrl} size={36} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.name, row.user.id === user.id && styles.mine]}>{row.user.fullName}</Text>
                  <Text style={styles.sub}>{monthLabel(month)}</Text>
                </View>
                <Text style={styles.score}>{row.score} poin</Text>
              </View>
            ))
          )}
        </View>
      )}
    </Modal>
  );
};

/** Tombol kecil di header: ikon + peringkat sendiri. */
export const LeaderboardButton: React.FC<{ rank?: number; onPress: () => void; color?: string }> = ({ rank, onPress, color = colors.primaryDark }) => (
  <TouchableOpacity
    onPress={onPress}
    activeOpacity={0.7}
    accessibilityRole="button"
    accessibilityLabel={t(rank ? `Peringkat bulan ini, Anda nomor ${rank}` : 'Peringkat bulan ini')}
    style={styles.btn}
  >
    <Feather name="award" size={20} color={color} />
    {rank ? <Text style={[styles.btnText, { color }]}>{rank}</Text> : null}
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  how: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' },
  howText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.primaryDark },
  monthPick: { marginBottom: spacing.sm, zIndex: 10 },
  podium: {
    flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginBottom: spacing.md,
    paddingTop: spacing.lg, paddingHorizontal: spacing.md, borderRadius: 16, overflow: 'hidden',
    backgroundColor: colors.primaryDark,
  },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2, marginBottom: 8 },
  pillText: { fontSize: fontSize.xs, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 10, paddingHorizontal: spacing.sm,
    marginBottom: 6, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
  },
  slot: { flex: 1, alignItems: 'stretch' },
  ring: { borderWidth: 3, borderRadius: 999, padding: 2 },
  ringFirst: { borderWidth: 4 },
  podName: { fontSize: fontSize.sm, lineHeight: 19, fontWeight: '700', color: colors.surface, textAlign: 'center', marginTop: 6, marginBottom: 4 },
  block: {
    borderTopLeftRadius: 10, borderTopRightRadius: 10, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    borderTopWidth: 5, borderTopColor: 'rgba(255,255,255,0.45)',
  },
  blockNum: { fontSize: 26, fontWeight: '800', color: colors.ink },
  section: { fontSize: fontSize.md, fontWeight: '700', color: colors.ink, marginTop: spacing.lg, marginBottom: spacing.xs },
  me: { fontSize: fontSize.md, lineHeight: 25, fontWeight: '600', color: colors.ink },
  hint: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, marginTop: 4, marginBottom: spacing.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowMine: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
  rank: { width: 28, fontSize: fontSize.md, lineHeight: 24, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  name: { fontSize: fontSize.md, lineHeight: 24, fontWeight: '600', color: colors.ink },
  sub: { fontSize: fontSize.xs, lineHeight: 19, color: colors.muted },
  score: { fontSize: fontSize.sm, lineHeight: 24, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  mine: { color: colors.primaryDark },
  btn: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  btnText: { fontSize: fontSize.sm, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
