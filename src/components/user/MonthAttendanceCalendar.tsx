// Kalender kehadiran sebulan, dipakai karyawan dan rekap admin.
import React, { useMemo, useState } from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Stats } from '../ui/Stats';
import { Text } from '../ui/Text';
import { Feather } from '@expo/vector-icons';
import { AttendanceRecord } from '../../types/attendance';
import { colors, fontSize, radius, spacing } from '../../theme';
import { select } from '../../services/feedbackService';
import { DaySchedule, isRegularOff } from '../../utils/payroll';
import { DayStatus, buildAttendanceMap, getDayStatus } from '../../utils/monthDays';
import { isNationalHoliday, getHolidayName } from '../../utils/holidays';
import { t } from '../../i18n';

/** Palet status kalender (dipakai tile, legenda, dan ringkasan). */
export const DAY_PALETTE = {
  lengkap: { bg: colors.primary, text: '#FFFFFF' },
  telat: { bg: '#EA580C', text: colors.ink },
  satu_sesi: { bg: '#FACC15', text: '#713F12' },
  izin: { bg: '#7C3AED', text: '#FFFFFF' },
  sakit: { bg: '#DB2777', text: '#FFFFFF' },
  lembur: { bg: '#0D9488', text: colors.ink },
  libur: { bg: '#FEE2E2', text: '#B91C1C' },
  absen: { bg: '#64748B', text: '#FFFFFF' },
  menunggu: { bg: '#FFFFFF', text: '#6D28D9', border: '#8B5CF6' },
};

interface MonthAttendanceCalendarProps {
  attendances: AttendanceRecord[];
  year?: number;
  month?: number;
  onMonthChange?: (year: number, month: number) => void;
  selectedDay?: number | null;
  onSelectDay?: (day: number) => void;
  showNav?: boolean;
  userCreatedAt?: string;
  /** Libur menurut jadwal karyawan. Default: akhir pekan & libur nasional. */
  isOff?: (date: string) => boolean;
  /** Jadwal karyawan, untuk menghitung telat sama seperti di laporan dan gaji. */
  schedule?: (date: string) => DaySchedule;
}

const STATUS_LABEL: Record<DayStatus, string> = {
  lengkap: 'hadir tepat waktu', telat: 'terlambat', lengkap_izin: 'hadir dan izin setengah hari',
  satu_sesi: 'baru satu sesi', izin: 'izin', sakit: 'sakit', lembur: 'lembur', menunggu: 'izin menunggu persetujuan',
  libur: 'libur', absen: 'alpa', akan_datang: '', hari_ini_kosong: 'hari ini, belum absen', belum_bergabung: 'belum bergabung',
};

/** Kata di dalam kotak tanggal, supaya status tidak hanya dibedakan lewat warna. */
const TILE_WORD: Partial<Record<DayStatus, string>> = {
  telat: 'Telat', satu_sesi: '1 sesi', izin: 'Izin', sakit: 'Sakit', absen: 'Alpa', lengkap_izin: 'Izin',
};

// Warna lain sudah dijelaskan oleh angka ringkasan. Sisanya tampil hanya bila ada di bulan itu.
const LEGEND: Array<{ status?: DayStatus; label: string; bg?: string; border?: string; split?: boolean; clock?: boolean }> = [
  { status: 'satu_sesi', label: '1 sesi, hanya absen masuk atau pulang', bg: DAY_PALETTE.satu_sesi.bg },
  { status: 'lengkap_izin', label: 'Hadir dan izin setengah hari', bg: DAY_PALETTE.lengkap.bg, split: true },
  { status: 'menunggu', label: 'Izin menunggu persetujuan', bg: DAY_PALETTE.menunggu.bg, border: DAY_PALETTE.menunggu.border },
  { status: 'lembur', label: 'Lembur', bg: DAY_PALETTE.lembur.bg },
  { status: 'libur', label: 'Libur', bg: DAY_PALETTE.libur.bg },
  { clock: true, label: 'Datang telat' },
];

const monthNames = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export const MonthAttendanceCalendar: React.FC<MonthAttendanceCalendarProps> = ({
  attendances,
  year: yearProp,
  month: monthProp,
  onMonthChange,
  selectedDay,
  onSelectDay,
  showNav = true,
  userCreatedAt,
  isOff = isRegularOff,
  schedule,
}) => {
  const now = new Date();
  const [innerYear, setInnerYear] = useState(now.getFullYear());
  const [innerMonth, setInnerMonth] = useState(now.getMonth());

  const year = yearProp ?? innerYear;
  const month = monthProp ?? innerMonth;

  const userJoinDateKey = userCreatedAt ? userCreatedAt.slice(0, 10) : null;

  const setMonth = (y: number, m: number) => {
    if (yearProp === undefined || monthProp === undefined) {
      setInnerYear(y);
      setInnerMonth(m);
    }
    onMonthChange?.(y, m);
  };

  const goPrev = () => {
    const d = new Date(year, month - 1, 1);
    setMonth(d.getFullYear(), d.getMonth());
  };
  const goNext = () => {
    const d = new Date(year, month + 1, 1);
    setMonth(d.getFullYear(), d.getMonth());
  };

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayIndex = new Date(year, month, 1).getDay();

  const attendanceMap = useMemo(
    () => buildAttendanceMap(attendances, year, month, schedule),
    [attendances, year, month]
  );

  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth();
  const isPastMonth =
    year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth());
  const todayDate = now.getDate();

  const dayLabels = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

  const calendarCells: Array<{ day: number | null }> = [];
  for (let i = 0; i < firstDayIndex; i++) {
    calendarCells.push({ day: null });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    calendarCells.push({ day });
  }

  // Ringkasan bulanan
  // Menghilangkan kepanikan alpa: Hari sebelum karyawan bergabung (userJoinDateKey)
  // TIDAK dihitung sebagai alpa/absen.
  const monthStats = useMemo(() => {
    let hadir = 0;
    let telat = 0;
    let satuSesi = 0;
    let izin = 0;
    let sakit = 0;
    let alpa = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const info = attendanceMap[d];
      const isPast = isPastMonth || (isCurrentMonth && d < todayDate);
      const isToday = isCurrentMonth && d === todayDate;
      const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isBeforeJoin = Boolean(userJoinDateKey && dateKey < userJoinDateKey);
      const st = getDayStatus(info, isPast, isToday, isOff(dateKey), isBeforeJoin);
      if (st === 'lengkap' || st === 'lengkap_izin') hadir++;
      else if (st === 'telat') telat++;
      else if (st === 'satu_sesi') satuSesi++;
      else if (st === 'izin') izin++;
      else if (st === 'sakit') sakit++;
      else if (st === 'absen') alpa++;
    }
    return { hadir, telat, satuSesi, izin, sakit, alpa };
  }, [attendanceMap, daysInMonth, isPastMonth, isCurrentMonth, todayDate, year, month, userJoinDateKey, isOff]);

  const getDayColors = (day: number) => {
    const info = attendanceMap[day];
    const isPast = isPastMonth || (isCurrentMonth && day < todayDate);
    const isToday = isCurrentMonth && day === todayDate;
    const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isHoliday = isNationalHoliday(dateKey);
    const isBeforeJoin = Boolean(userJoinDateKey && dateKey < userJoinDateKey);
    const status = getDayStatus(info, isPast, isToday, isOff(dateKey), isBeforeJoin);

    const late = !!info?.isLate;
    const base: { isToday: boolean; isHoliday: boolean; late: boolean; split: boolean; dashed: boolean; status: DayStatus; border?: string; borderWidth?: number } =
      { isToday, isHoliday, late, split: false, dashed: false, status };
    switch (status) {
      case 'belum_bergabung':
        return { ...base, bg: colors.surfaceSoft, text: colors.muted, isToday: false, isHoliday: false };
      case 'lengkap_izin':
        // atas = hadir (oranye bila telat), bawah = izin
        return { ...base, bg: late ? DAY_PALETTE.telat.bg : DAY_PALETTE.lengkap.bg, text: late ? DAY_PALETTE.telat.text : DAY_PALETTE.lengkap.text, split: true };
      case 'menunggu':
        return { ...base, bg: DAY_PALETTE.menunggu.bg, text: DAY_PALETTE.menunggu.text, border: DAY_PALETTE.menunggu.border, borderWidth: 2, dashed: true };
      case 'hari_ini_kosong':
        return { ...base, bg: colors.surface, text: colors.primaryDark, border: colors.primary, borderWidth: 2 };
      case 'akan_datang':
        return { ...base, bg: 'transparent', text: colors.muted, border: colors.border, borderWidth: 1, isToday: false };
      default:
        return { ...base, ...DAY_PALETTE[status] };
    }
  };

  const dayColors = Array.from({ length: daysInMonth }, (_, i) => getDayColors(i + 1));
  const legend = LEGEND.filter((l) =>
    l.status ? dayColors.some((c) => c.status === l.status) : dayColors.some((c) => c.late && c.status !== 'telat')
  );

  const jumpToToday = () => {
    select();
    const t = new Date();
    setMonth(t.getFullYear(), t.getMonth());
    onSelectDay?.(t.getDate());
  };

  return (
    <View style={styles.container}>
      <View style={styles.monthHeader}>
        <Text style={styles.monthTitle} accessibilityRole="header">{monthNames[month]} {year}</Text>

        {showNav && (
          <View style={styles.navControls}>
            {!isCurrentMonth && (
              <TouchableOpacity onPress={jumpToToday} style={styles.todayBtn} activeOpacity={0.7} accessibilityRole="button">
                <Text style={styles.todayBtnText}>Hari ini</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => { select(); goPrev(); }}
              style={styles.chevronBtn}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t('Bulan sebelumnya')}
            >
              <Feather name="chevron-left" size={22} color={colors.ink} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { select(); goNext(); }}
              style={styles.chevronBtn}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t('Bulan berikutnya')}
            >
              <Feather name="chevron-right" size={22} color={colors.ink} />
            </TouchableOpacity>
          </View>
        )}
      </View>

      <View style={styles.summary}>
        <Stats
          items={[
            { label: 'Tepat waktu', value: monthStats.hadir, color: DAY_PALETTE.lengkap.bg },
            { label: 'Telat', value: monthStats.telat, color: DAY_PALETTE.telat.bg },
            { label: 'Satu sesi', value: monthStats.satuSesi, color: DAY_PALETTE.satu_sesi.bg },
            { label: 'Izin', value: monthStats.izin, color: DAY_PALETTE.izin.bg },
            { label: 'Sakit', value: monthStats.sakit, color: DAY_PALETTE.sakit.bg },
            { label: 'Alpa', value: monthStats.alpa, color: DAY_PALETTE.absen.bg },
          ]}
        />
      </View>

      <View style={styles.weekHeaderRow}>
        {dayLabels.map((lbl, idx) => (
          <Text key={lbl} style={[styles.weekHeaderText, (idx === 0 || idx === 6) && { color: colors.dangerInk }]}>
            {lbl}
          </Text>
        ))}
      </View>

      <View style={styles.daysGrid}>
        {calendarCells.map((cell, index) => {
          if (cell.day === null) {
            return <View key={`e-${index}`} style={styles.dayCellWrapper} />;
          }

          const c = dayColors[cell.day - 1];
          const isSelected = selectedDay === cell.day;
          const word = TILE_WORD[c.status];

          return (
            <View key={`d-${cell.day}`} style={styles.dayCellWrapper}>
              <TouchableOpacity
                activeOpacity={0.75}
                disabled={!onSelectDay}
                onPress={() => {
                  select();
                  onSelectDay?.(cell.day!);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={t(cell.day + ' ' + STATUS_LABEL[c.status] + (c.late && c.status !== 'telat' ? ', terlambat' : ''))}
                style={[
                  styles.dayTile,
                  {
                    backgroundColor: c.bg,
                    borderColor: isSelected ? colors.ink : c.border || 'transparent',
                    borderWidth: isSelected ? 3 : (c.borderWidth ?? 0),
                    borderStyle: c.dashed && !isSelected ? 'dashed' : 'solid',
                  },
                ]}
              >
                {c.split && <View style={[styles.splitBottom, { backgroundColor: DAY_PALETTE.izin.bg }]} />}
                <Text style={[styles.dayTileText, { color: c.text }, c.isToday && styles.dayTileToday]}>
                  {cell.day}
                </Text>
                {word && (
                  <Text style={[styles.dayTileWord, { color: c.split ? DAY_PALETTE.izin.text : c.text }]} numberOfLines={1}>
                    {word}
                  </Text>
                )}
                {c.late && c.status !== 'telat' && (
                  <View style={styles.lateMark}>
                    <Feather name="clock" size={11} color={colors.ink} />
                  </View>
                )}
              </TouchableOpacity>
            </View>
          );
        })}
      </View>

      {legend.length > 0 && (
        <View style={styles.legend}>
          {legend.map((l) => (
            <View key={l.label} style={styles.legendItem}>
              {l.clock ? (
                <Feather name="clock" size={14} color={colors.ink} />
              ) : (
                <View style={[styles.swatch, { backgroundColor: l.bg }, l.border ? { borderWidth: 1.5, borderColor: l.border, borderStyle: 'dashed' } : null]}>
                  {l.split && <View style={[styles.splitBottom, { backgroundColor: DAY_PALETTE.izin.bg }]} />}
                </View>
              )}
              <Text style={styles.legendLabel}>{l.label}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  monthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  monthTitle: { flexShrink: 1, fontSize: fontSize.lg, fontWeight: '600', color: colors.ink },
  navControls: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  todayBtn: { minHeight: 44, paddingHorizontal: spacing.sm, justifyContent: 'center' },
  todayBtnText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  chevronBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md },
  summary: { marginTop: spacing.sm, marginBottom: spacing.lg },
  weekHeaderRow: { flexDirection: 'row', marginBottom: spacing.xs },
  weekHeaderText: { width: '14.2857%', textAlign: 'center', fontSize: fontSize.xs, fontWeight: '500', color: colors.muted },
  daysGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCellWrapper: { width: '14.2857%', height: 56, padding: 2 },
  dayTile: { flex: 1, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  splitBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '50%' },
  lateMark: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayTileText: { fontSize: fontSize.md, lineHeight: 22, fontWeight: '600', fontVariant: ['tabular-nums'] },
  dayTileToday: { textDecorationLine: 'underline', fontWeight: '700' },
  dayTileWord: { fontSize: fontSize.xs, lineHeight: 17, fontWeight: '500' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs, marginTop: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  swatch: { width: 14, height: 14, borderRadius: 3, overflow: 'hidden' },
  legendLabel: { fontSize: fontSize.xs, color: colors.muted },
});
