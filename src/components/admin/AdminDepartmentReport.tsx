import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Platform,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { Feather } from '@expo/vector-icons';
import { UserProfile, AttendanceRecord } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { ActivityRecord, fetchActivities, createActivity } from '../../services/activityService';
import { todayWIB } from '../../utils/dates';
import { isDate, shortDate } from '../../utils/period';
import { WorkShift, ShiftSwap } from '../../types/attendance';
import { swapOverrides } from '../../utils/shifts';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Choices } from '../ui/Chart';
import { IconButton } from '../ui/IconButton';
import { Modal } from '../ui/Modal';
import { AdminBackupModal } from './AdminBackupModal';
import { MonthGrid } from './MonthGrid';
import { OfficeSettings } from '../../types/attendance';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { select, succeed } from '../../services/feedbackService';
import { t } from '../../i18n';

// Jam HH:MM WIB. Timestamp ber-zona (UTC/offset) dikonversi ke WIB; string lokal tanpa zona dipakai apa adanya.
function clockWIB(s: string): string {
  if (!/(Z|[+-]\d\d:?\d\d)$/.test(s)) return s.slice(11, 16);
  const d = new Date(s);
  return isNaN(d.getTime()) ? s.slice(11, 16) : new Date(d.getTime() + 7 * 3600e3).toISOString().slice(11, 16);
}

const hoursText = (minutes: number) => String(Math.round((minutes / 60) * 10) / 10).replace('.', ',') + ' jam';

interface AdminDepartmentReportProps {
  users: UserProfile[];
  offices?: OfficeSettings[];
  companyId?: string;
  onSelectEmployee: (u: UserProfile) => void;
}

export const AdminDepartmentReport: React.FC<AdminDepartmentReportProps> = ({ users: rawUsers, offices = [], companyId, onSelectEmployee }) => {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  // Tukar shift yang disetujui menimpa jadwal per tanggal di rekap & payroll
  const [approvedSwaps, setApprovedSwaps] = useState<ShiftSwap[]>([]);
  useEffect(() => {
    AttendanceService.getShiftSwaps({ companyId, status: ['approved'] })
      .then(setApprovedSwaps)
      .catch(() => setApprovedSwaps([]));
  }, [companyId]);
  const users = useMemo(
    () => (approvedSwaps.length ? rawUsers.map((u) => ({ ...u, shiftOverrides: swapOverrides(approvedSwaps, u.id) })) : rawUsers),
    [rawUsers, approvedSwaps]
  );
  const [departmentList, setDepartmentList] = useState<string[]>([]);
  const [officeList, setOfficeList] = useState<OfficeSettings[]>(offices);
  const [shiftList, setShiftList] = useState<WorkShift[]>([]);
  const [loading, setLoading] = useState(true);

  const [backupModalVisible, setBackupModalVisible] = useState(false);
  const [backupConfig, setBackupConfig] = useState<{
    scope?: 'all' | 'office' | 'department' | 'employee';
    office?: string;
    department?: string;
    employeeId?: string;
    kind?: 'attendance' | 'activity';
  }>({});

  const [kind, setKind] = useState<'attendance' | 'month' | 'activity'>('attendance');
  const isActivity = kind === 'activity';
  const fileKind = isActivity ? 'activity' : 'attendance';
  // Kegiatan bulan ini per karyawan; null = belum dimuat
  const [monthActs, setMonthActs] = useState<Map<string, { count: number; minutes: number }> | null>(null);
  const [actsFailed, setActsFailed] = useState(false);
  const loadMonthActs = () => {
    setActsFailed(false);
    fetchActivities({ month: todayWIB().slice(0, 7) })
      .then((list) => {
        const m = new Map<string, { count: number; minutes: number }>();
        list.forEach((a) => {
          const t = m.get(a.userId) || { count: 0, minutes: 0 };
          m.set(a.userId, { count: t.count + 1, minutes: t.minutes + (a.durationMinutes || 0) });
        });
        setMonthActs(m);
      })
      .catch(() => setActsFailed(true));
  };
  useEffect(() => {
    if (isActivity) loadMonthActs();
  }, [isActivity]);
  const actText = (staff: UserProfile[]) => {
    const list = staff.flatMap((u) => monthActs?.get(u.id) || []);
    const count = list.reduce((n, x) => n + x.count, 0);
    return count ? `${count} kegiatan, ${hoursText(list.reduce((n, x) => n + x.minutes, 0))}` : 'belum ada kegiatan';
  };

  // Accordion Expand/Collapse Per Departemen
  const [expandedDepts, setExpandedDepts] = useState<Record<string, boolean>>({});

  // Modal Rekap Kegiatan Karyawan Individu
  const [selectedStaff, setSelectedStaff] = useState<UserProfile | null>(null);
  const [staffActivities, setStaffActivities] = useState<ActivityRecord[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);

  // Form admin: isi aktivitas atas nama karyawan (untuk karyawan yang belum terbiasa)
  const emptyActForm = () => ({ date: todayWIB(), start: '08:00', end: '17:00', desc: '' });
  const [showActForm, setShowActForm] = useState(false);
  const [actForm, setActForm] = useState(emptyActForm);
  const [savingAct, setSavingAct] = useState(false);
  const [actError, setActError] = useState<string | null>(null);

  const submitStaffActivity = async () => {
    if (!selectedStaff) return;
    const timeOk = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(actForm.date)) return setActError('Tulis tanggal seperti ini: 2026-01-31 (tahun, bulan, tanggal).');
    if (!timeOk(actForm.start) || !timeOk(actForm.end)) return setActError('Tulis jam seperti ini: 08:00.');
    if (actForm.end <= actForm.start) return setActError('Jam selesai harus setelah jam mulai.');
    if (!actForm.desc.trim()) return setActError('Isi dulu apa yang dikerjakan.');
    setSavingAct(true);
    setActError(null);
    try {
      await createActivity({
        userId: selectedStaff.id,
        projectCode: 'KEGIATAN',
        projectName: 'Aktivitas Harian',
        activityDate: actForm.date,
        startTime: actForm.start,
        endTime: actForm.end,
        description: actForm.desc.trim(),
      });
      succeed();
      setActForm(emptyActForm());
      setShowActForm(false);
      loadMonthActs();
      await openStaffActivitiesModal(selectedStaff);
    } catch (e: any) {
      setActError(e?.message || 'Kegiatan gagal disimpan.');
    } finally {
      setSavingAct(false);
    }
  };

  useEffect(() => {
    Promise.all([
      AttendanceService.getAllAttendances(),
      AttendanceService.getDepartments(companyId),
      AttendanceService.getOfficeList(),
      AttendanceService.getShifts(companyId).catch(() => [] as WorkShift[]),
    ])
      .then(([recs, depts, offs, shiftRows]) => {
        setRecords(recs);
        setShiftList(shiftRows);
        if (depts) {
          setDepartmentList(depts);
        }
        if (offs && offs.length > 0) {
          setOfficeList(offs);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  // Kumpulkan semua departemen: dari master data + departemen dari data users + 'None' jika ada karyawan tanpa divisi
  const allDepartments = useMemo(() => {
    const set = new Set<string>();
    departmentList.forEach((d) => set.add(d));
    users.forEach((u) => {
      if (u.role === 'employee') {
        const d = u.department?.trim();
        if (d && d.toLowerCase() !== 'none') {
          set.add(d);
        }
      }
    });

    const list = Array.from(set).sort();
    // Cek apakah ada karyawan yang belum diset atau 'None'
    const hasNoneStaff = users.some(
      (u) => u.role === 'employee' && (!u.department || u.department.trim() === '' || u.department.trim().toLowerCase() === 'none')
    );
    if (hasNoneStaff) {
      list.push('None');
    }
    return list;
  }, [departmentList, users]);

  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  // Tertutup dulu supaya daftar panjang tetap ringkas; mencari nama membuka departemennya
  const isOpen = (dept: string) => !!q || (expandedDepts[dept] ?? allDepartments.length === 1);
  const toggleDeptExpand = (dept: string) => {
    select();
    setExpandedDepts((prev) => ({ ...prev, [dept]: !isOpen(dept) }));
  };

  const today = todayWIB();

  // Hitung statistik per departemen
  const deptReports = useMemo(() => {
    return allDepartments.map((department) => {
      const isNone = department === 'None';
      const staff = users.filter((u) => {
        if (u.role !== 'employee') return false;
        if (isNone) {
          return !u.department || u.department.trim() === '' || u.department.trim().toLowerCase() === 'none';
        }
        return u.department === department;
      });

      const ids = new Set(staff.map((u) => u.id));
      const todayRecs = records.filter(
        (r) => ids.has(r.userId) && (r.date || '').slice(0, 10) === today
      );
      const present = new Set(
        todayRecs
          .filter((r) => r.approvalStatus !== 'rejected' && r.sessionType !== 'izin_sakit')
          .map((r) => r.userId)
      );
      const leave = new Set(
        todayRecs
          .filter(
            (r) =>
              (r.type === 'izin_sakit' || r.sessionType === 'izin_sakit') &&
              (!r.reason || (!r.reason.includes('[LEMBUR]') && !r.reason.includes('[TELAT'))) &&
              r.approvalStatus === 'approved'
          )
          .map((r) => r.userId)
      );

      return {
        department,
        displayName: isNone ? 'Tanpa departemen' : department,
        staff,
        total: staff.length,
        presentCount: present.size,
        leaveCount: leave.size,
        percentage: staff.length ? Math.round((present.size / staff.length) * 100) : 0,
      };
    });
  }, [allDepartments, users, records, today]);

  const openBackupModal = (
    scope: 'all' | 'office' | 'department' | 'employee' = 'all',
    target?: string,
    kind: 'attendance' | 'activity' = 'attendance'
  ) => {
    select();
    if (scope === 'department') {
      setBackupConfig({ kind, scope: 'department', department: target });
    } else if (scope === 'employee') {
      setBackupConfig({ kind, scope: 'employee', employeeId: target });
    } else if (scope === 'office') {
      setBackupConfig({ kind, scope: 'office', office: target });
    } else {
      setBackupConfig({ kind, scope: 'all' });
    }
    setBackupModalVisible(true);
  };

  const openStaffActivitiesModal = async (user: UserProfile) => {
    select();
    if (selectedStaff?.id !== user.id) {
      setShowActForm(false);
      setActError(null);
      setActForm(emptyActForm());
    }
    setSelectedStaff(user);
    setLoadingActivities(true);
    try {
      setStaffActivities(await fetchActivities({ user_id: user.id }));
    } catch (err) {
      console.warn('Gagal memuat log kegiatan staf:', err);
    } finally {
      setLoadingActivities(false);
    }
  };

  const openGoogleMaps = (lat?: number | null, lng?: number | null) => {
    if (!lat || !lng) return;
    const url = `https://www.google.com/maps?q=${lat},${lng}`;
    if (Platform.OS === 'web') {
      window.open(url, '_blank');
    } else {
      void Linking.openURL(url);
    }
  };

  return (
    <View>
      <View style={styles.kinds}>
        <Choices
          label="Jenis laporan"
          options={[{ value: 'attendance', label: 'Hari ini' }, { value: 'month', label: 'Sebulan' }, { value: 'activity', label: 'Kegiatan' }]}
          value={kind}
          onChange={setKind}
        />
      </View>
      {kind === 'month' ? (
        <MonthGrid users={users} offices={officeList} companyId={companyId} onSelectEmployee={onSelectEmployee} />
      ) : (
      <Card
        title={isActivity ? 'Kegiatan bulan ini' : 'Kehadiran hari ini'}
        subtitle={isActivity ? 'Ketuk nama untuk membaca kegiatannya.' : 'Ketuk nama untuk melihat riwayat absennya.'}
        action={<Button title={isActivity ? 'Unduh kegiatan' : 'Unduh kehadiran'} icon="download" fullWidth={false} onPress={() => openBackupModal('all', undefined, fileKind)} />}
      >
        {isActivity && actsFailed ? (
          <View style={styles.loading}>
            <Text style={styles.error}>Data kegiatan gagal dimuat.</Text>
            <Button title="Coba lagi" variant="outline" fullWidth={false} onPress={loadMonthActs} />
          </View>
        ) : loading || (isActivity && !monthActs) ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.muted}>Memuat rekap...</Text>
          </View>
        ) : deptReports.length === 0 ? (
          <Text style={styles.empty}>Belum ada departemen. Tambahkan di menu Departemen.</Text>
        ) : (
          <>
          <TextInput
            style={[styles.input, { marginBottom: spacing.md }]}
            value={query}
            onChangeText={setQuery}
            placeholder="Cari nama karyawan"
            placeholderTextColor={colors.muted}
            accessibilityLabel="Cari nama karyawan"
          />
          {q && !users.some((u) => u.role === 'employee' && u.fullName.toLowerCase().includes(q)) ? <Text style={styles.empty}>Tidak ada nama yang cocok dengan "{query.trim()}".</Text> : null}
          {deptReports.map((item) => {
            const isExpanded = isOpen(item.department);
            const staff = item.staff.filter((u) => u.fullName.toLowerCase().includes(q));
            if (q && !staff.length) return null;

            return (
              <View key={item.department} style={styles.dept}>
                <View style={styles.row}>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => toggleDeptExpand(item.department)}
                    style={styles.rowMain}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isExpanded }}
                  >
                    <View style={styles.deptTitle}>
                      <Text style={styles.deptName}>{item.displayName}</Text>
                      <Feather name={isExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
                    </View>
                    <Text style={styles.muted}>
                      {item.total === 0
                        ? 'Belum ada karyawan'
                        : isActivity
                        ? `${item.total} karyawan, ${actText(item.staff)}`
                        : `${item.total} karyawan, ${item.presentCount} hadir${item.leaveCount ? `, ${item.leaveCount} izin` : ''}`}
                    </Text>
                  </TouchableOpacity>

                  {item.total > 0 && (
                    <IconButton
                      icon="download"
                      label={`Unduh ${isActivity ? 'kegiatan' : 'kehadiran'} ${item.displayName}`}
                      onPress={() => openBackupModal('department', item.department, fileKind)}
                    />
                  )}
                </View>

                {isExpanded &&
                  staff.map((emp) => {
                    const todayLog = records.find(
                      (r) =>
                        r.userId === emp.id &&
                        (r.date || '').slice(0, 10) === today &&
                        r.sessionType !== 'izin_sakit' &&
                        r.approvalStatus !== 'rejected'
                    );
                    const todayLeaveLog = records.find(
                      (r) =>
                        r.userId === emp.id &&
                        (r.date || '').slice(0, 10) === today &&
                        (r.type === 'izin_sakit' || r.sessionType === 'izin_sakit') &&
                        !r.reason?.includes('[LEMBUR]') &&
                        r.approvalStatus !== 'rejected'
                    );
                    const isPresent = Boolean(todayLog);
                    const isTelatLeave = Boolean(todayLeaveLog?.reason && todayLeaveLog.reason.includes('[TELAT'));
                    const isLeave = Boolean(todayLeaveLog) && !isTelatLeave;

                    return (
                      <TouchableOpacity
                        key={emp.id}
                        style={[styles.row, styles.staffRow]}
                        onPress={() => (isActivity ? openStaffActivitiesModal(emp) : onSelectEmployee(emp))}
                        accessibilityRole="button"
                        accessibilityLabel={t((isActivity ? 'Lihat kegiatan ' : 'Lihat riwayat absen ') + emp.fullName)}
                      >
                        <View style={styles.rowMain}>
                          <Text style={styles.staffName}>{emp.fullName}</Text>
                          {isActivity ? (
                            <Text style={styles.muted}>{actText([emp]).replace('belum', 'Belum')}</Text>
                          ) : isPresent ? (
                            <Badge type="hadir" size="sm" label={todayLog?.clockInTime ? `Hadir pukul ${clockWIB(todayLog.clockInTime)}` : 'Hadir'} />
                          ) : isTelatLeave ? (
                            <Badge type="telat" size="sm" />
                          ) : isLeave ? (
                            <Badge type="izin_sakit" size="sm" label="Izin atau sakit" />
                          ) : (
                            <Badge type="belum_absen" size="sm" />
                          )}
                        </View>

                        <View style={styles.go}>
                          <Feather name="chevron-right" size={18} color={colors.faint} />
                        </View>
                      </TouchableOpacity>
                    );
                  })}
              </View>
            );
          })}
          </>
        )}
      </Card>
      )}

      {/* Modal Rincian Kegiatan Staf Terpilih */}
      <Modal
        visible={!!selectedStaff}
        onClose={() => setSelectedStaff(null)}
        title={selectedStaff ? `Kegiatan ${selectedStaff.fullName}` : 'Kegiatan'}
      >
        {selectedStaff && !showActForm && (
          <View style={styles.btnRow}>
            <Button
              title="Unduh kegiatan"
              icon="download"
              fullWidth={false}
              style={styles.btnFlex}
              onPress={() => {
                const id = selectedStaff.id;
                setSelectedStaff(null);
                openBackupModal('employee', id, 'activity');
              }}
            />
            <Button
              title="Tambah kegiatan"
              variant="outline"
              fullWidth={false}
              style={styles.btnFlex}
              onPress={() => { setShowActForm(true); setActError(null); }}
            />
          </View>
        )}

        {showActForm && selectedStaff && (
          <View style={styles.form}>
            <Text style={styles.muted}>Anda mengisi kegiatan atas nama karyawan ini.</Text>
            <View style={styles.fieldRow}>
              <View style={styles.fieldDate}>
                <Text style={styles.label}>Tanggal</Text>
                <TextInput style={styles.input} value={actForm.date} placeholder="2026-01-31" placeholderTextColor={colors.muted} maxLength={10}
                  accessibilityLabel="Tanggal"
                  onChangeText={(t) => { setActError(null); setActForm((f) => ({ ...f, date: t })); }} />
              </View>
              <View style={styles.fieldTime}>
                <Text style={styles.label}>Mulai</Text>
                <TextInput style={styles.input} value={actForm.start} placeholder="08:00" placeholderTextColor={colors.muted} maxLength={5}
                  accessibilityLabel="Jam mulai"
                  onChangeText={(t) => { setActError(null); setActForm((f) => ({ ...f, start: t })); }} />
              </View>
              <View style={styles.fieldTime}>
                <Text style={styles.label}>Selesai</Text>
                <TextInput style={styles.input} value={actForm.end} placeholder="17:00" placeholderTextColor={colors.muted} maxLength={5}
                  accessibilityLabel="Jam selesai"
                  onChangeText={(t) => { setActError(null); setActForm((f) => ({ ...f, end: t })); }} />
              </View>
            </View>
            <View>
              <Text style={styles.label}>Yang dikerjakan</Text>
              <TextInput style={[styles.input, styles.textarea]} multiline
                value={actForm.desc} placeholder="Contoh: memeriksa stok gudang" placeholderTextColor={colors.muted} accessibilityLabel="Yang dikerjakan"
                onChangeText={(t) => { setActError(null); setActForm((f) => ({ ...f, desc: t })); }} />
            </View>
            {actError ? <Text style={styles.error}>{actError}</Text> : null}
            <View style={styles.btnRow}>
              <Button title="Batal" variant="outline" fullWidth={false} style={styles.btnFlex} disabled={savingAct}
                onPress={() => { setShowActForm(false); setActError(null); }} />
              <Button title="Simpan kegiatan" fullWidth={false} style={styles.btnFlex} loading={savingAct} onPress={submitStaffActivity} />
            </View>
          </View>
        )}

        {loadingActivities ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.muted}>Memuat kegiatan...</Text>
          </View>
        ) : staffActivities.length === 0 ? (
          <Text style={styles.empty}>Karyawan ini belum mencatat kegiatan.</Text>
        ) : (
          staffActivities.map((act) => (
            <View key={act.id} style={styles.act}>
              <Text style={styles.actDate}>{isDate(act.activityDate) ? shortDate(act.activityDate) : act.activityDate}</Text>
              <Text style={styles.muted}>
                {act.startTime} sampai {act.endTime}, {hoursText(act.durationMinutes || 0)}
              </Text>
              <Text style={styles.actDesc}>{act.description}</Text>

              {act.photoUrl ? (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setPreviewPhotoUrl(act.photoUrl || null)}
                  accessibilityRole="button"
                  accessibilityLabel={t('Perbesar foto kegiatan')}
                  style={styles.thumb}
                >
                  <Image source={{ uri: act.photoUrl }} style={styles.thumbImg} />
                </TouchableOpacity>
              ) : null}

              {act.latitude && act.longitude ? (
                <TouchableOpacity style={styles.link} onPress={() => openGoogleMaps(act.latitude, act.longitude)} accessibilityRole="link">
                  <Text style={styles.linkText}>Lihat lokasi di Google Maps</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ))
        )}
      </Modal>

      {/* Modal Preview Foto Fullscreen */}
      <Modal visible={!!previewPhotoUrl} onClose={() => setPreviewPhotoUrl(null)} title="Foto kegiatan">
        {previewPhotoUrl && <Image source={{ uri: previewPhotoUrl }} style={styles.photo} resizeMode="contain" />}
      </Modal>

      <AdminBackupModal
        visible={backupModalVisible}
        onClose={() => setBackupModalVisible(false)}
        users={users}
        records={records}
        departments={allDepartments}
        offices={officeList}
        shifts={shiftList}
        kind={backupConfig.kind}
        initialScope={backupConfig.scope}
        initialOffice={backupConfig.office}
        initialDepartment={backupConfig.department}
        initialEmployeeId={backupConfig.employeeId}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  kinds: { alignSelf: 'flex-start', marginBottom: spacing.md },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  loading: { paddingVertical: spacing.xl, alignItems: 'center', gap: spacing.sm },
  muted: { fontSize: fontSize.sm, color: colors.muted, fontVariant: ['tabular-nums'] },
  empty: { fontSize: fontSize.sm, color: colors.muted, paddingVertical: spacing.lg },
  dept: { borderTopWidth: 1, borderTopColor: colors.borderStrong, paddingVertical: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', columnGap: spacing.sm },
  rowMain: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center', paddingVertical: spacing.xs, gap: 2 },
  deptTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  deptName: { flexShrink: 1, fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  go: { width: 44, alignItems: 'center' },
  staffRow: { borderTopWidth: 1, borderTopColor: colors.border },
  staffName: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  btnFlex: { flexGrow: 1 },
  form: { gap: spacing.md, marginBottom: spacing.md },
  fieldRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  fieldDate: { flexGrow: 2, flexBasis: 130, minWidth: 0 },
  fieldTime: { flexGrow: 1, flexBasis: 76, minWidth: 0 },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: spacing.xs },
  input: {
    width: '100%', minWidth: 0, minHeight: touch.inputMinHeight, borderWidth: 1, borderColor: colors.muted, borderRadius: radius.md,
    paddingHorizontal: spacing.md, fontSize: fontSize.sm, color: colors.ink, backgroundColor: colors.surface, fontVariant: ['tabular-nums'],
  },
  textarea: { minHeight: 96, paddingVertical: spacing.md, textAlignVertical: 'top' },
  error: { fontSize: fontSize.sm, color: colors.dangerInk },
  act: { paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, gap: 2 },
  actDate: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  actDesc: { fontSize: fontSize.sm, color: colors.ink, lineHeight: 22, marginTop: spacing.xs },
  thumb: { width: 120, height: 80, borderRadius: radius.sm, overflow: 'hidden', marginTop: spacing.sm },
  thumbImg: { width: '100%', height: '100%' },
  photo: { width: '100%', height: 320 },
});
