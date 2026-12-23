import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from '../ui/Text';
import { Feather } from '@expo/vector-icons';
import { AttendanceRecord, OfficeSettings, UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { MonthAttendanceCalendar } from '../user/MonthAttendanceCalendar';
import { buildAttendanceMap, buildMonthDays, getDayStatus } from '../../utils/monthDays';
import { todayWIB } from '../../utils/dates';
import { DayDetail } from './DayDetail';
import { monthLabel, scheduleFor } from '../../utils/payroll';
import { swapOverrides } from '../../utils/shifts';
import { buildRekap, exportRekapXLSX } from '../../services/exportService';
import { printAttendanceSlip } from '../../services/printService';
import { LeaveDetailModal, readableDates } from './LeaveDetailModal';
import { Button } from '../ui/Button';
import { PeriodPicker } from '../ui/PeriodPicker';
import { Period, inPeriod, monthPeriod, periodSlug } from '../../utils/period';
import { colors, fontSize, neoShadow, radius, spacing } from '../../theme';
import { t } from '../../i18n';

import { LeaveText } from './useLeaveBalance';

interface AdminEmployeeRecapProps {
  visible: boolean;
  leaveText?: LeaveText;
  employee: UserProfile | null;
  onClose: () => void;
}

export const AdminEmployeeRecap: React.FC<AdminEmployeeRecapProps> = ({
  visible,
  leaveText,
  employee,
  onClose,
}) => {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [day, setDay] = useState<number | null>(null);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [period, setPeriod] = useState<Period>(() => monthPeriod(todayWIB().slice(0, 7)));
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [offices, setOffices] = useState<OfficeSettings[]>([]);
  const [overrides, setOverrides] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
  const [reviewing, setReviewing] = useState(false);

  useEffect(() => {
    if (visible && employee) {
      const n = new Date();
      setYear(n.getFullYear());
      setMonth(n.getMonth());
      setDay(null);
      setPeriod(monthPeriod(todayWIB().slice(0, 7)));
      load(employee.id);
    }
  }, [visible, employee?.id]);

  const load = async (userId: string) => {
    setLoading(true);
    const companyId = employee?.companyId || undefined;
    const [rows, sh, off, swaps] = await Promise.all([
      AttendanceService.getUserAttendances(userId),
      AttendanceService.getShifts(companyId).catch(() => []),
      AttendanceService.getOfficeList(companyId),
      AttendanceService.getShiftSwaps({ userId, status: ['approved'] }).catch(() => []),
    ]);
    setRecords(rows);
    setShifts(sh);
    setOffices(off);
    setOverrides(swapOverrides(swaps, userId));
    setLoading(false);
  };

  const handleReview = async (decision: 'approved' | 'rejected', note?: string) => {
    if (!selectedRecord || !employee) return;
    setReviewing(true);
    await AttendanceService.reviewApproval(selectedRecord.id, decision, undefined, note);
    setReviewing(false);
    setSelectedRecord(null);
    await load(employee.id);
  };

  const handleCancelLeave = async (note?: string, full = false) => {
    if (!selectedRecord || !employee) return;
    setReviewing(true);
    await AttendanceService.cancelLeave(selectedRecord.id, todayWIB(), { note, full });
    setReviewing(false);
    setSelectedRecord(null);
    await load(employee.id);
  };

  const schedEmployee = useMemo(() => (employee ? { ...employee, shiftOverrides: overrides } : null), [employee, overrides]);
  const isOff = useCallback(
    (d: string) => !!schedEmployee && !scheduleFor(schedEmployee, d, shifts).workday,
    [schedEmployee, shifts]
  );

  const schedule = useCallback((d: string) => scheduleFor(schedEmployee!, d, shifts, offices[0]), [schedEmployee, shifts, offices]);

  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;

  const summary = useMemo(() => {
    const map = buildAttendanceMap(records, year, month);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const isCurrent = year === now.getFullYear() && month === now.getMonth();
    const isPastMonth =
      year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth());
    let lengkap = 0;
    let satuSesi = 0;
    let izin = 0;
    let libur = 0;
    let tanpaKabar = 0;
    let terhitung = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const isPast = isPastMonth || (isCurrent && d < now.getDate());
      const isToday = isCurrent && d === now.getDate();
      const dk = monthKey + '-' + String(d).padStart(2, '0');
      const st = getDayStatus(map[d], isPast, isToday, isOff(dk), dk < (employee?.createdAt || '').slice(0, 10));
      // Hari yang akan datang & hari ini yang masih kosong tidak dihitung
      if (st === 'akan_datang' || st === 'hari_ini_kosong' || st === 'belum_bergabung') continue;
      // lembur = masuk di hari libur, tidak menambah hari wajib
      if (st !== 'libur' && st !== 'lembur') terhitung++;
      if (st === 'lengkap' || st === 'lengkap_izin' || st === 'telat') lengkap++;
      else if (st === 'satu_sesi') satuSesi++;
      else if (st === 'izin' || st === 'sakit') izin++;
      else if (st === 'libur' || st === 'lembur') libur++;
      else if (st === 'absen') tanpaKabar++;
    }
    return { lengkap, satuSesi, izin, libur, tanpaKabar, persentase: terhitung ? Math.round(((lengkap + satuSesi) / terhitung) * 100) : 0 };
  }, [records, year, month, isOff, employee?.createdAt]);

  const dayKey = day !== null ? `${monthKey}-${String(day).padStart(2, '0')}` : null;
  const dayLogs = dayKey ? records.filter((r) => r.date === dayKey) : [];

  const cleanName = (employee?.fullName || 'karyawan').toLowerCase().replace(/\s+/g, '-');

  const periodRows =
    schedEmployee
      ? buildRekap([schedEmployee], records, undefined, { shifts, offices }).filter((r) => inPeriod(period, r.tanggalISO))
      : [];

  const handleExportDayExcel = () => {
    if (!employee || !dayKey) return;
    const rows = buildRekap([schedEmployee!], dayLogs, undefined, { shifts, offices });
    exportRekapXLSX(rows, `rekap-harian-${cleanName}-${dayKey}.xlsx`);
  };

  if (!visible || !employee) return null;

  const monthDays = day !== null ? buildMonthDays(employee, records, year, month, schedule, todayWIB()) : [];

  return (
    <View style={styles.overlay}>
      <View style={[styles.sheet, neoShadow.lg]}>
        <View style={styles.header}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title} accessibilityRole="header">{employee.fullName}</Text>
            <Text style={styles.sub}>{[employee.department, employee.email].filter(Boolean).join(', ')}</Text>
            {leaveText?.(employee.id) ? <Text style={styles.sub}>Sisa cuti {leaveText(employee.id)}</Text> : null}
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('Tutup')}>
            <Feather name="x" size={22} color={colors.ink} />
          </TouchableOpacity>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={styles.muted}>Memuat rekap...</Text>
            </View>
          ) : (
            <>
              <View style={styles.rate}>
                <Text style={styles.rateLabel}>Kehadiran {monthLabel(monthKey)}</Text>
                <Text style={styles.rateValue}>{summary.persentase}%</Text>
              </View>
              <View style={styles.bar}>
                <View style={[styles.barFill, { width: `${summary.persentase}%` }]} />
              </View>
              <Text style={styles.rateNote}>{summary.libur} hari libur tidak dihitung.</Text>

              <MonthAttendanceCalendar
                attendances={records}
                userCreatedAt={employee.createdAt}
                isOff={isOff}
                schedule={schedule}
                year={year}
                month={month}
                onMonthChange={(y, m) => {
                  setYear(y);
                  setMonth(m);
                  setDay(null);
                  setPeriod(monthPeriod(`${y}-${String(m + 1).padStart(2, '0')}`));
                }}
                selectedDay={day}
                onSelectDay={(d) => setDay((prev) => (prev === d ? null : d))}
              />

              {dayKey && (
                <View style={styles.block}>
                  <Text style={styles.section}>{readableDates(dayKey)}</Text>
                  <DayDetail day={monthDays[day! - 1]} records={records} offices={offices} onOpen={setSelectedRecord} />
                  {dayLogs.length > 0 && (
                    <Button title="Unduh Excel tanggal ini" variant="outline" fullWidth={false} style={styles.dayExport} onPress={handleExportDayExcel} />
                  )}
                </View>
              )}

              <View style={styles.block}>
                <Text style={styles.section}>Unduh laporan</Text>
                <View style={styles.exports}>
                  <PeriodPicker value={period} onChange={setPeriod} />
                  <Button
                    title={periodRows.length ? 'Unduh Excel, ' + periodRows.length + ' hari' : 'Tidak ada data di periode ini'}
                    disabled={!periodRows.length}
                    onPress={() => exportRekapXLSX(periodRows, `rekap-presensi-${cleanName}-${periodSlug(period)}.xlsx`)}
                  />
                  <Button
                    title={'Cetak atau PDF, ' + monthLabel(monthKey)}
                    icon="printer"
                    variant="outline"
                    onPress={() => printAttendanceSlip({ user: employee, year, month, records, schedule })}
                  />
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </View>

      {/* Modal Detail / Cabut Izin Karyawan */}
      <LeaveDetailModal
        visible={!!selectedRecord}
        onClose={() => setSelectedRecord(null)}
        record={selectedRecord}
        onApprove={(note) => handleReview('approved', note)}
        onReject={(note) => handleReview('rejected', note)}
        onCancelLeave={(note, full) => handleCancelLeave(note, full)}
        processing={reviewing}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.45)', // sama dengan ui/Modal
    justifyContent: 'flex-end',
    zIndex: 60,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '92%',
    minHeight: '60%',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { fontSize: fontSize.lg, fontWeight: '600', color: colors.ink },
  sub: { fontSize: fontSize.sm, color: colors.muted, marginTop: 2 },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { paddingTop: spacing.lg, paddingBottom: spacing.xxl },
  loadingBox: { alignItems: 'center', gap: spacing.sm, paddingVertical: 40 },
  muted: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22 },
  section: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink, marginBottom: spacing.sm },
  rate: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  rateLabel: { flex: 1, fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  rateValue: { fontSize: fontSize.xl, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  bar: { height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: colors.surfaceMuted, marginTop: spacing.xs },
  barFill: { height: '100%', backgroundColor: colors.primary },
  rateNote: { fontSize: fontSize.sm, color: colors.muted, marginTop: spacing.xs, marginBottom: spacing.lg },
  block: { marginTop: spacing.lg, paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border },
  dayExport: { alignSelf: 'flex-start', marginTop: spacing.sm },
  exports: { gap: spacing.sm },
});
