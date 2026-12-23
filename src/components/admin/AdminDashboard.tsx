import { brandOf } from '../../utils/brand';
import { useTab } from '../../utils/nav';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text } from '../ui/Text';
import { AttendanceService } from '../../services/attendanceService';
import { AttendanceRecord, AuditLog, Company, OfficeSettings, ShiftSwap, UserProfile } from '../../types/attendance';
import { Avatar } from '../ui/Avatar';
import { Card } from '../ui/Card';
import { Modal } from '../ui/Modal';
import { DaySummary, ShareBar } from './DaySummary';
import { GeofenceSettings } from './GeofenceSettings';
import { AttendanceFeed } from './AttendanceFeed';
import { LeaveDetailModal } from './LeaveDetailModal';
import { AdminEmployeeManager } from './AdminEmployeeManager';
import { AdminDepartmentManager } from './AdminDepartmentManager';
import { AdminCompanyManager } from './AdminCompanyManager';
import { AdminBillingOverview, AdminInvoiceList } from './AdminBilling';
import { AdminLoginLog } from './AdminLoginLog';
import { activeStatus } from '../../services/billingService';
import { AdminEmployeeRecap } from './AdminEmployeeRecap';
import { AdminApprovalQueue } from './AdminApprovalQueue';
import { AdminDepartmentReport } from './AdminDepartmentReport';
import { AdminShiftManager } from './AdminShiftManager';
import { AdminPayroll } from './AdminPayroll';
import { NotificationBell } from '../ui/NotificationBell';
import { PushPrompt } from '../ui/PushPrompt';
import { AdminSwapApprovals } from './AdminSwapApprovals';
import { AdminInsights } from './AdminInsights';
import { SetupGuide, useSetup } from './SetupGuide';
import { useLeaveBalance } from './useLeaveBalance';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { succeed, fail, select, tap } from '../../services/feedbackService';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius, spacing } from '../../theme';
import { todayWIB } from '../../utils/dates';
import { clockWIB } from '../../utils/rail';
import { OFF, shiftIdFor, swapOverrides } from '../../utils/shifts';
import { t } from '../../i18n';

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

type TabKey = 'overview' | 'invoices' | 'admins' | 'companies' | 'monitoring' | 'charts' | 'report' | 'geofence' | 'departments' | 'employees' | 'shifts' | 'payroll' | 'approval' | 'logins';

const TABS: Array<{
  key: TabKey;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  superOnly?: boolean;
  branchOnly?: boolean;
  /** Judul kelompok di menu admin PT. Tab sekelompok ditulis berurutan. */
  group?: string;
}> = [
  { key: 'overview', label: 'Ringkasan', icon: 'pie-chart', superOnly: true },
  { key: 'companies', label: 'Kelola PT dan Paket', icon: 'briefcase', superOnly: true },
  { key: 'invoices', label: 'Tagihan', icon: 'credit-card', superOnly: true },
  { key: 'admins', label: 'Kelola Akun', icon: 'user-check', superOnly: true },
  { key: 'monitoring', label: 'Hari ini', icon: 'home', group: 'Harian' },
  { key: 'approval', label: 'Persetujuan', icon: 'inbox', branchOnly: true, group: 'Harian' },
  { key: 'employees', label: 'Karyawan', icon: 'users', branchOnly: true, group: 'Karyawan' },
  { key: 'departments', label: 'Departemen', icon: 'grid', branchOnly: true, group: 'Karyawan' },
  { key: 'shifts', label: 'Shift', icon: 'clock', branchOnly: true, group: 'Karyawan' },
  { key: 'report', label: 'Laporan', icon: 'file-text', branchOnly: true, group: 'Laporan' },
  { key: 'charts', label: 'Grafik', icon: 'bar-chart-2', group: 'Laporan' },
  // Build sandbox tanpa payroll
  ...(process.env.EXPO_PUBLIC_SANDBOX ? [] : [{ key: 'payroll' as const, label: 'Gaji', icon: 'credit-card' as const, branchOnly: true, group: 'Laporan' }]),
  { key: 'geofence', label: 'Lokasi kantor', icon: 'map-pin', branchOnly: true, group: 'Pengaturan' },
  { key: 'logins', label: 'Log login', icon: 'log-in', group: 'Pengaturan' },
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
  // Superadmin HANYA melihat menu PT & Admin dan Monitoring Cabang (Pusat)
  // Admin Branch HANYA melihat menu operasional cabang
  const visibleTabs = TABS.filter((t) => {
    // Gaji adalah add-on per PT
    if (t.key === 'payroll' && !currentAdmin.companyAddons?.includes('payroll')) return false;
    if (isSuper) {
      return !!t.superOnly || t.key === 'logins';
    } else {
      return !t.superOnly;
    }
  });
  const [activeTab, setActiveTab] = useTab<TabKey>(isSuper ? 'overview' : 'monitoring', visibleTabs.map((t) => t.key));
  // Daftar karyawan selalu memuat admin sendiri, jadi terisi berarti data sudah termuat.
  const loaded = users.length > 0;
  const setup = useSetup(loaded && !isSuper, currentAdmin.companyId, users, officeList);
  const setupLeft = setup ? Object.values(setup).filter((d) => !d).length : 0;
  const [companiesList, setCompaniesList] = useState<Company[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  // Pengingat bayar untuk admin PT: mulai 7 hari sebelum masa aktif habis.
  const [activeUntil, setActiveUntil] = useState<string | null>(null);
  useEffect(() => {
    if (!isSuper && currentAdmin.companyId) AttendanceService.getMyActiveUntil(currentAdmin.companyId).then(setActiveUntil);
  }, [isSuper, currentAdmin.companyId]);
  const billing = activeUntil ? activeStatus(activeUntil) : null;
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
  const [recapEmployee, setRecapEmployee] = useState<UserProfile | null>(null);
  const leaveText = useLeaveBalance(
    !isSuper && (activeTab === 'employees' || activeTab === 'approval' || !!selectedRecord || !!recapEmployee),
    currentAdmin.companyId,
    users,
    pendingApprovals.map((r) => r.id).join() + (selectedRecord?.id ?? '')
  );
  const [reviewing, setReviewing] = useState(false);
  const [showLogoutDialog, setShowLogoutDialog] = useState(false);
  const { width } = useWindowDimensions();
  const isWide = width >= 768;

  const [showMenu, setShowMenu] = useState(false);

  const openTab = (key: TabKey) => {
    select();
    setShowMenu(false);
    setActiveTab(key);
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
  // PT baru: cukup panduannya, tanpa grafik dan daftar kosong
  const emptyPt = setupLeft > 0 && totalEmployees === 0;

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

  const handleApproveMany = async (ids: string[]) => {
    setReviewing(true);
    const res = await AttendanceService.reviewApproval(ids, 'approved', currentAdmin.id);
    setReviewing(false);
    if (res.success) succeed();
    else {
      fail();
      Alert.alert('Gagal', res.message);
    }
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

  const todayLabel = new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const PAGE_META: Record<TabKey, { title: string; sub: string }> = {
    overview: { title: 'Ringkasan pelanggan', sub: 'Pendapatan, tagihan, dan PT yang perlu ditindaklanjuti.' },
    companies: { title: 'Kelola PT dan Paket', sub: 'Paket, masa aktif, tagihan, logo, dan kontak tiap PT.' },
    invoices: { title: 'Tagihan', sub: 'Semua tagihan pelanggan.' },
    admins: { title: 'Kelola Akun', sub: 'Akun admin tiap PT.' },
    monitoring: { title: isSuper ? 'Semua cabang hari ini' : 'Kehadiran hari ini', sub: todayLabel },
    charts: { title: 'Grafik', sub: isSuper ? 'Bandingkan PT, departemen, dan waktu.' : 'Bandingkan hari, bulan, dan departemen.' },
    report: { title: 'Laporan', sub: 'Lihat atau unduh kehadiran dan kegiatan karyawan.' },
    geofence: { title: 'Lokasi kantor', sub: 'Titik kantor, jarak absen, dan jam kerja.' },
    departments: { title: 'Departemen', sub: 'Tambah, ubah nama, atau pindahkan karyawan antar departemen.' },
    employees: { title: 'Karyawan', sub: 'Akun dan perangkat karyawan.' },
    shifts: { title: 'Shift', sub: 'Jam shift dan jadwal mingguan karyawan.' },
    payroll: { title: 'Gaji', sub: 'Dihitung dari presensi, lalu difinalkan sebagai slip gaji.' },
    logins: { title: 'Log login', sub: isSuper ? 'Kapan admin tiap PT terakhir masuk.' : 'Kapan admin dan karyawan PT Anda masuk.' },
    approval: { title: 'Persetujuan', sub: 'Pengajuan karyawan yang menunggu keputusan Anda.' },
  };

  const tabContent = !loaded ? (
    <View style={styles.loading} accessibilityLiveRegion="polite">
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.muted}>Memuat data...</Text>
    </View>
  ) : (
    <>
      {!isSuper && activeTab === 'monitoring' && <PushPrompt userId={currentAdmin.id} />}
      {billing && (billing.tone === 'warn' || billing.tone === 'bad') && (
        <View style={[styles.notice, billing.tone === 'bad' && { backgroundColor: colors.dangerSoft }]} accessibilityRole="alert">
          <Feather name="credit-card" size={20} color={billing.tone === 'bad' ? colors.dangerInk : colors.warningInk} />
          <View style={{ flex: 1 }}>
            <Text style={styles.noticeTitle}>{billing.tone === 'bad' ? 'PT dikunci karena belum bayar' : 'Masa aktif hampir habis'}</Text>
            <Text style={styles.noticeText}>
              {billing.text}. {billing.tone === 'bad' ? 'Data masih bisa dilihat, tapi absen dan perubahan ditolak sampai tagihan dibayar.' : 'Hubungi PresensiPro untuk perpanjangan supaya absen karyawan tidak terhenti.'}
            </Text>
          </View>
        </View>
      )}
      {setupLeft > 0 && ['geofence', 'departments', 'employees'].includes(activeTab) && (
        <TouchableOpacity onPress={() => openTab('monitoring')} style={[styles.textBtn, styles.guideLink]} accessibilityRole="button">
          <Feather name="arrow-left" size={18} color={colors.primaryDark} />
          <Text style={styles.textBtnLabel}>Kembali ke langkah awal, {setupLeft} belum selesai</Text>
        </TouchableOpacity>
      )}
      {setup && setupLeft > 0 && activeTab === 'monitoring' && <SetupGuide done={setup} onOpen={openTab} />}
      {hasNoOffices && !(setup && activeTab === 'monitoring') && (
        <View style={styles.notice} accessibilityRole="alert">
          <Feather name="alert-triangle" size={20} color={colors.warningInk} />
          <View style={{ flex: 1 }}>
            <Text style={styles.noticeTitle}>Lokasi kantor belum diatur</Text>
            <Text style={styles.noticeText}>Isi titik kantor dan jam kerja di menu Lokasi kantor supaya karyawan bisa absen.</Text>
          </View>
        </View>
      )}

      {activeTab === 'monitoring' && !emptyPt && (
        <DaySummary
          present={presentCount}
          leave={izinSakitCount}
          absent={unabsentCount}
          off={offCount}
          total={totalEmployees}
          percent={presentPct}
        />
      )}

      {/* 1. HARI INI: SUPERADMIN */}
      {activeTab === 'monitoring' && isSuper && (
        <>
          <Card
            title="Kehadiran per PT"
            subtitle={`${companiesList.length} PT, ${users.filter((u) => u.role === 'admin').length} admin, ${totalEmployees} karyawan.`}
            action={
              <TouchableOpacity onPress={() => openTab('companies')} style={styles.textBtn} accessibilityRole="button">
                <Text style={styles.textBtnLabel}>Kelola PT dan admin</Text>
              </TouchableOpacity>
            }
          >
            {companiesList.length === 0 ? (
              <Text style={styles.muted}>Belum ada PT. Tambahkan lewat menu PT dan admin.</Text>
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
                const bAbsent = bTotal - bPresent - bIzin - bOff;

                return (
                  <View key={comp.id} style={[styles.branch, isWide && styles.branchWide]}>
                    <View style={isWide ? { width: 260 } : undefined}>
                      <Text style={styles.rowTitle}>{comp.name}</Text>
                      <Text style={styles.muted}>{bAdmins.length ? `Admin: ${bAdmins.map((a) => a.fullName).join(', ')}` : 'Belum ada admin'}</Text>
                    </View>
                    <View style={[{ gap: 6 }, isWide && { flex: 1 }]}>
                      <ShareBar present={bPresent} leave={bIzin} absent={bAbsent} off={bOff} />
                      <Text style={styles.muted}>
                        {bTotal === 0 ? 'Belum ada karyawan' : `${bPresent} dari ${bTotal} hadir, ${bIzin} izin atau sakit, ${bAbsent} belum absen`}
                      </Text>
                    </View>
                  </View>
                );
              })
            )}
          </Card>

          <Card title="Aktivitas admin" subtitle="Catatan terbaru: masuk aplikasi, keputusan izin, dan reset perangkat.">
            {auditLogs.length === 0 ? (
              <Text style={styles.muted}>Belum ada aktivitas tercatat.</Text>
            ) : (
              auditLogs.map((log) => {
                const at = new Date(log.createdAt);
                return (
                  <View key={log.id} style={styles.logRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowTitle}>{log.description || log.action}</Text>
                      <Text style={styles.muted}>{log.userName}, {log.companyName || 'Pusat'}</Text>
                    </View>
                    <Text style={styles.logTime}>
                      {at.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}, {clockWIB(log.createdAt)}
                    </Text>
                  </View>
                );
              })
            )}
          </Card>
        </>
      )}

      {/* 1B. HARI INI: ADMIN CABANG */}
      {activeTab === 'monitoring' && !isSuper && !emptyPt && (
        <>
          <AttendanceFeed
            attendances={todayAttendances}
            employees={employees}
            offIds={unabsentOffIds}
            offices={officeList}
            onSelectRecord={(rec) => setSelectedRecord(rec)}
            onSelectEmployee={(emp) => {
              select();
              setRecapEmployee(emp);
            }}
          />
        </>
      )}

      {activeTab === 'charts' && (
        <AdminInsights currentAdmin={currentAdmin} users={users} offices={officeList} companies={isSuper ? companiesList : undefined} />
      )}

      {/* 2. TAB REKAP LAPORAN (HANYA ADMIN CABANG) */}
      {activeTab === 'report' && !isSuper && (
        <AdminDepartmentReport
          users={users}
          offices={officeList}
          companyId={currentAdmin.companyId || undefined}
          onSelectEmployee={(u) => {
            select();
            setRecapEmployee(u);
          }}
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
          leaveText={leaveText}
        />
      )}

      {/* 5. TAB PERSETUJUAN IZIN (HANYA ADMIN CABANG) */}
      {activeTab === 'approval' && !isSuper && (
        <>
          <AdminApprovalQueue
            requests={pendingApprovals}
            leaveText={leaveText}
            users={users}
            onApproveMany={handleApproveMany}
            processing={reviewing}
            onSelect={(rec) => setSelectedRecord(rec)}
          />
          <AdminSwapApprovals currentAdmin={currentAdmin} users={users} />
        </>
      )}

      {/* 6. TAB PT & ADMIN CABANG (HANYA SUPERADMIN) */}
      {activeTab === 'overview' && isSuper && <AdminBillingOverview onOpen={openTab} />}
      {activeTab === 'invoices' && isSuper && <AdminInvoiceList />}
      {activeTab === 'logins' && <AdminLoginLog isSuper={isSuper} />}
      {(activeTab === 'companies' || activeTab === 'admins') && isSuper && (
        <AdminCompanyManager
          key={activeTab}
          section={activeTab}
          currentAdmin={currentAdmin}
          users={users}
          onChanged={onRefreshUsers}
        />
      )}
    </>
  );

  const pageMeta = PAGE_META[activeTab];
  const pageHead = (
    <View style={styles.headRow}>
      <View style={styles.pageHead}>
        <Text style={styles.pageTitle} accessibilityRole="header">{pageMeta.title}</Text>
        <Text style={styles.pageSub}>{pageMeta.sub}</Text>
      </View>
      {/* Admin cabang: lonceng hanya di Hari ini */}
      {(isSuper || activeTab === 'monitoring') && <NotificationBell userId={currentAdmin.id} onOpen={onRefreshUsers} />}
    </View>
  );
  const pendingCount = (key: TabKey) => (key === 'approval' ? pendingApprovals.length : 0);
  const barTabs = isSuper ? visibleTabs.slice(0, 4) : visibleTabs.filter((t) => ['monitoring', 'approval', 'employees', 'report'].includes(t.key));
  const menuTabs = visibleTabs.filter((t) => !barTabs.includes(t));
  const menuColor = menuTabs.some((t) => t.key === activeTab) ? colors.primary : colors.muted;

  const navRow = (tab: (typeof TABS)[number]) => {
    const active = activeTab === tab.key;
    const count = pendingCount(tab.key);
    return (
      <TouchableOpacity
        key={tab.key}
        activeOpacity={0.8}
        onPress={() => openTab(tab.key)}
        style={[styles.sideNav, active && styles.sideNavActive]}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
      >
        <Feather name={tab.icon} size={20} color={active ? colors.surface : colors.muted} />
        <Text style={[styles.sideNavText, active && styles.sideNavTextActive]}>{tab.label}</Text>
        {count > 0 && <Text style={[styles.sideNavText, styles.count, active && styles.sideNavTextActive]}>{count}</Text>}
      </TouchableOpacity>
    );
  };

  // Menu admin pusat cukup pendek, tanpa judul kelompok
  const navList = (tabs: typeof TABS) =>
    tabs.map((tab, i) => (
      <React.Fragment key={tab.key}>
        {!isSuper && tab.group !== tabs[i - 1]?.group && <Text style={[styles.navGroup, i === 0 && { marginTop: 0 }]}>{tab.group}</Text>}
        {navRow(tab)}
      </React.Fragment>
    ));

  return (
    <View style={styles.container}>
      {isWide ? (
        /* Layar lebar: menu samping + isi */
        <View style={styles.webLayout}>
          <View style={styles.sidebar}>
            <View style={styles.brandRow}>
              <Image source={brandOf(isSuper ? null : currentAdmin).source} style={styles.brandIcon} resizeMode="contain" />
              <Text style={styles.brandTitle} numberOfLines={1}>{brandOf(isSuper ? null : currentAdmin).name}</Text>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>{navList(visibleTabs)}</ScrollView>
            <TouchableOpacity activeOpacity={0.7} onPress={onPressProfile} style={styles.account} accessibilityRole="button" accessibilityLabel={t('Buka profil')}>
              <Avatar name={currentAdmin.fullName} url={currentAdmin.avatarUrl} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.adminName} numberOfLines={1}>{currentAdmin.fullName}</Text>
                <Text style={styles.muted} numberOfLines={1}>{isSuper ? 'Admin pusat' : currentAdmin.companyName || 'Admin'}</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity activeOpacity={0.8} onPress={confirmLogout} style={styles.sideNav} accessibilityRole="button">
              <Feather name="log-out" size={20} color={colors.danger} />
              <Text style={[styles.sideNavText, { color: colors.danger }]}>Keluar</Text>
            </TouchableOpacity>
          </View>

          <ScrollView key={activeTab} style={styles.mainCol} contentContainerStyle={[styles.scroll, styles.scrollWide]}>
            {pageHead}
            {tabContent}
          </ScrollView>
        </View>
      ) : (
        /* HP: isi + bar bawah, sisanya di Menu */
        <>
          <ScrollView key={activeTab} style={styles.mobileContent} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
            {pageHead}
            {tabContent}
          </ScrollView>

          <View style={styles.bar} accessibilityRole="tablist">
            {barTabs.map((tab) => {
              const active = activeTab === tab.key;
              const count = pendingCount(tab.key);
              const color = active ? colors.primary : colors.muted;
              return (
                <TouchableOpacity
                  key={tab.key}
                  onPress={() => openTab(tab.key)}
                  style={styles.barTab}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={t(count ? `${tab.label}, ${count} menunggu` : tab.label)}
                >
                  <View style={styles.barIcon}>
                    <Feather name={tab.icon} size={22} color={color} />
                    {count > 0 && <Text style={styles.barCount}>{count}</Text>}
                  </View>
                  <Text style={[styles.barLabel, { color }, active && { fontWeight: '700' }]} numberOfLines={1}>{tab.key === 'companies' ? 'PT' : tab.label}</Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              onPress={() => {
                select();
                setShowMenu(true);
              }}
              style={styles.barTab}
              accessibilityRole="button"
            >
              <Feather name="menu" size={22} color={menuColor} />
              <Text style={[styles.barLabel, { color: menuColor }]}>Menu</Text>
            </TouchableOpacity>
          </View>

          <Modal visible={showMenu} onClose={() => setShowMenu(false)} title="Menu">
            {navList(menuTabs)}
            <TouchableOpacity
              onPress={() => {
                setShowMenu(false);
                confirmLogout();
              }}
              style={styles.sideNav}
              accessibilityRole="button"
            >
              <Feather name="log-out" size={20} color={colors.danger} />
              <Text style={[styles.sideNavText, { color: colors.danger }]}>Keluar</Text>
            </TouchableOpacity>
          </Modal>
        </>
      )}

      {/* Modal Detail */}
      <LeaveDetailModal
        visible={!!selectedRecord}
        onClose={() => setSelectedRecord(null)}
        record={selectedRecord}
        leaveText={leaveText}
        onApprove={(note) => handleReview('approved', note)}
        onReject={(note) => handleReview('rejected', note)}
        onCancelLeave={(note, full) => handleCancelLeave(note, full)}
        processing={reviewing}
      />

      {/* Rekap tanggalan per karyawan */}
      <AdminEmployeeRecap
        visible={!!recapEmployee}
        employee={recapEmployee}
        leaveText={leaveText}
        onClose={() => setRecapEmployee(null)}
      />

      {/* Pop-up Modal Konfirmasi Keluar */}
      <ConfirmDialog
        visible={showLogoutDialog}
        onClose={() => setShowLogoutDialog(false)}
        onConfirm={onLogout}
        title="Keluar dari akun?"
        message="Anda perlu memasukkan email dan kata sandi lagi untuk masuk."
        confirmText="Keluar"
        cancelText="Batal"
        icon="log-out"
        variant="danger"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  loading: { alignItems: 'center', gap: spacing.md, paddingVertical: 80 },
  container: { flex: 1, width: '100%', minWidth: 0, overflow: 'hidden', backgroundColor: colors.surfaceSoft },
  mobileContent: { flex: 1, width: '100%', minWidth: 0 },
  scroll: { padding: spacing.md, paddingBottom: spacing.xxl },
  scrollWide: { maxWidth: 1180, width: '100%', alignSelf: 'center', paddingHorizontal: 32, paddingTop: spacing.xxl },
  webLayout: { flex: 1, flexDirection: 'row' },
  mainCol: { flex: 1, minWidth: 0 },

  sidebar: { width: 232, backgroundColor: colors.surface, padding: spacing.sm, paddingTop: spacing.xl },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, marginBottom: spacing.xl },
  brandIcon: { width: 32, height: 32 },
  brandTitle: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  sideNav: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 12, borderRadius: radius.md, marginBottom: 2 },
  navGroup: { fontSize: fontSize.xs, color: colors.muted, paddingHorizontal: 12, marginTop: spacing.md, marginBottom: 4 },
  sideNavActive: { backgroundColor: colors.primary },
  sideNavText: { flex: 1, fontSize: fontSize.sm, fontWeight: '500', color: colors.ink },
  sideNavTextActive: { color: colors.surface, fontWeight: '600' },
  count: { flexGrow: 0, flexBasis: 'auto', fontWeight: '700', color: colors.warningInk, fontVariant: ['tabular-nums'] },
  account: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 12,
    marginTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  adminName: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },

  headRow: { flexDirection: 'row', alignItems: 'flex-start' },
  pageHead: { flexGrow: 1, flexShrink: 1, marginBottom: spacing.lg },
  pageTitle: { fontSize: fontSize.xxl, fontWeight: '600', color: colors.ink },
  pageSub: { fontSize: fontSize.sm, color: colors.muted, marginTop: 4, lineHeight: 22 },

  bar: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingBottom: 4 },
  barTab: { flex: 1, minWidth: 0, height: 62, alignItems: 'center', justifyContent: 'center', gap: 4 },
  barIcon: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  barCount: { fontSize: fontSize.sm, fontWeight: '700', color: colors.warningInk },
  barLabel: { fontSize: fontSize.xs, fontWeight: '500' },

  notice: { flexDirection: 'row', gap: 12, padding: spacing.md, backgroundColor: colors.warningSoft, borderRadius: radius.lg, marginBottom: spacing.lg },
  noticeTitle: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  noticeText: { fontSize: fontSize.sm, color: colors.ink, marginTop: 2, lineHeight: 22 },

  textBtn: { minHeight: 44, justifyContent: 'center' },
  guideLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: spacing.sm, marginBottom: spacing.sm },
  textBtnLabel: { fontSize: fontSize.sm, fontWeight: '600', color: colors.primaryDark },
  muted: { fontSize: fontSize.xs, color: colors.muted, lineHeight: 19 },
  rowTitle: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, marginBottom: 2 },
  branch: { gap: 10, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  branchWide: { flexDirection: 'row', alignItems: 'center', gap: spacing.xl },
  logRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
  logTime: { fontSize: fontSize.xs, color: colors.muted, fontVariant: ['tabular-nums'] },
});
