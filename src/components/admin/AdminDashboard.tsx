import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { AttendanceService } from '../../services/attendanceService';
import { AttendanceRecord, AuditLog, OfficeSettings, ShiftSwap, UserProfile } from '../../types/attendance';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { GeofenceSettings } from './GeofenceSettings';
import { AttendanceFeed } from './AttendanceFeed';
import { LeaveDetailModal } from './LeaveDetailModal';
import { AdminEmployeeManager } from './AdminEmployeeManager';
import { AdminDepartmentManager } from './AdminDepartmentManager';
import { AdminCompanyManager } from './AdminCompanyManager';
import { AdminEmployeeRecap } from './AdminEmployeeRecap';
import { AdminApprovalQueue } from './AdminApprovalQueue';
import { AdminDepartmentReport } from './AdminDepartmentReport';
import { AdminShiftManager } from './AdminShiftManager';
import { AdminPayroll } from './AdminPayroll';
import { NotificationBell } from '../ui/NotificationBell';
import { PushPrompt } from '../ui/PushPrompt';
import { AdminSwapApprovals } from './AdminSwapApprovals';
import { AdminInsights } from './AdminInsights';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { succeed, fail, select, tap } from '../../services/feedbackService';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, neoShadow, radius } from '../../theme';
import { getInitials, todayWIB } from '../../utils/dates';
import { OFF, shiftIdFor, swapOverrides } from '../../utils/shifts';

interface AdminDashboardProps {
  currentAdmin: UserProfile;
  users: UserProfile[];
  todayAttendances: AttendanceRecord[];
  pendingApprovals: AttendanceRecord[];
  officeSettings: OfficeSettings;
  officeList: OfficeSettings[];
  onUpdateOfficeSettings: (newSettings: Partial<OfficeSettings>) => Promise<void>;
  onRefreshOffices: () => Promise<void>;
  onRefreshUsers: () => void;
  onLogout: () => void;
  onPressProfile?: () => void;
}

type TabKey = 'companies' | 'monitoring' | 'report' | 'geofence' | 'departments' | 'employees' | 'shifts' | 'payroll' | 'approval';

const TABS: Array<{
  key: TabKey;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  superOnly?: boolean;
  branchOnly?: boolean;
}> = [
  { key: 'companies', label: 'PT & Admin Cabang', icon: 'briefcase', superOnly: true },
  { key: 'monitoring', label: 'Monitoring', icon: 'pie-chart' },
  { key: 'report', label: 'Rekap Laporan', icon: 'bar-chart-2', branchOnly: true },
  { key: 'geofence', label: 'Titik & Radius', icon: 'map', branchOnly: true },
  { key: 'departments', label: 'Departemen', icon: 'grid', branchOnly: true },
  { key: 'employees', label: 'Kelola Karyawan', icon: 'user-plus', branchOnly: true },
  { key: 'shifts', label: 'Shift Kerja', icon: 'clock', branchOnly: true },
  { key: 'payroll', label: 'Payroll', icon: 'credit-card', branchOnly: true },
  { key: 'approval', label: 'Persetujuan', icon: 'inbox', branchOnly: true },
];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentAdmin,
  users,
  todayAttendances,
  pendingApprovals,
  officeSettings,
  officeList,
  onUpdateOfficeSettings,
  onRefreshOffices,
  onRefreshUsers,
  onLogout,
  onPressProfile,
}) => {
  const isSuper = currentAdmin.role === 'superadmin';
  const hasNoOffices = !isSuper && officeList.length === 0;
  const [activeTab, setActiveTab] = useState<TabKey>(
    isSuper ? 'companies' : (officeList.length === 0 ? 'geofence' : 'monitoring')
  );
  const [companiesList, setCompaniesList] = useState<{ id: string; name: string }[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
  const [recapEmployee, setRecapEmployee] = useState<UserProfile | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [showLogoutDialog, setShowLogoutDialog] = useState(false);
  const { width } = useWindowDimensions();
  const isWide = width >= 768;

  // Kontrol geser tab mobile (di web drag tidak jalan, jadi diberi tombol panah)
  const tabScrollRef = useRef<ScrollView>(null);
  const tabScrollXRef = useRef(0);
  const tabViewportRef = useRef(0);
  const tabContentRef = useRef(0);
  const [tabNav, setTabNav] = useState({ canLeft: false, canRight: false });

  const syncTabNav = () => {
    const canLeft = tabScrollXRef.current > 4;
    const canRight = tabScrollXRef.current + tabViewportRef.current < tabContentRef.current - 4;
    setTabNav((prev) =>
      prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight }
    );
  };

  const scrollTabs = (dir: 1 | -1) => {
    const step = Math.max(140, tabViewportRef.current * 0.6);
    const next = Math.max(0, tabScrollXRef.current + dir * step);
    tabScrollRef.current?.scrollTo({ x: next, animated: true });
    tabScrollXRef.current = next;
    syncTabNav();
  };

  // Load companies & audit logs for superadmin overview
  useEffect(() => {
    if (isSuper) {
      AttendanceService.getCompanies().then((res) => setCompaniesList(res));
      AttendanceService.getAuditLogs().then((res) => setAuditLogs(res));
    }
  }, [isSuper, users]);

  // Karyawan yang libur shift hari ini tidak dihitung "belum hadir"
  const [todaySwaps, setTodaySwaps] = useState<ShiftSwap[]>([]);
  useEffect(() => {
    AttendanceService.getShiftSwaps({ companyId: isSuper ? undefined : currentAdmin.companyId, fromDate: todayWIB(), status: ['approved'] })
      .then(setTodaySwaps)
      .catch(() => setTodaySwaps([]));
  }, [isSuper, currentAdmin.companyId, users]);
  const isShiftOff = (u: UserProfile) =>
    shiftIdFor({ ...u, shiftOverrides: swapOverrides(todaySwaps, u.id) }, todayWIB()) === OFF;

  const employees = users.filter((u) => u.role === 'employee');

  const totalEmployees = employees.length;

  // Filter presensi hari ini khusus untuk karyawan (bukan admin)
  const employeeIds = new Set(employees.map((e) => e.id));
  const validTodayAttendances = todayAttendances.filter((a) => employeeIds.has(a.userId));

  // 1. Karyawan Hadir (Masuk Kerja) - dihitung per KARYAWAN UNIK (bukan jumlah baris log yang diduplikasi masuk+pulang)
  const presentUserIds = new Set(
    validTodayAttendances
      .filter((a) => (a.type === 'luring' || a.type === 'daring') && a.sessionType !== 'izin_sakit' && a.approvalStatus !== 'rejected')
      .map((a) => a.userId)
  );
  const presentCount = presentUserIds.size;

  // 2. Karyawan Izin / Sakit (di hari ini) - dihitung per KARYAWAN UNIK (tidak termasuk pengajuan lembur & izin telat)
  const leaveUserIds = new Set(
    validTodayAttendances
      .filter((a) => (a.type === 'izin_sakit' || a.sessionType === 'izin_sakit') && (!a.reason || (!a.reason.includes('[LEMBUR]') && !a.reason.includes('[TELAT'))) && a.approvalStatus !== 'rejected')
      .map((a) => a.userId)
  );
  const izinSakitCount = leaveUserIds.size;

  // 3. Karyawan Belum Hadir / OFF / Alpa
  const notPresent = employees.filter((e) => !presentUserIds.has(e.id) && !leaveUserIds.has(e.id));
  const unabsentEmployees = notPresent.filter((e) => !isShiftOff(e));
  const unabsentOffIds = notPresent.filter(isShiftOff).map((e) => e.id);
  const offCount = unabsentOffIds.length;
  const unabsentCount = unabsentEmployees.length;

  const presentPct = totalEmployees > 0 ? Math.min(100, Math.round((presentCount / totalEmployees) * 100)) : 0;
  const leavePct = totalEmployees > 0 ? Math.min(100, Math.round((izinSakitCount / totalEmployees) * 100)) : 0;
  const unabsentPct = totalEmployees > 0 ? Math.min(100, Math.round((unabsentCount / totalEmployees) * 100)) : 0;

  const confirmLogout = () => {
    tap();
    setShowLogoutDialog(true);
  };

  const handleReview = async (decision: 'approved' | 'rejected', note?: string) => {
    if (!selectedRecord) return;
    setReviewing(true);
    const res = await AttendanceService.reviewApproval(
      selectedRecord.id,
      decision,
      currentAdmin.id,
      note
    );
    setReviewing(false);
    if (!res.success) {
      fail();
      Alert.alert('Gagal', res.message);
      return;
    }
    succeed();
    setSelectedRecord(null);
    onRefreshUsers();
  };

  const handleCancelLeave = async (note?: string, full = true) => {
    if (!selectedRecord) return;
    setReviewing(true);
    const res = await AttendanceService.cancelLeave(
      selectedRecord.id,
      todayWIB(),
      { note, full: true }
    );
    setReviewing(false);
    if (!res.success) {
      fail();
      Alert.alert('Gagal', res.message);
      return;
    }
    succeed();
    setSelectedRecord(null);
    onRefreshUsers();
  };

  // Superadmin HANYA melihat menu PT & Admin dan Monitoring Cabang (Pusat)
  // Admin Branch HANYA melihat menu operasional cabang
  const visibleTabs = TABS.filter((t) => {
    if (isSuper) {
      return t.superOnly || t.key === 'departments' || (t.key === 'monitoring' && !t.branchOnly);
    } else {
      return !t.superOnly;
    }
  });

  const PAGE_META: Record<TabKey, { title: string; sub: string }> = {
    companies: {
      title: 'PT & Admin Cabang',
      sub: 'Pusat: Kelola perusahaan dan akun admin penanggung jawab tiap cabang',
    },
    monitoring: isSuper
      ? { title: 'Monitoring Seluruh Cabang', sub: 'Executive Overview: Pantau kesehatan presensi & admin seluruh PT' }
      : { title: 'Monitoring Kehadiran', sub: 'Pantau absen karyawan cabang hari ini' },
    report: { title: 'Rekap Laporan', sub: 'Rekapitulasi divisi, kehadiran staf, dan log kegiatan harian' },
    geofence: { title: 'Titik & Radius', sub: 'Kelola lokasi dan radius absen kantor cabang' },
    departments: {
      title: 'Kelola Departemen',
      sub: 'Atur divisi cabang, tambah, ubah nama, reassign karyawan, atau hapus',
    },
    employees: { title: 'Kelola Karyawan', sub: 'Akun dan perangkat karyawan cabang' },
    shifts: { title: 'Shift Kerja', sub: 'Buat shift dan atur karyawan masuk shift yang mana' },
    payroll: { title: 'Payroll', sub: 'Hitung gaji dari presensi dan terbitkan slip gaji' },
    approval: { title: 'Persetujuan Izin', sub: 'Pengajuan yang menunggu keputusan admin cabang' },
  };

  const initials = getInitials(currentAdmin.fullName);

  const tabContent = (
    <>
      {!isSuper && <PushPrompt userId={currentAdmin.id} />}
      {hasNoOffices && (
        <View style={styles.noOfficeWarningBanner}>
          <Feather name="alert-triangle" size={20} color="#B45309" style={{ marginRight: 10 }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.noOfficeWarningTitle}>Titik Kantor Cabang Belum Dikonfigurasi</Text>
            <Text style={styles.noOfficeWarningSub}>
              Sebagai admin cabang pertama, Anda harus menginput titik lokasi kantor cabang dan jam kerja terlebih dahulu di tab Titik & Radius agar presensi karyawan dapat mulai digunakan.
            </Text>
          </View>
        </View>
      )}

      {/* 1. KONTEN TAB MONITORING */}
      {activeTab === 'monitoring' && isSuper && (
        <>
          {/* Executive Holding Status Banner */}
          <View style={[styles.statusBanner, neoShadow.md]}>
            <View style={styles.statusBannerTop}>
              <View style={styles.statusLiveWrap}>
                <View style={styles.statusLiveDot} />
                <Text style={styles.statusLiveText}>SISTEM PUSAT AKTIF</Text>
              </View>
              <View style={styles.syncPill}>
                <Feather name="shield" size={11} color={colors.primaryDark} style={{ marginRight: 5 }} />
                <Text style={[styles.syncText, { color: colors.primaryDark, fontWeight: '700' }]}>Superadmin Holding</Text>
              </View>
            </View>
            <Text style={styles.statusTitle}>Monitoring Eksekutif Seluruh Cabang</Text>
            <Text style={styles.statusDate}>
              Pantau performa kehadiran, admin penanggung jawab, dan kesehatan operasional tiap entitas PT
            </Text>
          </View>

          {/* 4 KPI Holding Counters */}
          <View style={styles.kpiContainer}>
            <View style={[styles.kpiCard, neoShadow.sm, isWide && styles.kpiCardWide]}>
              <View style={styles.kpiContent}>
                <View style={styles.kpiTopRow}>
                  <View style={styles.kpiLeft}>
                    <Text style={styles.kpiLabel}>Total PT / Cabang</Text>
                    <View style={styles.kpiValueRow}>
                      <Text style={styles.kpiNumber}>{companiesList.length || 1}</Text>
                      <Text style={styles.kpiSub}>Entitas</Text>
                    </View>
                  </View>
                  <View style={[styles.kpiBadge, { backgroundColor: colors.primarySoft }]}>
                    <Feather name="briefcase" size={13} color={colors.primary} />
                  </View>
                </View>
              </View>
            </View>

            <View style={[styles.kpiCard, neoShadow.sm, isWide && styles.kpiCardWide]}>
              <View style={styles.kpiContent}>
                <View style={styles.kpiTopRow}>
                  <View style={styles.kpiLeft}>
                    <Text style={styles.kpiLabel}>Admin Cabang Bertugas</Text>
                    <View style={styles.kpiValueRow}>
                      <Text style={styles.kpiNumber}>
                        {users.filter((u) => u.role === 'admin').length}
                      </Text>
                      <Text style={styles.kpiSub}>Orang</Text>
                    </View>
                  </View>
                  <View style={[styles.kpiBadge, { backgroundColor: colors.primarySoft }]}>
                    <Feather name="users" size={13} color={colors.primary} />
                  </View>
                </View>
              </View>
            </View>

            <View style={[styles.kpiCard, neoShadow.sm, isWide && styles.kpiCardWide]}>
              <View style={styles.kpiContent}>
                <View style={styles.kpiTopRow}>
                  <View style={styles.kpiLeft}>
                    <Text style={styles.kpiLabel}>Total Karyawan Grup</Text>
                    <View style={styles.kpiValueRow}>
                      <Text style={styles.kpiNumber}>{totalEmployees}</Text>
                      <Text style={styles.kpiSub}>Karyawan</Text>
                    </View>
                  </View>
                  <View style={[styles.kpiBadge, { backgroundColor: colors.primarySoft }]}>
                    <Feather name="user-check" size={13} color={colors.primary} />
                  </View>
                </View>
              </View>
            </View>

            <View style={[styles.kpiCard, neoShadow.sm, isWide && styles.kpiCardWide]}>
              <View style={styles.kpiContent}>
                <View style={styles.kpiTopRow}>
                  <View style={styles.kpiLeft}>
                    <Text style={styles.kpiLabel}>Rata-rata Kehadiran Hari Ini</Text>
                    <View style={styles.kpiValueRow}>
                      <Text style={styles.kpiNumber}>{presentPct}%</Text>
                      <Text style={styles.kpiSub}>Nasional</Text>
                    </View>
                  </View>
                  <View style={[styles.kpiBadge, { backgroundColor: colors.primarySoft }]}>
                    <Feather name="trending-up" size={13} color={colors.primary} />
                  </View>
                </View>
                <View style={styles.kpiTrack}>
                  <View style={[styles.kpiBar, { width: `${presentPct}%`, backgroundColor: colors.primary }]} />
                </View>
              </View>
            </View>
          </View>

          {/* Ringkasan Komparasi Tiap PT */}
          <Card
            title={`Ringkasan Operasional Tiap Cabang (${companiesList.length || 1})`}
            subtitle="Admin penanggung jawab dan rekap kehadiran hari ini per entitas PT"
            icon="server"
          >
            {companiesList.length === 0 ? (
              <Text style={styles.muted}>Belum ada data PT.</Text>
            ) : (
              companiesList.map((comp) => {
                const bStaff = users.filter((u) => (u.companyId ?? '') === comp.id && u.role === 'employee');
                const bAdmins = users.filter((u) => (u.companyId ?? '') === comp.id && u.role === 'admin');
                const bStaffIds = new Set(bStaff.map((s) => s.id));
                const bAtt = todayAttendances.filter((a) => bStaffIds.has(a.userId));
                const bPresent = new Set(
                  bAtt
                    .filter((a) => (a.type === 'luring' || a.type === 'daring') && a.sessionType !== 'izin_sakit' && a.approvalStatus !== 'rejected')
                    .map((a) => a.userId)
                ).size;
                const bIzin = new Set(
                  bAtt
                    .filter((a) => (a.type === 'izin_sakit' || a.sessionType === 'izin_sakit') && (!a.reason || (!a.reason.includes('[LEMBUR]') && !a.reason.includes('[TELAT'))) && a.approvalStatus !== 'rejected')
                    .map((a) => a.userId)
                ).size;
                const bOff = unabsentOffIds.filter((id) => bStaffIds.has(id)).length;
                const bTotal = bStaff.length;
                const bPct = bTotal > 0 ? Math.min(100, Math.round((bPresent / bTotal) * 100)) : 0;
                const adminNames = bAdmins.map((a) => a.fullName).join(', ') || 'Belum ada admin ditugaskan';

                return (
                  <View key={comp.id} style={[styles.branchCard, neoShadow.sm]}>
                    <View style={styles.branchHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.branchName}>{comp.name}</Text>
                        <Text style={styles.branchAdminText}>
                          Penanggung Jawab: <Text style={{ fontWeight: '700', color: colors.ink }}>{adminNames}</Text>
                        </Text>
                      </View>
                      <View style={[styles.kpiBadge, { backgroundColor: colors.primarySoft }]}>
                        <Text style={[styles.kpiBadgeText, { color: colors.primaryDark }]}>{bPct}% Hadir</Text>
                      </View>
                    </View>

                    <View style={styles.branchStatsRow}>
                      <View style={styles.branchStatItem}>
                        <Text style={styles.branchStatLabel}>Karyawan</Text>
                        <Text style={styles.branchStatVal}>{bTotal} orang</Text>
                      </View>
                      <View style={styles.branchStatItem}>
                        <Text style={styles.branchStatLabel}>Hadir</Text>
                        <Text style={[styles.branchStatVal, { color: colors.primaryDark }]}>{bPresent} orang</Text>
                      </View>
                      <View style={styles.branchStatItem}>
                        <Text style={styles.branchStatLabel}>Izin/Sakit</Text>
                        <Text style={[styles.branchStatVal, { color: colors.izin }]}>{bIzin} orang</Text>
                      </View>
                      <View style={styles.branchStatItem}>
                        <Text style={styles.branchStatLabel}>Belum Hadir</Text>
                        <Text style={[styles.branchStatVal, { color: colors.pulang }]}>{bTotal - bPresent - bIzin - bOff} orang</Text>
                      </View>
                    </View>

                    <View style={styles.kpiTrack}>
                      <View style={[styles.kpiBar, { width: `${bPct}%`, backgroundColor: colors.primary }]} />
                    </View>

                    <TouchableOpacity
                      style={styles.branchManageBtn}
                      activeOpacity={0.8}
                      onPress={() => {
                        select();
                        setActiveTab('companies');
                      }}
                    >
                      <Feather name="settings" size={13} color={colors.primaryDark} style={{ marginRight: 6 }} />
                      <Text style={styles.branchManageBtnText}>Kelola PT & Admin Cabang Ini</Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </Card>

          {/* Activity Audit Trail: Catatan Log Keaktifan Admin Cabang */}
          <Card
            title={`Activity Audit Trail (${auditLogs.length})`}
            subtitle="Pantau admin cabang yang rajin vs lambat memproses izin & login"
            icon="activity"
          >
            {auditLogs.length === 0 ? (
              <Text style={styles.muted}>Belum ada riwayat aktivitas tercatat.</Text>
            ) : (
              auditLogs.map((log) => {
                const isApproval = log.action === 'approve_leave';
                const isReject = log.action === 'reject_leave';
                const isReset = log.action === 'reset_device';
                const isLogin = log.action === 'login';

                const iconName: keyof typeof Feather.glyphMap = isApproval
                  ? 'check-circle'
                  : isReject
                  ? 'x-circle'
                  : isReset
                  ? 'smartphone'
                  : isLogin
                  ? 'log-in'
                  : 'activity';

                const badgeBg = isApproval
                  ? colors.successSoft
                  : isReject
                  ? colors.dangerSoft
                  : isReset
                  ? colors.pulangSoft
                  : colors.primarySoft;

                const badgeColor = isApproval
                  ? colors.successInk
                  : isReject
                  ? colors.danger
                  : isReset
                  ? colors.pulang
                  : colors.primaryDark;

                const timeStr = new Date(log.createdAt).toLocaleTimeString('id-ID', {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const dateStr = new Date(log.createdAt).toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                });

                return (
                  <View key={log.id} style={styles.auditRow}>
                    <View style={[styles.auditIconBox, { backgroundColor: badgeBg }]}>
                      <Feather name={iconName} size={15} color={badgeColor} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={styles.auditActor}>{log.userName}</Text>
                        <Text style={styles.auditTime}>{dateStr} • {timeStr} WIB</Text>
                      </View>
                      <Text style={styles.auditDesc}>{log.description || log.action}</Text>
                      <Text style={styles.auditCompany}>{log.companyName ? `PT: ${log.companyName}` : 'Holding'}</Text>
                    </View>
                  </View>
                );
              })
            )}
          </Card>
        </>
      )}

      {/* 1B. KONTEN TAB MONITORING CABANG (ADMIN BIASA) */}
      {activeTab === 'monitoring' && !isSuper && (
        <>
          {/* Live Operational Status Banner */}
          <View style={[styles.statusBanner, neoShadow.md]}>
            <View style={styles.statusBannerTop}>
              <View style={styles.statusLiveWrap}>
                <View style={styles.statusLiveDot} />
                <Text style={styles.statusLiveText}>SISTEM AKTIF</Text>
              </View>
              <View style={styles.syncPill}>
                <Feather name="refresh-cw" size={11} color={colors.muted} style={{ marginRight: 5 }} />
                <Text style={styles.syncText}>Realtime Sync</Text>
              </View>
            </View>
            <Text style={styles.statusTitle}>Monitoring & Analitik Kehadiran</Text>
            <Text style={styles.statusDate}>
              {new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </Text>
          </View>

          {/* 3 Real-time Attendance KPI Counters */}
          <View style={styles.kpiContainer}>
            {/* Card 1: Hadir Hari Ini */}
            <View style={[styles.kpiCard, neoShadow.sm, isWide && styles.kpiCardWide]}>
              <View style={styles.kpiContent}>
                <View style={styles.kpiTopRow}>
                  <View style={styles.kpiLeft}>
                    <Text style={styles.kpiLabel}>Hadir Hari Ini</Text>
                    <View style={styles.kpiValueRow}>
                      <Text style={styles.kpiNumber}>{presentCount}</Text>
                      <Text style={styles.kpiSub}>/ {totalEmployees} Karyawan</Text>
                    </View>
                  </View>
                  <View style={[styles.kpiBadge, { backgroundColor: colors.primarySoft }]}>
                    <Feather name="trending-up" size={13} color={colors.primary} style={{ marginRight: 4 }} />
                    <Text style={[styles.kpiBadgeText, { color: colors.primaryDark }]}>{presentPct}%</Text>
                  </View>
                </View>
                <View style={styles.kpiTrack}>
                  <View style={[styles.kpiBar, { width: `${presentPct}%`, backgroundColor: colors.primary }]} />
                </View>
              </View>
            </View>

            {/* Card 2: Izin / Sakit */}
            <View style={[styles.kpiCard, neoShadow.sm, isWide && styles.kpiCardWide]}>
              <View style={styles.kpiContent}>
                <View style={styles.kpiTopRow}>
                  <View style={styles.kpiLeft}>
                    <Text style={styles.kpiLabel}>Izin / Sakit</Text>
                    <View style={styles.kpiValueRow}>
                      <Text style={styles.kpiNumber}>{izinSakitCount}</Text>
                      <Text style={styles.kpiSub}>Karyawan</Text>
                    </View>
                  </View>
                  <View style={[styles.kpiBadge, { backgroundColor: colors.izinSoft }]}>
                    <Feather name="activity" size={13} color={colors.izin} style={{ marginRight: 4 }} />
                    <Text style={[styles.kpiBadgeText, { color: colors.izin }]}>{leavePct}%</Text>
                  </View>
                </View>
                <View style={styles.kpiTrack}>
                  <View style={[styles.kpiBar, { width: `${leavePct}%`, backgroundColor: colors.izin }]} />
                </View>
              </View>
            </View>

            {/* Card 3: Belum Hadir / Alpa */}
            <View style={[styles.kpiCard, neoShadow.sm, isWide && styles.kpiCardWide]}>
              <View style={styles.kpiContent}>
                <View style={styles.kpiTopRow}>
                  <View style={styles.kpiLeft}>
                    <Text style={styles.kpiLabel}>Belum Hadir / Alpa</Text>
                    <View style={styles.kpiValueRow}>
                      <Text style={styles.kpiNumber}>{unabsentCount}</Text>
                      <Text style={styles.kpiSub}>Karyawan</Text>
                    </View>
                  </View>
                  <View style={[styles.kpiBadge, { backgroundColor: colors.pulangSoft }]}>
                    <Feather name="clock" size={13} color={colors.pulang} style={{ marginRight: 4 }} />
                    <Text style={[styles.kpiBadgeText, { color: colors.pulang }]}>{unabsentPct}%</Text>
                  </View>
                </View>
                <View style={styles.kpiTrack}>
                  <View style={[styles.kpiBar, { width: `${unabsentPct}%`, backgroundColor: colors.pulang }]} />
                </View>
              </View>
            </View>
          </View>

          {/* Unabsent Employees Warning Banner */}
          <Card
            title={`Belum absen hari ini (${unabsentEmployees.length})`}
            subtitle={'Karyawan yang belum absen: ketuk untuk lihat rekap' + (offCount ? '. ' + offCount + ' karyawan libur shift hari ini' : '')}
            icon="alert-circle"
          >
            {unabsentEmployees.length === 0 ? (
              <View style={styles.allPresentBox}>
                <Feather name="check" size={16} color={colors.successInk} />
                <Text style={styles.allPresentText}>
                  Semua karyawan sudah absen hari ini.
                </Text>
              </View>
            ) : (
              unabsentEmployees.map((emp) => (
                <TouchableOpacity
                  key={emp.id}
                  activeOpacity={0.7}
                  onPress={() => {
                    select();
                    setRecapEmployee(emp);
                  }}
                  style={styles.unabsentRow}
                >
                  <View style={styles.unabsentLeft}>
                    <View style={styles.unabsentAvatar}>
                      <Text style={styles.unabsentAvatarText}>
                        {emp.fullName.substring(0, 2).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.unabsentName}>{emp.fullName}</Text>
                      <Text style={styles.unabsentDept}>{emp.department || 'Staff'}</Text>
                    </View>
                  </View>
                  <Badge type="belum_absen" size="sm" />
                </TouchableOpacity>
              ))
            )}
          </Card>

          {/* Attendance Feed */}
          <AttendanceFeed
            attendances={todayAttendances}
            onSelectRecord={(rec) => setSelectedRecord(rec)}
          />

          {/* Grafik kehadiran 7/14/30 hari */}
          <AdminInsights currentAdmin={currentAdmin} users={users} offices={officeList} />
        </>
      )}

      {/* 2. TAB REKAP LAPORAN (HANYA ADMIN CABANG) */}
      {activeTab === 'report' && !isSuper && (
        <AdminDepartmentReport
          users={users}
          offices={officeList}
          companyId={currentAdmin.companyId || undefined}
        />
      )}

      {/* 3. TAB TITIK & RADIUS GEOFENCE (HANYA ADMIN CABANG) */}
      {activeTab === 'geofence' && !isSuper && (
        <GeofenceSettings
          companyId={currentAdmin.companyId || undefined}
          offices={officeList}
          onAdd={async (params) => {
            const res = await AttendanceService.addOffice({
              ...params,
              companyId: currentAdmin.companyId || null,
            });
            if (res.success) onRefreshOffices();
            return { success: res.success, message: res.message };
          }}
          onUpdate={async (id, params) => {
            const res = await AttendanceService.updateOffice(id, params);
            if (res.success) {
              onRefreshOffices();
              await onUpdateOfficeSettings({});
            }
            return { success: res.success, message: res.message };
          }}
          onDelete={async (id) => {
            const res = await AttendanceService.deleteOffice(id);
            if (res.success) await onRefreshOffices();
            return { success: res.success, message: res.message };
          }}
        />
      )}

      {/* 4. TAB KELOLA DEPARTEMEN */}
      {activeTab === 'departments' && (
        <AdminDepartmentManager
          currentAdmin={currentAdmin}
          users={users}
          onChanged={onRefreshUsers}
        />
      )}
      {activeTab === 'shifts' && !isSuper && (
        <AdminShiftManager currentAdmin={currentAdmin} users={users} onChanged={onRefreshUsers} />
      )}

      {activeTab === 'payroll' && !isSuper && (
        <AdminPayroll currentAdmin={currentAdmin} users={users} offices={officeList} />
      )}

      {/* 5. TAB KELOLA KARYAWAN (HANYA ADMIN CABANG) */}
      {activeTab === 'employees' && !isSuper && (
        <AdminEmployeeManager
          currentAdmin={currentAdmin}
          users={users}
          onChanged={onRefreshUsers}
          onSelectEmployee={(u) => setRecapEmployee(u)}
        />
      )}

      {/* 5. TAB PERSETUJUAN IZIN (HANYA ADMIN CABANG) */}
      {activeTab === 'approval' && !isSuper && (
        <>
          <AdminApprovalQueue
            requests={pendingApprovals}
            onSelect={(rec) => setSelectedRecord(rec)}
          />
          <AdminSwapApprovals currentAdmin={currentAdmin} users={users} />
        </>
      )}

      {/* 6. TAB PT & ADMIN CABANG (HANYA SUPERADMIN) */}
      {activeTab === 'companies' && isSuper && (
        <AdminCompanyManager
          currentAdmin={currentAdmin}
          users={users}
          onChanged={onRefreshUsers}
        />
      )}
    </>
  );

  const pageMeta = PAGE_META[activeTab];

  return (
    <View style={styles.container}>
      {isWide ? (
        /* Layout web: sidebar + konten */
        <View style={styles.webLayout}>
          <View style={styles.sidebar}>
            <View style={styles.brandRow}>
              <Image
                source={require('../../../assets/logo-cakra.png')}
                style={styles.brandIcon}
                resizeMode="contain"
              />
              <View>
                <Text style={styles.brandTitle}>PresensiPro</Text>
                <Text style={styles.brandSub}>Panel Admin</Text>
              </View>
            </View>

            {visibleTabs.map((tab) => {
              const active = activeTab === tab.key;
              const count = tab.key === 'approval' ? pendingApprovals.length : 0;
              return (
                <TouchableOpacity
                  key={tab.key}
                  activeOpacity={0.8}
                  onPress={() => {
                    select();
                    setActiveTab(tab.key);
                  }}
                  style={[styles.sideNav, active && styles.sideNavActive]}
                >
                  <Feather
                    name={tab.icon}
                    size={18}
                    color={active ? colors.primaryDark : colors.muted}
                    style={{ marginRight: 10 }}
                  />
                  <Text style={[styles.sideNavText, active && styles.sideNavTextActive]}>
                    {tab.label}
                  </Text>
                  {count > 0 && (
                    <View style={styles.countBadge}>
                      <Text style={styles.countText}>{count}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}

            <View style={{ flex: 1 }} />

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={confirmLogout}
              style={styles.sideLogout}
            >
              <Feather name="power" size={18} color={colors.danger} style={{ marginRight: 10 }} />
              <Text style={styles.sideLogoutText}>Keluar</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.mainCol}>
            <View style={styles.webTopbar}>
              <View>
                <Text style={styles.pageTitle}>{pageMeta.title}</Text>
                <Text style={styles.pageSub}>{pageMeta.sub}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <NotificationBell userId={currentAdmin.id} />
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={onPressProfile}
                style={styles.adminChip}
              >
                <View style={styles.adminAvatar}>
                  <Text style={styles.adminAvatarText}>{initials}</Text>
                </View>
                <View>
                  <Text style={styles.adminName}>{currentAdmin.fullName}</Text>
                  <Text style={styles.adminDept}>{currentAdmin.department || 'Admin'}</Text>
                </View>
              </TouchableOpacity>
              </View>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[styles.scroll, styles.scrollWide]}
            >
              {tabContent}
            </ScrollView>
          </View>
        </View>
      ) : (
        /* Layout HP: tab atas horizontal scroll proporsional + konten */
        <>
          <View style={styles.tabHeaderWrapper}>
            <ScrollView
              ref={tabScrollRef}
              horizontal
              style={styles.tabScroll}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tabHeaderContent}
              onScroll={(e) => {
                tabScrollXRef.current = e.nativeEvent.contentOffset.x;
                syncTabNav();
              }}
              scrollEventThrottle={16}
              onContentSizeChange={(w) => {
                tabContentRef.current = w;
                syncTabNav();
              }}
              onLayout={(e) => {
                tabViewportRef.current = e.nativeEvent.layout.width;
                syncTabNav();
              }}
            >
              {visibleTabs.map((tab) => {
                const active = activeTab === tab.key;
                const count = tab.key === 'approval' ? pendingApprovals.length : 0;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    onPress={() => {
                      select();
                      setActiveTab(tab.key);
                    }}
                    style={[styles.navTab, active && styles.activeNavTab]}
                  >
                    <Feather
                      name={tab.icon}
                      size={15}
                      color={active ? colors.primaryDark : colors.muted}
                      style={{ marginRight: 6 }}
                    />
                    <Text style={[styles.navTabText, active && styles.activeNavText]}>
                      {tab.label}
                    </Text>
                    {count > 0 && (
                      <View style={[styles.tabBadge, active && styles.tabBadgeActive]}>
                        <Text style={[styles.tabBadgeText, active && styles.tabBadgeTextActive]}>
                          {count}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {tabNav.canLeft && (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => scrollTabs(-1)}
                style={[styles.tabScrollArrow, styles.tabScrollArrowLeft]}
                accessibilityLabel="Geser tab ke kiri"
              >
                <Feather name="chevron-left" size={18} color={colors.primaryDark} />
              </TouchableOpacity>
            )}
            {tabNav.canRight && (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => scrollTabs(1)}
                style={[styles.tabScrollArrow, styles.tabScrollArrowRight]}
                accessibilityLabel="Geser tab ke kanan"
              >
                <Feather name="chevron-right" size={18} color={colors.primaryDark} />
              </TouchableOpacity>
            )}
          </View>

          <ScrollView
            style={styles.mobileContent}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scroll}
          >
            {tabContent}
          </ScrollView>

          {/* Floating Red Shutdown / Logout Button */}
          <TouchableOpacity activeOpacity={0.85} onPress={confirmLogout} style={styles.floatingLogoutBtn}>
            <Feather name="power" size={22} color="#FFFFFF" />
          </TouchableOpacity>
        </>
      )}

      {/* Modal Detail */}
      <LeaveDetailModal
        visible={!!selectedRecord}
        onClose={() => setSelectedRecord(null)}
        record={selectedRecord}
        onApprove={(note) => handleReview('approved', note)}
        onReject={(note) => handleReview('rejected', note)}
        onCancelLeave={(note, full) => handleCancelLeave(note, full)}
        processing={reviewing}
      />

      {/* Rekap tanggalan per karyawan */}
      <AdminEmployeeRecap
        visible={!!recapEmployee}
        employee={recapEmployee}
        onClose={() => setRecapEmployee(null)}
      />

      {/* Pop-up Modal Konfirmasi Keluar */}
      <ConfirmDialog
        visible={showLogoutDialog}
        onClose={() => setShowLogoutDialog(false)}
        onConfirm={onLogout}
        title="Konfirmasi Keluar"
        message="Apakah Anda yakin ingin keluar dari akun admin? Sesi kerja saat ini akan diakhiri."
        confirmText="Ya, Keluar"
        cancelText="Batal"
        icon="log-out"
        variant="danger"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    minWidth: 0,
    overflow: 'hidden',
    backgroundColor: colors.background,
  },
  /* Tab HP: horizontal pill bar proporsional */
  tabHeaderWrapper: {
    width: '100%',
    flexGrow: 0,
    flexShrink: 0,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabScrollArrow: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.95)',
    zIndex: 2,
  },
  tabScrollArrowLeft: {
    left: 0,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  tabScrollArrowRight: {
    right: 0,
    borderLeftWidth: 1,
    borderLeftColor: colors.border,
  },
  /* ScrollView tab dibuat selebar layar agar bisa digeser ke samping */
  tabScroll: {
    width: '100%',
    flexGrow: 0,
    flexShrink: 0,
  },
  mobileContent: {
    flex: 1,
    width: '100%',
    minWidth: 0,
  },
  tabHeaderContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingRight: 20,
    paddingVertical: 10,
    gap: 8,
  },
  navTab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  activeNavTab: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  navTabText: {
    fontSize: fontSize.xs,
    fontWeight: '600',
    color: colors.muted,
  },
  activeNavText: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  tabBadge: {
    marginLeft: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
    backgroundColor: colors.danger,
  },
  tabBadgeActive: {
    backgroundColor: colors.danger,
  },
  tabBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  tabBadgeTextActive: {
    color: '#FFFFFF',
  },
  noOfficeWarningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    backgroundColor: '#FFFBEB',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
    marginBottom: 16,
  },
  noOfficeWarningTitle: {
    fontSize: fontSize.sm,
    fontWeight: '700',
    color: '#92400E',
    marginBottom: 2,
  },
  noOfficeWarningSub: {
    fontSize: fontSize.xs,
    color: '#B45309',
    lineHeight: 16,
  },
  scroll: {
    padding: 16,
    paddingBottom: 85,
  },
  /* Lebar konten dashboard web — di browser dibatasi biar rapi */
  scrollWide: {
    maxWidth: 1024,
    width: '100%',
    alignSelf: 'center',
  },
  /* Layout web */
  webLayout: {
    flex: 1,
    flexDirection: 'row',
  },
  sidebar: {
    width: 250,
    backgroundColor: colors.surface,
    borderRightWidth: 2,
    borderRightColor: colors.border,
    padding: 16,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    paddingHorizontal: 4,
  },
  brandIcon: {
    width: 36,
    height: 36,
    marginRight: 10,
  },
  brandTitle: {
    fontSize: fontSize.sm,
    fontWeight: '700',
    color: colors.ink,
  },
  brandSub: {
    fontSize: 11,
    color: colors.primary,
    fontWeight: '700',
  },
  sideNav: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    marginBottom: 4,
  },
  sideNavActive: {
    backgroundColor: colors.primarySoft,
  },
  sideNavText: {
    flex: 1,
    fontSize: fontSize.sm,
    fontWeight: '600',
    color: colors.muted,
  },
  sideNavTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  countBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: radius.sm,
    backgroundColor: colors.secondary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  countText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  sideLogout: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sideLogoutText: {
    fontSize: fontSize.sm,
    fontWeight: '700',
    color: colors.danger,
  },
  mainCol: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
  },
  webTopbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: 24,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pageTitle: {
    fontSize: fontSize.xl,
    fontWeight: '700',
    color: colors.ink,
  },
  pageSub: {
    fontSize: fontSize.sm,
    color: colors.muted,
    marginTop: 2,
    fontWeight: '600',
  },
  adminChip: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  adminAvatar: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1.5,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  adminAvatarText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  adminName: {
    fontSize: fontSize.sm,
    fontWeight: '700',
    color: colors.ink,
  },
  adminDept: {
    fontSize: fontSize.xs,
    color: colors.muted,
    fontWeight: '600',
  },
  statusBanner: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 14,
  },
  statusBannerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  statusLiveWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusLiveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: colors.primary,
    marginRight: 6,
  },
  statusLiveText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: colors.primary,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  syncText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.muted,
  },
  statusTitle: {
    fontSize: fontSize.md,
    fontWeight: '700',
    color: colors.ink,
  },
  statusDate: {
    fontSize: fontSize.xs,
    color: colors.muted,
    marginTop: 2,
  },
  kpiContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  kpiCard: {
    // HP: grid 2 kolom supaya kartu tidak memanjang ke bawah
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 0,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  kpiCardWide: {
    flex: 1,
    minWidth: 200,
  },
  kpiContent: {
    padding: 14,
  },
  kpiLeft: {
    flex: 1,
    minWidth: 0,
    marginRight: 6,
  },
  kpiTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  kpiLabel: {
    fontSize: fontSize.xs,
    color: colors.muted,
    fontWeight: '600',
  },
  kpiValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 4,
    gap: 6,
  },
  kpiNumber: {
    fontSize: fontSize.xl,
    fontWeight: '800',
    color: colors.ink,
  },
  kpiSub: {
    fontSize: fontSize.xs,
    color: colors.muted,
    fontWeight: '500',
  },
  kpiBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  kpiBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  kpiTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surfaceSoft,
    overflow: 'hidden',
  },
  kpiBar: {
    height: '100%',
    borderRadius: 3,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  statCard: {
    width: '48.5%',
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: radius.md,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statNumber: {
    fontSize: fontSize.xl,
    fontWeight: '700',
    color: colors.ink,
  },
  statLabel: {
    fontSize: fontSize.xs,
    color: colors.muted,
    marginTop: 2,
    fontWeight: '600',
  },
  allPresentBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.successSoft,
    padding: 10,
    borderRadius: radius.sm,
  },
  allPresentText: {
    fontSize: fontSize.xs,
    fontWeight: '600',
    color: colors.successInk,
    marginLeft: 6,
  },
  unabsentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  unabsentLeft: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  unabsentAvatar: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: colors.surfaceSoft,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  unabsentAvatarText: {
    color: colors.ink,
    fontWeight: '700',
    fontSize: fontSize.xs,
  },
  unabsentName: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.ink,
  },
  unabsentDept: {
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  floatingLogoutBtn: {
    position: 'absolute',
    bottom: 22,
    right: 20,
    width: 48,
    height: 48,
    borderRadius: radius.lg,
    backgroundColor: '#DC2626',
    borderWidth: 1,
    borderColor: '#B91C1C',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
  },
  branchCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 12,
  },
  branchHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  branchName: {
    fontSize: fontSize.md,
    fontWeight: '800',
    color: colors.ink,
  },
  branchAdminText: {
    fontSize: fontSize.xs,
    color: colors.muted,
    marginTop: 2,
  },
  branchStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceSoft,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 12,
  },
  branchStatItem: {
    alignItems: 'center',
  },
  branchStatLabel: {
    fontSize: 10,
    color: colors.muted,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  branchStatVal: {
    fontSize: fontSize.sm,
    fontWeight: '800',
    color: colors.ink,
    marginTop: 2,
  },
  branchManageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    marginTop: 10,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
  },
  branchManageBtnText: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  muted: {
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  auditRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  auditIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  auditActor: {
    fontSize: fontSize.xs,
    fontWeight: '700',
    color: colors.ink,
  },
  auditTime: {
    fontSize: 10,
    color: colors.muted,
  },
  auditDesc: {
    fontSize: fontSize.xs,
    color: colors.ink,
    marginTop: 2,
    lineHeight: 18,
  },
  auditCompany: {
    fontSize: 10,
    color: colors.primaryDark,
    fontWeight: '600',
    marginTop: 2,
  },
});
