import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput, fieldBox } from '../ui/Text';
import { Feather } from '@expo/vector-icons';
import { AttendanceRecord, OfficeSettings, UserProfile, WorkShift } from '../../types/attendance';
import { buildRekap, exportActivitiesXLSX, exportRekapCSV, exportRekapXLSX } from '../../services/exportService';
import { ActivityRecord, fetchActivities } from '../../services/activityService';
import { Button } from '../ui/Button';
import { PeriodPicker } from '../ui/PeriodPicker';
import { SelectDropdown } from '../ui/SelectDropdown';
import { Period, inPeriod, monthPeriod, periodLabel, periodSlug } from '../../utils/period';
import { todayWIB } from '../../utils/dates';
import { colors, fontSize, neoShadow, radius, spacing, touch } from '../../theme';
import { select, succeed, tap } from '../../services/feedbackService';
import { t } from '../../i18n';
import { useBack } from '../../utils/nav';

export interface AdminBackupModalProps {
  visible: boolean;
  onClose: () => void;
  users: UserProfile[];
  records: AttendanceRecord[];
  departments: string[];
  offices?: OfficeSettings[];
  shifts?: WorkShift[];
  initialScope?: ScopeType;
  initialOffice?: string;
  initialDepartment?: string;
  initialEmployeeId?: string;
  /** Data yang diekspor: presensi (default) atau log kegiatan. */
  kind?: 'attendance' | 'activity';
}

type ScopeType = 'all' | 'office' | 'department' | 'employee';
type StatusFilterType = 'all' | 'hadir' | 'izin_sakit';

export const AdminBackupModal: React.FC<AdminBackupModalProps> = ({
  visible,
  onClose,
  users,
  records,
  departments,
  offices = [],
  shifts = [],
  initialScope,
  initialOffice,
  initialDepartment,
  initialEmployeeId,
  kind = 'attendance',
}) => {
  const isActivity = kind === 'activity';

  const [period, setPeriod] = useState<Period>(() => monthPeriod(todayWIB().slice(0, 7)));
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'error'>('idle');

  React.useEffect(() => {
    if (!visible || !isActivity) return;
    let alive = true;
    setLoadState('loading');
    fetchActivities()
      .then((list) => {
        if (!alive) return;
        setActivities(list);
        setLoadState('idle');
      })
      .catch(() => alive && setLoadState('error'));
    return () => {
      alive = false;
    };
  }, [visible, isActivity]);

  const [scope, setScope] = useState<ScopeType>(initialScope || 'all');
  const [selectedOffice, setSelectedOffice] = useState<string>(initialOffice || '');
  const [selectedDepartment, setSelectedDepartment] = useState<string>(initialDepartment || '');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(initialEmployeeId || '');
  const [employeeSearchQuery, setEmployeeSearchQuery] = useState<string>('');

  React.useEffect(() => {
    if (visible) {
      if (initialScope) setScope(initialScope);
      if (initialOffice !== undefined) setSelectedOffice(initialOffice);
      if (initialDepartment !== undefined) setSelectedDepartment(initialDepartment);
      if (initialEmployeeId !== undefined) setSelectedEmployeeId(initialEmployeeId);
    }
  }, [visible, initialScope, initialOffice, initialDepartment, initialEmployeeId]);

  const [statusFilter, setStatusFilter] = useState<StatusFilterType>('all');

  const employeeList = useMemo(() => {
    return users
      .filter((u) => u.role === 'employee')
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [users]);

  const officeOptions = useMemo(() => {
    const map = new Map<string, string>();
    offices.forEach((o) => {
      if (o.officeName) map.set(o.officeName, o.color || '#2196F3');
    });
    records.forEach((r) => {
      if (r.officeName && !map.has(r.officeName)) {
        map.set(r.officeName, r.officeColor || '#2196F3');
      }
    });
    return Array.from(map.entries()).map(([name, color]) => ({ name, color }));
  }, [offices, records]);

  const filteredEmployees = useMemo(() => {
    if (scope === 'employee') {
      if (!selectedEmployeeId) return employeeList;
      return employeeList.filter((u) => u.id === selectedEmployeeId);
    }
    if (scope === 'department') {
      if (!selectedDepartment) return employeeList;
      const isNone = selectedDepartment === 'None';
      return employeeList.filter((u) => {
        if (isNone) {
          return !u.department || u.department.trim() === '' || u.department.trim().toLowerCase() === 'none';
        }
        return u.department === selectedDepartment;
      });
    }
    return employeeList;
  }, [scope, selectedDepartment, selectedEmployeeId, employeeList]);

  const filteredRecords = useMemo(() => {
    let result = records.filter((r) => r.approvalStatus !== 'rejected');

    if (statusFilter === 'hadir') {
      result = result.filter((r) => r.status === 'hadir' && r.sessionType !== 'izin_sakit');
    } else if (statusFilter === 'izin_sakit') {
      result = result.filter(
        (r) => r.status === 'izin' || r.status === 'sakit' || r.sessionType === 'izin_sakit'
      );
    }

    if (scope === 'office' && selectedOffice) {
      result = result.filter((r) => r.officeName === selectedOffice);
    }

    return result;
  }, [records, statusFilter, scope, selectedOffice]);

  // Rekap dibangun dulu baru disaring: izin beberapa hari ikut terpotong tepat di batas periode.
  const exportRows = useMemo(
    () =>
      isActivity
        ? []
        : buildRekap(filteredEmployees, filteredRecords, undefined, { shifts, offices }).filter((r) => inPeriod(period, r.tanggalISO)),
    [isActivity, period, filteredEmployees, filteredRecords, shifts, offices]
  );

  const activityRows = useMemo(() => {
    if (!isActivity || loadState !== 'idle') return [];
    const names = new Map(filteredEmployees.map((u) => [u.id, u.fullName]));
    return activities
      .filter((a) => names.has(a.userId) && inPeriod(period, a.activityDate))
      .sort((a, b) => names.get(a.userId)!.localeCompare(names.get(b.userId)!) || (a.activityDate + a.startTime).localeCompare(b.activityDate + b.startTime))
      .map((a) => ({ ...a, userName: names.get(a.userId)!, durationHours: Math.round((a.durationMinutes / 60) * 10) / 10 }));
  }, [isActivity, loadState, period, filteredEmployees, activities]);

  const rowCount = isActivity ? activityRows.length : exportRows.length;

  const searchedEmployees = useMemo(() => {
    if (!employeeSearchQuery.trim()) return employeeList;
    const q = employeeSearchQuery.toLowerCase();
    return employeeList.filter(
      (u) => u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || (u.department || '').toLowerCase().includes(q)
    );
  }, [employeeList, employeeSearchQuery]);

  const getExportFileName = (extension: 'xlsx' | 'csv') => {
    let scopeSlug = '';
    if (scope === 'office') {
      scopeSlug = `kantor-${(selectedOffice || 'semua').toLowerCase().replace(/\s+/g, '-')}`;
    } else if (scope === 'department') {
      scopeSlug = `divisi-${(selectedDepartment || 'semua').toLowerCase().replace(/\s+/g, '-')}`;
    } else if (scope === 'employee') {
      const emp = employeeList.find((u) => u.id === selectedEmployeeId);
      scopeSlug = `staf-${(emp?.fullName || 'individu').toLowerCase().replace(/\s+/g, '-')}`;
    } else {
      scopeSlug = 'semua-karyawan';
    }

    return `rekap-${isActivity ? 'kegiatan' : 'presensi'}-${periodSlug(period)}-${scopeSlug}.${extension}`;
  };

  const handleExportXLSX = () => {
    if (rowCount === 0) return;
    tap();
    const fileName = getExportFileName('xlsx');
    if (isActivity) exportActivitiesXLSX(activityRows, fileName);
    else exportRekapXLSX(exportRows, fileName);
    succeed();
  };

  const handleExportCSV = () => {
    if (exportRows.length === 0) return;
    tap();
    const fileName = getExportFileName('csv');
    exportRekapCSV(exportRows, fileName);
    succeed();
  };

  const scopes: { key: ScopeType; label: string; onPick?: () => void }[] = [
    { key: 'all', label: 'Semua karyawan' },
    { key: 'office', label: 'Per kantor', onPick: () => { if (!selectedOffice && officeOptions.length > 0) setSelectedOffice(officeOptions[0].name); } },
    { key: 'department', label: 'Per departemen', onPick: () => { if (!selectedDepartment && departments.length > 0) setSelectedDepartment(departments[0]); } },
    { key: 'employee', label: 'Satu orang', onPick: () => { if (!selectedEmployeeId && employeeList.length > 0) setSelectedEmployeeId(employeeList[0].id); } },
  ];
  const statuses: { key: StatusFilterType; label: string }[] = [
    { key: 'all', label: 'Semua' },
    { key: 'hadir', label: 'Hadir saja' },
    { key: 'izin_sakit', label: 'Izin dan sakit saja' },
  ];
  const deptLabel = (d?: string) => (!d || d === 'None' ? 'Tanpa departemen' : d);
  const scopeText =
    (scope === 'office' && selectedOffice && `kantor ${selectedOffice}`) ||
    (scope === 'department' && selectedDepartment && `departemen ${selectedDepartment === 'None' ? 'belum diatur' : selectedDepartment}`) ||
    (scope === 'employee' && employeeList.find((u) => u.id === selectedEmployeeId)?.fullName) ||
    'semua karyawan';

  useBack(visible, onClose);
  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <View style={[styles.sheet, neoShadow.lg]}>
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">{isActivity ? 'Unduh kegiatan' : 'Unduh kehadiran'}</Text>
            <TouchableOpacity
              onPress={() => {
                tap();
                onClose();
              }}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={t('Tutup')}
            >
              <Feather name="x" size={22} color={colors.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.scrollBody} keyboardShouldPersistTaps="handled">
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Periode</Text>
              <PeriodPicker value={period} onChange={setPeriod} />
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Karyawan</Text>
              <View style={styles.choices}>
                {scopes.filter((s) => !(isActivity && s.key === 'office')).map((s) => (
                  <TouchableOpacity
                    key={s.key}
                    style={[styles.choice, scope === s.key && styles.choiceOn]}
                    onPress={() => {
                      select();
                      setScope(s.key);
                      s.onPick?.();
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: scope === s.key }}
                  >
                    <Text style={[styles.choiceText, scope === s.key && styles.choiceTextOn]}>{s.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {scope === 'office' && (
                <SelectDropdown
                  options={officeOptions.map((o) => ({ value: o.name, label: o.name }))}
                  value={selectedOffice}
                  onChange={setSelectedOffice}
                  icon="map-pin"
                  placeholder="Pilih kantor"
                  emptyText="Belum ada titik kantor."
                  accessibilityLabel="Kantor"
                />
              )}

              {scope === 'department' && (
                <SelectDropdown
                  options={departments.map((d) => ({ value: d, label: deptLabel(d) }))}
                  value={selectedDepartment}
                  onChange={setSelectedDepartment}
                  icon="briefcase"
                  placeholder="Pilih departemen"
                  emptyText="Belum ada departemen."
                  accessibilityLabel="Departemen"
                />
              )}

              {scope === 'employee' && (
                <View>
                  <View style={styles.searchBox} {...fieldBox}>
                    <Feather name="search" size={18} color={colors.muted} />
                    <TextInput
                      style={styles.searchInput}
                      value={employeeSearchQuery}
                      onChangeText={setEmployeeSearchQuery}
                      placeholder="Cari nama karyawan"
                      accessibilityLabel="Cari nama karyawan"
                    />
                  </View>

                  <ScrollView style={styles.staffList} nestedScrollEnabled={true} keyboardShouldPersistTaps="handled">
                    {searchedEmployees.length === 0 && <Text style={styles.muted}>Tidak ada karyawan yang cocok.</Text>}
                    {searchedEmployees.map((emp) => {
                      const isSel = selectedEmployeeId === emp.id;
                      return (
                        <TouchableOpacity
                          key={emp.id}
                          style={styles.staffRow}
                          onPress={() => {
                            select();
                            setSelectedEmployeeId(emp.id);
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: isSel }}
                        >
                          <View style={styles.staffText}>
                            <Text style={[styles.staffName, isSel && styles.staffNameOn]}>{emp.fullName}</Text>
                            <Text style={styles.muted}>{deptLabel(emp.department)}</Text>
                          </View>
                          {isSel && <Feather name="check" size={20} color={colors.primary} />}
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              )}
            </View>

            {!isActivity && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Yang disertakan</Text>
                <View style={styles.choices}>
                  {statuses.map((s) => (
                    <TouchableOpacity
                      key={s.key}
                      style={[styles.choice, statusFilter === s.key && styles.choiceOn]}
                      onPress={() => {
                        select();
                        setStatusFilter(s.key);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: statusFilter === s.key }}
                    >
                      <Text style={[styles.choiceText, statusFilter === s.key && styles.choiceTextOn]}>{s.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <Text style={[styles.summary, loadState === 'error' && styles.summaryError]}>
              {rowCount > 0
                ? `${rowCount} ${isActivity ? 'kegiatan' : 'baris kehadiran'}, ${scopeText}, ${periodLabel(period)}`
                : loadState === 'loading'
                ? 'Memuat data kegiatan...'
                : loadState === 'error'
                ? 'Data kegiatan gagal dimuat. Tutup lalu buka lagi.'
                : 'Tidak ada data untuk pilihan ini. Coba ganti periode atau karyawannya.'}
            </Text>
            <View style={styles.btnRow}>
              <Button title="Unduh Excel" icon="download" fullWidth={false} style={styles.btnFlex} disabled={rowCount === 0} onPress={handleExportXLSX} />
              {!isActivity && (
                <Button title="Unduh CSV" variant="outline" fullWidth={false} disabled={rowCount === 0} onPress={handleExportCSV} />
              )}
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    width: '100%',
    maxWidth: 620,
    maxHeight: '92%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  title: { flex: 1, fontSize: fontSize.lg, fontWeight: '600', color: colors.ink },
  closeBtn: { borderRadius: radius.md, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scrollBody: { padding: spacing.lg, gap: spacing.xl },
  section: { gap: spacing.sm },
  sectionTitle: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  choice: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, backgroundColor: colors.surface,
  },
  choiceOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  choiceText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink },
  choiceTextOn: { color: colors.surface },
  muted: { fontSize: fontSize.sm, color: colors.muted },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.inputMinHeight, borderWidth: 1, borderColor: colors.muted,
    borderRadius: radius.md, paddingHorizontal: spacing.md, marginBottom: spacing.xs, backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 48, fontSize: fontSize.sm, color: colors.ink },
  staffList: { maxHeight: 220 },
  staffRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52, paddingVertical: spacing.xs, borderBottomWidth: 1, borderColor: colors.border },
  staffText: { flex: 1, minWidth: 0 },
  staffName: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink },
  staffNameOn: { color: colors.primaryDark },
  footer: { gap: spacing.sm, padding: spacing.lg, borderTopWidth: 1, borderColor: colors.border },
  summary: { fontSize: fontSize.sm, color: colors.ink, lineHeight: 22, fontVariant: ['tabular-nums'] },
  summaryError: { color: colors.dangerInk },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  btnFlex: { flexGrow: 1 },
});
