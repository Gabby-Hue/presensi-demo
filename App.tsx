import './src/utils/alertPolyfill';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AttendanceRecord,
  AttendanceType,
  OfficeSettings,
  SessionType,
  UserProfile,
} from './src/types/attendance';
import { AttendanceService } from './src/services/attendanceService';
import { disablePush } from './src/services/notificationService';
import { initFeedback } from './src/services/feedbackService';
import { todayWIB } from './src/utils/dates';
import { supabase } from './src/lib/supabase';
import { checkConnection, useOnline } from './src/lib/connection';
import { resetNav, useBack } from './src/utils/nav';
import { INITIAL_OFFICE_SETTINGS } from './src/services/mockData';
import { Header } from './src/components/ui/Header';
import { Text } from './src/components/ui/Text';
import { colors, fontSize, spacing } from './src/theme';
import { useLang } from './src/i18n';
import { LoginScreen } from './src/components/auth/LoginScreen';
import { AdminDashboard } from './src/components/admin/AdminDashboard';
import { AttendanceHub } from './src/components/user/AttendanceHub';
import { ProfileScreen } from './src/components/user/ProfileScreen';

function AppContent() {
  useLang(); // gambar ulang semua layar saat bahasa diganti
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [officeSettings, setOfficeSettings] = useState<OfficeSettings | null>(null);
  const [officeList, setOfficeList] = useState<OfficeSettings[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [todayAttendances, setTodayAttendances] = useState<AttendanceRecord[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<AttendanceRecord[]>([]);
  const [userHistory, setUserHistory] = useState<AttendanceRecord[]>([]);
  const [userTodayStatus, setUserTodayStatus] = useState<AttendanceRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false); // data pertama akun ini selesai dimuat
  const [showProfilePage, setShowProfilePage] = useState(false);
  useBack(showProfilePage, () => setShowProfilePage(false));
  useOnline(() => {
    if (!currentUser) {
      if (loading) void checkCurrentSession();
    } else if (isAdminRole(currentUser.role)) void loadDataForRole();
    else void reloadEmployee();
  });
  const { width } = useWindowDimensions();
  const isAdminRole = (r?: string) => r === 'admin' || r === 'superadmin';
  // Di dashboard web admin sudah ada sidebar + topbar sendiri — header aplikasi disembunyikan
  const hideHeaderForWideAdmin =
    !!currentUser && isAdminRole(currentUser.role) && Platform.OS === 'web' && width >= 768;
  // Sembunyikan header global di admin web (karena sudah ada sidebar) dan di karyawan mobile (karena sudah punya welcome card sendiri)
  const hideGlobalHeader =
    hideHeaderForWideAdmin || (!!currentUser && !isAdminRole(currentUser.role));

  // Restore sesi login tersimpan (Supabase Auth) saat aplikasi dibuka
  useEffect(() => {
    checkCurrentSession();
    void initFeedback();

    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      // Login diselesaikan LoginScreen; kalau diproses di sini, pesan "akun terkunci di perangkat lain" hilang.
      if (event === 'SIGNED_IN') return;
      if (session?.user) {
        const profile = await AttendanceService.getCurrentProfile(session.user.id);
        // null = gagal dimuat (sinyal putus), jangan lempar ke layar login
        setCurrentUser((cur) => profile ?? cur);
      } else if (event === 'SIGNED_OUT') {
        resetNav();
        setCurrentUser(null);
      }
    });

    return () => {
      authListener.subscription.unsubscribe();
    };
  }, []);

  // Reload data whenever currentUser changes
  useEffect(() => {
    if (currentUser) {
      loadDataForRole().finally(() => setReady(true));
    } else setReady(false);
  }, [currentUser]);

  const checkCurrentSession = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.getSession();
      const profile = data.session?.user ? await AttendanceService.getCurrentProfile(data.session.user.id) : null;
      // Masih login tapi tidak ada sinyal: tunggu tersambung lagi (useOnline), jangan minta login ulang.
      if (!profile && (data.session || error) && !(await checkConnection())) return;
      setCurrentUser(profile);
    } catch {}
    setLoading(false);
  };

  const handleLoginSuccess = async (user?: UserProfile) => {
    if (user) {
      setCurrentUser(user);
    } else {
      await checkCurrentSession();
    }
  };

  const getAdminCompanyId = (user: UserProfile | null) => {
    if (!user) return undefined;
    if (user.role === 'superadmin') return undefined; // superadmin melihat pusat/semua
    return user.companyId || undefined;
  };

  const loadDataForRole = async () => {
    const compId = getAdminCompanyId(currentUser);
    let offices = await AttendanceService.getOfficeList(compId);
    // Daftar akun selalu memuat admin sendiri; kosong berarti gagal dimuat, jadi data di layar dibiarkan.
    const users = isAdminRole(currentUser?.role) ? await AttendanceService.getAllUsers(compId) : [];
    if (isAdminRole(currentUser?.role) && users.length === 0) return;
    if (offices.length === 0 && !isAdminRole(currentUser?.role)) {
      offices = [INITIAL_OFFICE_SETTINGS];
    }
    setOfficeList(offices);
    setOfficeSettings(offices[0] || null);

    if (currentUser) {
      const history = await AttendanceService.getUserAttendances(currentUser.id);
      const todayStr = todayWIB();
      const today = history.find((r) => (r.date || '').slice(0, 10) === todayStr && r.sessionType !== 'izin_sakit') || null;
      setUserHistory(history);
      setUserTodayStatus(today);

      if (isAdminRole(currentUser.role)) {
        const attendances = await AttendanceService.getTodayAttendances(compId);
        const pending = await AttendanceService.getPendingApprovals(compId);
        setAllUsers(users);
        setTodayAttendances(attendances);
        setPendingApprovals(pending);
      }
    }
  };

  // Profil baru memicu loadDataForRole lewat efek di atas. Saat offline data di layar dibiarkan, tidak dikosongkan.
  const reloadEmployee = async () => {
    if (!currentUser) return false;
    const profile = await AttendanceService.getCurrentProfile(currentUser.id);
    if (!profile) return false;
    setCurrentUser((cur) => (cur?.id === profile.id ? profile : cur));
    return true;
  };

  const handleRefreshOffices = async () => {
    const compId = getAdminCompanyId(currentUser);
    const offices = await AttendanceService.getOfficeList(compId);
    setOfficeList(offices);
    if (offices.length > 0) setOfficeSettings({ ...offices[0] });
    else setOfficeSettings(null);
  };

  useEffect(() => {
    if (!currentUser || !isAdminRole(currentUser.role)) return;
    const refreshAdminData = async () => {
      try {
        const compId = getAdminCompanyId(currentUser);
        const [offices, users, attendances, pending] = await Promise.all([
          AttendanceService.getOfficeList(compId),
          AttendanceService.getAllUsers(compId),
          AttendanceService.getTodayAttendances(compId),
          AttendanceService.getPendingApprovals(compId),
        ]);
        if (users.length === 0) return; // gagal dimuat
        setOfficeList(offices);
        if (offices.length > 0) setOfficeSettings({ ...offices[0] });
        else setOfficeSettings(null);
        setAllUsers(users);
        setTodayAttendances(attendances);
        setPendingApprovals(pending);
      } catch (e) {
        console.warn('[AdminRefresh] Gagal memperbarui data berkala:', e);
      }
    };
    const timer = setInterval(refreshAdminData, 10000);
    return () => clearInterval(timer);
  }, [currentUser?.id, currentUser?.role, currentUser?.companyId]);

  const handleLogout = async () => {
    setLoading(true);
    // HP bisa dipakai bergantian: jangan kirim notif akun ini ke perangkat setelah keluar.
    await disablePush().catch(() => {});
    await AttendanceService.signOut();
    resetNav();
    setCurrentUser(null);
    setShowProfilePage(false);
    setLoading(false);
  };

  const handleUpdateOfficeSettings = async (newSettings: Partial<OfficeSettings>) => {
    await AttendanceService.updateOfficeSettings(newSettings);
    const fresh = await AttendanceService.getOfficeSettings();
    setOfficeSettings(fresh ? { ...fresh } : null);
  };

  const handleUserClockIn = async (data: {
    type: AttendanceType;
    sessionType: SessionType;
    latitude?: number;
    longitude?: number;
    distanceMeters?: number;
    officeName?: string;
    officeColor?: string;
    reason?: string;
    startDate?: string;
    endDate?: string;
    photoUrl?: string;
    documentUrl?: string;
    workDate?: string;
    face?: number[];
  }) => {
    if (!currentUser) return;

    await AttendanceService.submitAttendance({
      user: currentUser,
      ...data,
    });

    await loadDataForRole();
  };

  // Karyawan: tanpa ini beranda sempat bilang "belum absen" sebelum datanya datang. Admin memuat di dalam dashboard.
  if (loading || (currentUser && !isAdminRole(currentUser.role) && !ready)) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  // If not logged in, render real LoginScreen
  if (!currentUser) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  // If viewing User Profile screen (contoh.jpeg)
  if (showProfilePage) {
    return (
      <ProfileScreen
        user={currentUser}
        onBack={() => setShowProfilePage(false)}
        onLogout={handleLogout}
        onUpdateUser={(updated) => setCurrentUser(updated)}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

        {/* Header (disembunyikan di dashboard web admin dan karyawan mobile) */}
        {!hideGlobalHeader && (
          <Header
            user={currentUser}
            onPressProfile={() => setShowProfilePage(true)}
          />
        )}

        {/* Main View */}
        <View style={styles.content}>
          {isAdminRole(currentUser.role) ? (
            <AdminDashboard
              currentAdmin={currentUser}
              users={allUsers}
              todayAttendances={todayAttendances}
              pendingApprovals={pendingApprovals}
              officeSettings={officeSettings || {
                id: '1',
                officeName: 'Kantor Utama',
                latitude: -7.23707,
                longitude: 112.6346,
                radiusMeters: 150,
                color: colors.primary,
                updatedAt: new Date().toISOString(),
              }}
              officeList={officeList}
              onUpdateOfficeSettings={handleUpdateOfficeSettings}
              onRefreshOffices={handleRefreshOffices}
              onRefreshUsers={loadDataForRole}
              onLogout={handleLogout}
              onPressProfile={() => setShowProfilePage(true)}
            />
          ) : (
            <AttendanceHub
              user={currentUser}
              officeSettings={officeSettings || {
                id: '1',
                officeName: 'Kantor Utama',
                latitude: -7.23707,
                longitude: 112.6346,
                radiusMeters: 150,
                color: colors.primary,
                updatedAt: new Date().toISOString(),
              }}
              officeList={officeList}
              userTodayStatus={userTodayStatus}
              userHistory={userHistory}
              onClockIn={handleUserClockIn}
              onLogout={handleLogout}
              onUpdateUser={(updated) => setCurrentUser(updated)}
              onRefreshData={loadDataForRole}
              onReload={reloadEmployee}
            />
          )}
      </View>
    </SafeAreaView>
  );
}

function OfflineBar() {
  const { top } = useSafeAreaInsets();
  useLang();
  if (useOnline()) return null;
  return (
    <View style={[styles.offline, { paddingTop: top + spacing.xs }]} accessibilityRole="alert">
      <Text style={styles.offlineText}>Tidak ada koneksi. Absen dan perubahan belum bisa disimpan.</Text>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      {/* Android edge-to-edge tidak lagi mengecilkan layar saat keyboard muncul; padding ini berlaku untuk semua layar. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <OfflineBar />
        <AppContent />
      </KeyboardAvoidingView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
    backgroundColor: colors.background,
  },
  offline: { backgroundColor: colors.warningSoft, paddingHorizontal: spacing.md, paddingBottom: spacing.xs },
  offlineText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, textAlign: 'center' },
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
