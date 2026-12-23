import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  AppState,
  Image,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import {
  AttendanceRecord,
  AttendanceType,
  OfficeSettings,
  SessionType,
  UserProfile,
  WorkShift,
  ShiftSwap,
} from '../../types/attendance';
import {
  calculateDistanceMeters,
  formatDistance,
  getCurrentLocation,
} from '../../services/locationService';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { MapView } from '../ui/MapView';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { DayRail } from '../ui/DayRail';
import { CameraModal } from './CameraModal';
import { LeaveRequestForm } from './LeaveRequestForm';
import { MonthAttendanceCalendar } from './MonthAttendanceCalendar';
import { ProfileScreen } from './ProfileScreen';
import { UserActivitiesScreen } from './UserActivitiesScreen';
import { BottomNavBar, UserTabKey } from '../ui/BottomNavBar';
import { StorageService } from '../../services/storageService';
import { AttendanceService } from '../../services/attendanceService';
import { resolveMediaUrl } from '../../lib/api';
import { succeed, fail, select } from '../../services/feedbackService';
import { isWeekendDateString, isAfterTimeOfDay } from '../../utils/dates';
import { resolveWorkDay, isOvernight, isLateForShift, isClockOutOpenForShift, swapOverrides } from '../../utils/shifts';
import { ShiftSwapPanel } from './ShiftSwapPanel';
import { NotificationBell } from '../ui/NotificationBell';
import { PushPrompt } from '../ui/PushPrompt';
import { LeaderboardButton, LeaderboardModal, useLeaderboard } from './Leaderboard';
import { addMinutes } from '../../utils/time';
import { clockWIB, zoneName } from '../../utils/rail';
import { shortDate } from '../../utils/period';
import { DEFAULT_LEAVE_QUOTA, leaveBalance, leaveDaysUsed, lateMinutes, scheduleFor } from '../../utils/payroll';
import { getHolidayName } from '../../utils/holidays';
import { duration } from '../../utils/monthDays';
import { printAttendanceSlip } from '../../services/printService';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, neoShadow, radius, spacing } from '../../theme';
import { t } from '../../i18n';
import { useBack, useTab } from '../../utils/nav';
import { PayslipList } from './PayslipList';
import { AppNotification } from '../../services/notificationService';

interface AttendanceHubProps {
  user: UserProfile;
  officeSettings: OfficeSettings;
  officeList: OfficeSettings[];
  userTodayStatus: AttendanceRecord | null;
  userHistory: AttendanceRecord[];
  onClockIn: (data: {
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
  }) => Promise<void>;
  onLogout: () => void;
  onUpdateUser?: (updated: UserProfile) => void;
  onRefreshData?: () => Promise<void>;
  onReload: () => Promise<boolean>;
}

// Awal minggu (Senin jam 00:00) untuk filter "Kehadiran Minggu Ini".
const getWeekStart = (): Date => {
  const d = new Date();
  const day = (d.getDay() + 6) % 7; // Senin = 0, Minggu = 6
  d.setDate(d.getDate() - day);
  d.setHours(0, 0, 0, 0);
  return d;
};

// Awal bulan berjalan untuk filter "Absensi Bulan Ini".
const getMonthStart = (): Date => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), 1, 0, 0, 0, 0);
};

const safeParseDate = (v?: any): Date | null => {
  if (!v) return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  const s = String(v).trim().replace(' ', 'T');
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
};

const formatLogDate = (iso?: string | null): string => {
  const d = safeParseDate(iso);
  if (!d) return '-';
  try {
    return d.toLocaleDateString('id-ID', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '-';
  }
};

const formatLogTime = (iso?: string | null): string => {
  const d = safeParseDate(iso);
  return d ? clockWIB(d.toISOString()) : '--:--';
};

const dateRange = (item: AttendanceRecord): string => {
  const start = (item.startDate || item.date).slice(0, 10);
  const end = (item.endDate || item.date).slice(0, 10);
  if (start === end) return shortDate(start);
  const from = start.slice(0, 4) === end.slice(0, 4) ? shortDate(start).slice(0, -5) : shortDate(start);
  return `${from} sampai ${shortDate(end)}`;
};

const plainReason = (reason: string): string => reason.replace(/\[(IZIN|LEMBUR|SAKIT)\]\s*/g, '');

type LeaveKind = 'izin' | 'sakit' | 'telat' | 'lembur';
const leaveKind = (item: AttendanceRecord): LeaveKind =>
  item.reason?.includes('[LEMBUR]')
    ? 'lembur'
    : item.reason?.includes('[TELAT')
    ? 'telat'
    : item.status === 'sakit' || item.reason?.includes('[SAKIT]')
    ? 'sakit'
    : 'izin';

const ApprovalStatusText: React.FC<{ item: AttendanceRecord }> = ({ item }) =>
  item.approvalStatus === 'approved' ? (
    <Badge type="hadir" label="Disetujui" />
  ) : item.approvalStatus === 'rejected' ? (
    <Badge type="izin" label="Ditolak" />
  ) : (
    <Badge type="menunggu" label="Menunggu" />
  );

const LOC_MAX_AGE = 2 * 60e3;

export const AttendanceHub: React.FC<AttendanceHubProps> = ({
  user,
  officeSettings,
  officeList,
  userTodayStatus,
  userHistory,
  onClockIn,
  onLogout,
  onUpdateUser,
  onRefreshData,
  onReload,
}) => {
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const offices = officeList;
  const hasNoOffice = offices.length === 0;
  // Slip dibuka dari notifikasi, pintasan beranda, atau Profil
  const hasPayroll = !process.env.EXPO_PUBLIC_SANDBOX && !!user.companyAddons?.includes('payroll');
  const [activeTab, setActiveTab] = useTab<UserTabKey | 'slip'>('presensi', ['presensi', 'kegiatan', 'profil', 'kalender', 'izin', ...(hasPayroll ? ['slip' as const] : [])]);
  const [leaveViewMode, setLeaveViewMode] = useState<'list' | 'create'>('list');
  const [mode, setMode] = useState<'masuk' | 'pulang'>('masuk');
  const [place, setPlace] = useState<'kantor' | 'luar'>('kantor');
  const [currentDistance, setCurrentDistance] = useState<number | null>(null);
  const [companyShifts, setCompanyShifts] = useState<WorkShift[]>([]);
  // Absen masuk paling cepat N menit sebelum jam masuk (diatur admin, default 30)
  const [earlyMin, setEarlyMin] = useState<number | null>(30);
  useEffect(() => {
    AttendanceService.getEarlyCheckinMinutes(user.companyId)
      .then(setEarlyMin)
      .catch(() => setEarlyMin(30));
  }, [user.companyId, reloadKey]);
  const hasAnyShift = !!user.shiftId || Object.keys(user.shiftSchedule || {}).length > 0;

  useEffect(() => {
    let alive = true;
    if (!hasAnyShift) {
      setCompanyShifts([]);
      return;
    }
    AttendanceService.getShifts(user.companyId || undefined)
      .then((list) => alive && setCompanyShifts(list))
      .catch(() => alive && setCompanyShifts([]));
    return () => {
      alive = false;
    };
  }, [hasAnyShift, user.companyId, reloadKey]);

  // Tukar shift yang melibatkan karyawan ini (yang disetujui menimpa jadwal pada tanggalnya)
  const [mySwaps, setMySwaps] = useState<ShiftSwap[]>([]);
  const loadSwaps = useCallback(() => {
    if (!hasAnyShift) return setMySwaps([]);
    AttendanceService.getShiftSwaps({ userId: user.id })
      .then(setMySwaps)
      .catch(() => setMySwaps([]));
  }, [hasAnyShift, user.id]);
  useEffect(() => {
    loadSwaps();
  }, [loadSwaps, reloadKey]);
  const schedUser = useMemo(() => ({ ...user, shiftOverrides: swapOverrides(mySwaps, user.id) }), [user, mySwaps]);
  // Libur menurut jadwal karyawan: libur shift, atau akhir pekan/libur nasional bila tidak dijadwalkan
  const isOffDay = useCallback((d: string) => !scheduleFor(schedUser, d, companyShifts).workday, [schedUser, companyShifts]);
  const reportSchedule = useCallback((d: string) => scheduleFor(schedUser, d, companyShifts, offices[0]), [schedUser, companyShifts, offices]);
  const [nearestOffice, setNearestOffice] = useState<OfficeSettings | null>(offices[0] || null);
  const [currentCoords, setCurrentCoords] = useState<{ latitude: number; longitude: number }>({
    latitude: offices[0]?.latitude ?? -7.23707,
    longitude: offices[0]?.longitude ?? 112.6346,
  });
  const [locLoading, setLocLoading] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonTouched, setReasonTouched] = useState(false);
  const reasonInputRef = useRef<TextInput>(null);
  const scrollRef = useRef<ScrollView>(null);
  const [reasonCardY, setReasonCardY] = useState(0);
  const [pendingLeaveData, setPendingLeaveData] = useState<{
    startDate: string;
    endDate: string;
    reason: string;
    documentUrl?: string;
  } | null>(null);
  const [leaveFormRun, setLeaveFormRun] = useState(0); // naik setelah terkirim, supaya form di laptop kembali kosong
  const [cameraVisible, setCameraVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Tanda bukti setelah absen tersimpan
  const [receipt, setReceipt] = useState<{ session: 'masuk' | 'pulang'; date: string; photo: string } | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [locError, setLocError] = useState<string | null>(null);
  const [gpsStale, setGpsStale] = useState(false);
  // Kapan lokasi terakhir dibaca; posisi lama tidak dipakai untuk absen di kantor
  const locAt = useRef(0);

  // Modern Dynamic In-App Dialog (Menggantikan Alert.alert jelek & dialog kaku)
  const [dialogConfig, setDialogConfig] = useState<{
    visible: boolean;
    title: string;
    message: string;
    icon: keyof typeof Feather.glyphMap;
    variant: 'danger' | 'primary';
    confirmText?: string;
    cancelText?: string;
    singleButton?: boolean;
    onConfirm?: () => void;
  }>({
    visible: false,
    title: '',
    message: '',
    icon: 'alert-circle',
    variant: 'danger',
    confirmText: 'Tutup',
    singleButton: true,
  });

  const openAppDialog = (config: {
    title: string;
    message: string;
    icon?: keyof typeof Feather.glyphMap;
    variant?: 'danger' | 'primary';
    confirmText?: string;
    cancelText?: string;
    singleButton?: boolean;
    onConfirm?: () => void;
  }) => {
    setDialogConfig({
      visible: true,
      title: config.title,
      message: config.message,
      icon: config.icon || 'alert-circle',
      variant: config.variant || 'danger',
      confirmText: config.confirmText || 'Tutup',
      cancelText: config.cancelText || 'Batal',
      singleButton: config.singleButton ?? true,
      onConfirm: config.onConfirm,
    });
  };

  const closeAppDialog = () => {
    setDialogConfig((prev) => ({ ...prev, visible: false }));
  };

  const [showProfileDrawer, setShowProfileDrawer] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const { rows: leaderRows, history: leaderHistory, boards: leaderBoards } = useLeaderboard(user, officeList);
  const myRank = leaderRows?.find((r) => r.user.id === user.id)?.rank;
  const [showLogoutDialog, setShowLogoutDialog] = useState(false);
  const [leaveCategory, setLeaveCategory] = useState<LeaveKind>('izin');
  const [showAllLeaves, setShowAllLeaves] = useState(false);
  const [selectedLog, setSelectedLog] = useState<AttendanceRecord | null>(null);
  const [calYear, setCalYear] = useState(() => new Date().getFullYear());
  const [calMonth, setCalMonth] = useState(() => new Date().getMonth());
  const [calDay, setCalDay] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(() => new Date());

  useEffect(() => {
    // Sinkronisasi waktu setiap 30 detik untuk efisiensi render & hemat baterai perangkat
    const timer = setInterval(() => setCurrentTime(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Toast "belum absen" — muncul sesaat menggantung dari atas, oranye, bisa disilang.
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastSlide = useRef(new Animated.Value(-80)).current;

  useEffect(() => {
    if (offices.length > 0) {
      setNearestOffice(offices[0]);
    } else {
      setNearestOffice(null);
    }
    fetchLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [officeSettings?.id, offices.length]);

  // Radius/jam kantor yang diubah admin ikut terbaca setelah muat ulang
  useEffect(() => {
    setNearestOffice((prev) => offices.find((o) => o.id === prev?.id) ?? prev);
  }, [offices]);

  const reload = async () => {
    const ok = await onReload();
    setCurrentTime(new Date());
    if (ok) setReloadKey((k) => k + 1);
    return ok;
  };
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  // GPS sengaja tidak ikut: dialog izin lokasi Android juga memicu 'active' dan bisa berulang terus.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void reloadRef.current();
    });
    return () => sub.remove();
  }, []);

  const handlePull = async () => {
    setRefreshing(true);
    const [ok] = await Promise.all([reload(), fetchLocation()]);
    setRefreshing(false);
    if (!ok) Alert.alert('Gagal memuat ulang', 'Periksa koneksi internet lalu coba lagi.');
  };
  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={handlePull} colors={[colors.primary]} tintColor={colors.primary} />;

  const openNotification = (n: AppNotification) => {
    setShowProfileDrawer(false);
    if (n.kind === 'leave_decided') setLeaveViewMode('list');
    void reload();
  };

  const dismissToast = () => {
    if (toastTimer.current) {
      clearTimeout(toastTimer.current);
      toastTimer.current = null;
    }
    Animated.timing(toastSlide, { toValue: -80, duration: 250, useNativeDriver: true }).start(() => {
      setToastVisible(false);
    });
  };

  const fetchLocation = async () => {
    setLocLoading(true);
    setLocError(null);
    setGpsStale(false);
    const { coords, errorMsg } = await getCurrentLocation();
    if (!errorMsg) locAt.current = Date.now();
    setCurrentCoords(coords);

    if (errorMsg) {
      setLocError(errorMsg);
      setGpsStale(true);
      setNearestOffice(offices[0] || null);
      setCurrentDistance(null); // Jarak dinonaktifkan agar tidak muncul kontradiksi 0m saat GPS mati
      setLocLoading(false);
      return;
    }

    if (offices.length === 0) {
      setNearestOffice(null);
      setCurrentDistance(null);
      setLocLoading(false);
      return;
    }

    // Cari titik kantor terdekat dari posisi user
    let best = offices[0];
    let bestDist = calculateDistanceMeters(coords.latitude, coords.longitude, best.latitude, best.longitude);
    for (const office of offices.slice(1)) {
      const d = calculateDistanceMeters(coords.latitude, coords.longitude, office.latitude, office.longitude);
      if (d < bestDist) {
        best = office;
        bestDist = d;
      }
    }
    setNearestOffice(best);
    setCurrentDistance(bestDist);
    setLocLoading(false);
  };

  const isWithinRadius =
    !locError && !gpsStale && currentDistance !== null && nearestOffice
      ? currentDistance <= nearestOffice.radiusMeters
      : false;

  const blockReason =
    hasNoOffice
      ? 'Titik kantor cabang belum dikonfigurasi oleh admin cabang.'
      : locLoading
      ? 'Sedang mencari koordinat GPS perangkat...'
      : locError || gpsStale || currentDistance === null
      ? (locError || 'Izin akses lokasi belum aktif. Aktifkan GPS pada perangkat Anda lalu tekan tombol Perbarui.')
      : place === 'kantor' && nearestOffice && currentDistance > nearestOffice.radiusMeters
        ? `Anda berada ${formatDistance(currentDistance)} dari ${nearestOffice.officeName} (batas ${nearestOffice.radiusMeters} m). Mendekatlah ke kantor atau pilih Di luar kantor.`
        : null;
  const firstName = user.fullName.split(' ')[0];
  const { width } = useWindowDimensions();
  const isWide = width >= 900;
  useBack(showProfileDrawer && !isWide, () => setShowProfileDrawer(false));
  useBack(activeTab === 'izin' && leaveViewMode === 'create' && !isWide, () => setLeaveViewMode('list'));
  const todayLabel = new Date(Date.now() + 7 * 3600e3).toLocaleDateString('id-ID', {
    timeZone: 'UTC', // sudah digeser ke WIB
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  // Waktu real-time & salam
  const curHour = currentTime.getHours();

  const getGreeting = (h: number) => {
    if (h >= 4 && h < 11) return 'Selamat pagi';
    if (h >= 11 && h < 15) return 'Selamat siang';
    if (h >= 15 && h < 18) return 'Selamat sore';
    return 'Selamat malam';
  };
  const greeting = getGreeting(curHour);

  const parseHourMinute = (timeStr?: string, defH = 8, defM = 0) => {
    if (!timeStr) return { h: defH, m: defM };
    const parts = timeStr.split(':').map((p) => parseInt(p, 10));
    return {
      h: !isNaN(parts[0]) ? parts[0] : defH,
      m: !isNaN(parts[1]) ? parts[1] : defM,
    };
  };

  // Shift hari ini (jadwal mingguan > shift tetap). Shift malam: setelah tengah malam masih tanggal kemarin.
  // Sesi masuk tanpa pulang pada tanggal tsb (untuk masa tenggang shift malam).
  const hasOpenSession = (date: string) =>
    userHistory.some((r) => r.date === date && r.sessionType === 'masuk') &&
    !userHistory.some((r) => r.date === date && r.sessionType === 'pulang');
  const workDay = resolveWorkDay(schedUser, companyShifts, currentTime, hasOpenSession);
  const myShift = workDay.shift;
  const nightShift = myShift && isOvernight(myShift) ? myShift : null;
  const sinceStart = (d: Date) => resolveWorkDay(schedUser, companyShifts, d, hasOpenSession).minutesSinceStart ?? 0;

  // Karyawan dengan shift memakai jam shift; selain itu jam kantor terdekat.
  const workStartStr = myShift?.startTime || nearestOffice?.workStartTime || '08:00';
  const workEndStr =
    myShift?.endTime ||
    (user.workMinutes ? addMinutes(nearestOffice?.workStartTime || '08:00', user.workMinutes) : nearestOffice?.workEndTime) ||
    '17:00';
  const lateDeadStr = myShift?.lateDeadline || nearestOffice?.lateDeadline || '10:00';

  const { h: lateH, m: lateM } = parseHourMinute(lateDeadStr, 10, 0);

  // Menit sejak jam masuk (negatif = belum jam masuk), WIB
  const minutesFromStart = (d: Date) => {
    if (myShift) return sinceStart(d);
    const w = new Date(d.getTime() + 7 * 3600e3);
    const { h, m } = parseHourMinute(workStartStr, 8, 0);
    return w.getUTCHours() * 60 + w.getUTCMinutes() - (h * 60 + m);
  };
  const checkInOpensAt = earlyMin != null ? addMinutes(workStartStr, -earlyMin) : null;
  const { h: endH, m: endM } = parseHourMinute(workEndStr, 17, 0);

  // ---- Data untuk tombol & logs (sesi masuk, pulang, dan izin) ----
  const todayStr = workDay.date;
  const todayMasuk = userHistory.find(
    (r) => (r.date || '').slice(0, 10) === todayStr && r.sessionType === 'masuk'
  );
  const todayPulang = userHistory.find(
    (r) => (r.date || '').slice(0, 10) === todayStr && r.sessionType === 'pulang'
  );

  // Izin / sakit yang mencakup hari ini (TIDAK termasuk pengajuan lembur & izin telat)
  const todayLeave = userHistory.find((r) => {
    if (r.type !== 'izin_sakit' && r.sessionType !== 'izin_sakit') return false;
    if (r.reason && r.reason.includes('[LEMBUR]')) return false;
    if (r.reason && r.reason.includes('[TELAT')) return false;
    const start = (r.startDate || r.date || '').slice(0, 10);
    const end = (r.endDate || r.date || '').slice(0, 10);
    return !!(start && end && todayStr >= start && todayStr <= end);
  });

  const todayTelatNotice = userHistory.some(
    (r) => (r.date || '').slice(0, 10) === todayStr && !!r.reason?.includes('[TELAT') && r.approvalStatus !== 'rejected'
  );

  // Deteksi akhir pekan / hari libur nasional (otomatis mode lembur)
  const isTodayWeekend = isWeekendDateString(todayStr);
  // Shift yang dijadwalkan eksplisit di akhir pekan/libur = hari kerja biasa, bukan lembur.
  const isLemburDay = isOffDay(todayStr);

  // Status izin aktif hari ini (termasuk deteksi spesifik sesi setengah hari pagi / siang)
  const isHalfDayLeave = !!todayLeave?.reason && /setengah\s*hari/i.test(todayLeave.reason);
  const isHalfDayPagi = isHalfDayLeave && /pagi/i.test(todayLeave?.reason || '');
  const isHalfDaySiang = isHalfDayLeave && /siang/i.test(todayLeave?.reason || '');
  const isLeaveApproved = todayLeave?.approvalStatus === 'approved';
  const isFullLeaveActive = !!todayLeave && todayLeave.approvalStatus !== 'rejected' && !isHalfDayLeave;

  // Jam tengah hari untuk izin setengah hari siang (pulang dibuka mulai 11:30 WIB)
  const halfDayOutH = 11;
  const halfDayOutM = 30;

  // Jam pulang efektif: jika izin setengah hari siang disetujui, pulang dibuka mulai 11:30 WIB
  const effectiveEndH = isHalfDaySiang && isLeaveApproved ? halfDayOutH : endH;
  const effectiveEndM = isHalfDaySiang && isLeaveApproved ? halfDayOutM : endM;

  // Aturan jam datang: dinamis mengikuti batas terlambat kantor (libur/weekend = lembur bebas batas terlambat)
  // shortcut: shift malam tidak mendukung izin setengah hari, upgrade bila ada kebutuhan.
  const isLateCheckIn = isLemburDay
    ? false
    : nightShift
    ? isLateForShift(nightShift, sinceStart(currentTime))
    : isHalfDayPagi && isLeaveApproved
    ? isAfterTimeOfDay(currentTime, 13, 0)
    : isAfterTimeOfDay(currentTime, lateH, lateM);

  // Absen masuk terlalu awal (lembur di hari libur tidak dibatasi)
  const isTooEarlyCheckIn = (d: Date) =>
    !isLemburDay && earlyMin != null && !todayMasuk && minutesFromStart(d) < -earlyMin;
  const tooEarlyNow = isTooEarlyCheckIn(currentTime);

  // Aturan jam pulang: lembur weekend/libur dibuka begitu sudah masuk; hari biasa ikuti jam kantor atau izin siang
  const isClockOutUnlocked = isLemburDay
    ? !!todayMasuk
    : nightShift
    ? isClockOutOpenForShift(nightShift, sinceStart(currentTime))
    : currentTime.getTime() >= Date.parse(todayStr + 'T00:00:00+07:00') + (effectiveEndH * 60 + effectiveEndM) * 60e3;

  // Countdown jam pulang menuju jam pulang kantor atau jam pulang izin setengah hari
  const getClockOutCountdown = () => {
    if (isClockOutUnlocked || isLemburDay) return '';
    // Jam pulang dalam WIB pada tanggal kerja (shift malam: keesokan harinya).
    let target = new Date(Date.parse(todayStr + 'T00:00:00+07:00') + (effectiveEndH * 60 + effectiveEndM) * 60e3);
    if (nightShift && target <= currentTime) target = new Date(target.getTime() + 24 * 3600e3);
    const diffMs = Math.max(0, target.getTime() - currentTime.getTime());
    const h = Math.floor(diffMs / (1000 * 60 * 60));
    const m = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    if (h > 0) return `${h} jam ${m} menit lagi`;
    return `${m} menit lagi`;
  };
  const clockOutCountdownText = getClockOutCountdown();


  // Rekap Presensi Bulan Ini (ala Stitch Enterprise: Hadir Tepat, Terlambat, Izin/Cuti)
  const currentMonthStart = getMonthStart();
  const currentMonthName = new Date().toLocaleDateString('id-ID', { month: 'long' });
  const monthAllRecords = userHistory.filter((r) => {
    const d = safeParseDate(r.clockInTime || r.createdAt || r.date);
    return d ? d >= currentMonthStart : false;
  });

  // Masuk di hari libur = lembur, tidak punya batas telat
  const lateOf = (r: AttendanceRecord) => {
    // Putusan saat absen tersimpan di keterangan: "Terlambat (> 08:10 WIB)". Itu yang dipegang, bukan hitung ulang dari GPS sekarang.
    const saved = r.reason?.match(/Terlambat[^>]*>\s*(\d{1,2}):(\d{2})/);
    if (saved && r.clockInTime) {
      const deadline = Date.parse(`${r.date.slice(0, 10)}T${saved[1].padStart(2, '0')}:${saved[2]}:00+07:00`);
      return Math.max(1, Math.floor((Date.parse(r.clockInTime) - deadline) / 60e3));
    }
    return isOffDay(r.date)
      ? 0
      : lateMinutes(
          r.clockInTime,
          r.date,
          // Pakai kantor tempat absen tercatat; kantor terdekat menunggu GPS, tanpa kantor batas telat jatuh ke default 10:00
          scheduleFor(schedUser, r.date, companyShifts, officeList.find((o) => o.officeName === r.officeName) || nearestOffice || officeList[0])
        );
  };

  const onTimeCount = monthAllRecords.filter((r) => {
    if (r.sessionType !== 'masuk') return false;
    if (!r.clockInTime) return false;
    return lateOf(r) === 0;
  }).length;

  const lateCount = monthAllRecords.filter((r) => {
    if (r.sessionType !== 'masuk') return false;
    if (!r.clockInTime) return false;
    return lateOf(r) > 0;
  }).length;

  const leaveCount = monthAllRecords.filter((r) => {
    if (r.type !== 'izin_sakit' && r.sessionType !== 'izin_sakit') return false;
    if (r.reason && r.reason.includes('[LEMBUR]')) return false;
    if (r.reason && r.reason.includes('[TELAT')) return false;
    return r.approvalStatus !== 'rejected';
  }).length;

  // Smart Auto-Switch Mode Presensi:
  // Jika sudah absen masuk dan belum absen pulang, arahkan konsol langsung ke 'pulang'
  useEffect(() => {
    if (todayMasuk && !todayPulang) {
      setMode('pulang');
    } else if (!todayMasuk) {
      setMode('masuk');
    }
  }, [todayMasuk?.id, todayPulang?.id]);

  // Tampilkan toast pengingat HANYA jika benar-benar belum absen (bukan hari libur, bukan izin, dan belum masuk)
  useEffect(() => {
    const hasActiveLeave = !!todayLeave && todayLeave.approvalStatus !== 'rejected';
    const alreadyAttended = !!todayMasuk || !!todayPulang || !!userTodayStatus;

    if (!alreadyAttended && !isLemburDay && !hasActiveLeave) {
      setToastVisible(true);
      Animated.spring(toastSlide, { toValue: 0, useNativeDriver: true }).start();
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => dismissToast(), 5000);
    } else {
      dismissToast();
    }
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayMasuk?.id, todayPulang?.id, userTodayStatus?.id, todayLeave?.id, todayStr]);

  // Semua riwayat izin/sakit pengguna
  const userLeaves = userHistory
    .filter((r) => r.type === 'izin_sakit' || r.sessionType === 'izin_sakit')
    .sort((a, b) => {
      const tA = safeParseDate(a.createdAt || a.clockInTime || a.date)?.getTime() || 0;
      const tB = safeParseDate(b.createdAt || b.clockInTime || b.date)?.getTime() || 0;
      return tB - tA;
    });

  // Log kehadiran lengkap (masuk, pulang, dan izin/sakit)
  const allLogs = [...userHistory].sort((a, b) => {
    const tA = safeParseDate(a.clockInTime || a.createdAt || a.date)?.getTime() || 0;
    const tB = safeParseDate(b.clockInTime || b.createdAt || b.date)?.getTime() || 0;
    return tB - tA;
  });

  const weekStart = getWeekStart();
  const monthStart = getMonthStart();
  const weekLogs = allLogs.filter((r) => {
    const d = safeParseDate(r.clockInTime || r.createdAt || r.date);
    return d ? d >= weekStart : false;
  });
  const monthLogs = allLogs.filter((r) => {
    const d = safeParseDate(r.clockInTime || r.createdAt || r.date);
    return d ? d >= monthStart : false;
  });

  // (Status izin aktif hari ini sudah didefinisikan secara komprehensif di bagian atas)

  const handleCancelLeaveAndClockIn = async (leaveId: string) => {
    closeAppDialog();
    setSubmitting(true);
    try {
      const res = await AttendanceService.cancelLeave(leaveId, todayStr);
      if (res.success) {
        if (onRefreshData) await onRefreshData();
        else if (onUpdateUser) onUpdateUser(user);
        succeed();
        const hasMasuk = !!todayMasuk;
        openAppDialog({
          title: 'Izin dibatalkan',
          message: hasMasuk
            ? `Anda tercatat bekerja penuh hari ini. Absen pulang dibuka pukul ${workEndStr} WIB.`
            : 'Sisa hari izin dibatalkan. Sekarang Anda bisa absen masuk.',
          icon: 'check-circle',
          variant: 'primary',
          confirmText: hasMasuk ? 'Mengerti' : 'Lanjut absen masuk',
          onConfirm: () => {
            if (!hasMasuk) {
              setCameraVisible(true);
            }
          },
        });
      } else {
        fail();
        openAppDialog({
          title: 'Izin gagal dibatalkan',
          message: res.message,
          icon: 'alert-triangle',
          variant: 'danger',
        });
      }
    } catch (err: any) {
      fail();
      openAppDialog({
        title: 'Izin gagal dibatalkan',
        message: err?.message || 'Periksa koneksi internet lalu coba lagi.',
        icon: 'alert-triangle',
        variant: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTriggerAttendance = (targetMode: 'masuk' | 'pulang') => {
    select();
    setMode(targetMode);

    // 1. Jika ada izin seharian aktif (misal izin 4 hari, tapi masuk di hari ke-2/3): tawarkan cabut izin
    if (isFullLeaveActive && todayLeave) {
      openAppDialog({
        title: 'Anda masih izin hari ini',
        message: `Izin ini berlaku sampai ${shortDate(todayLeave.endDate || todayLeave.date)} dan ${todayLeave.approvalStatus === 'approved' ? 'sudah disetujui' : 'menunggu persetujuan'}. Kalau Anda sudah kembali bekerja, batalkan izin mulai hari ini lalu absen.`,
        icon: 'calendar',
        variant: 'primary',
        singleButton: false,
        confirmText: 'Batalkan izin dan absen',
        cancelText: 'Tetap izin',
        onConfirm: () => handleCancelLeaveAndClockIn(todayLeave.id),
      });
      return;
    }

    // 2. Anti duplikat: sudah masuk/pulang hari ini -> cegah
    if (targetMode === 'masuk' && todayMasuk) {
      openAppDialog({
        title: 'Sudah absen masuk',
        message: `Absen masuk hari ini tersimpan pukul ${formatLogTime(todayMasuk.clockInTime)} WIB.`,
        icon: 'check-circle',
        variant: 'primary',
        confirmText: 'Mengerti',
      });
      return;
    }
    if (targetMode === 'masuk' && isTooEarlyCheckIn(new Date())) {
      openAppDialog({
        title: 'Belum waktunya absen masuk',
        message: 'Absen masuk dibuka pukul ' + checkInOpensAt + ' WIB (' + earlyMin + ' menit sebelum jam masuk ' + workStartStr + ' WIB).',
        icon: 'clock',
        variant: 'primary',
        confirmText: 'Mengerti',
      });
      return;
    }
    if (targetMode === 'pulang' && todayPulang) {
      openAppDialog({
        title: 'Sudah absen pulang',
        message: `Absen pulang hari ini tersimpan pukul ${formatLogTime(todayPulang.clockInTime)} WIB.`,
        icon: 'check-circle',
        variant: 'primary',
        confirmText: 'Mengerti',
      });
      return;
    }

    // 2.B Sesi pulang memerlukan sesi masuk terlebih dahulu (kecuali izin setengah hari siang yang sudah disetujui)
    if (targetMode === 'pulang' && !todayMasuk && !isFullLeaveActive && !(isHalfDaySiang && isLeaveApproved)) {
      openAppDialog({
        title: 'Belum absen masuk',
        message: 'Absen masuk dulu, baru bisa absen pulang.',
        icon: 'sunrise',
        variant: 'primary',
        confirmText: 'Mengerti',
      });
      return;
    }

    // 3. Jika memilih mode pulang dan belum jam pulang
    if (targetMode === 'pulang' && !isClockOutUnlocked) {
      const targetTimeStr = isHalfDaySiang && isLeaveApproved
        ? `${String(halfDayOutH).padStart(2, '0')}:${String(halfDayOutM).padStart(2, '0')}`
        : workEndStr;
      openAppDialog({
        title: 'Belum waktunya pulang',
        message: `Absen pulang dibuka ${clockOutCountdownText ? `${clockOutCountdownText}, ` : ''}pukul ${targetTimeStr} WIB.`,
        icon: 'clock',
        variant: 'primary',
        confirmText: 'Tutup',
      });
      return;
    }

    // 4. Validasi berdasarkan opsi lokasi yang dipilih user di layar (Di Kantor vs Di Luar)
    if (place === 'kantor') {
      if (locError || gpsStale || currentDistance === null) {
        openAppDialog({
          title: locError?.startsWith('Izin') ? 'Izin lokasi belum aktif' : 'Lokasi belum terbaca',
          message: locError?.startsWith('Izin')
            ? 'Absen di kantor perlu tahu posisi Anda. Nyalakan izin lokasi di HP atau browser, lalu tekan Perbarui.'
            : 'Posisi Anda belum didapat. Pastikan GPS menyala dan sinyalnya tidak terhalang, lalu tekan Perbarui.',
          icon: 'map-pin',
          variant: 'danger',
          confirmText: 'Perbarui lokasi',
          onConfirm: fetchLocation,
        });
        return;
      }
      if (Date.now() - locAt.current > LOC_MAX_AGE) {
        openAppDialog({
          title: 'Perbarui lokasi dulu',
          message: 'Lokasi terakhir dibaca lebih dari 2 menit lalu, mungkin bukan posisi Anda sekarang. Perbarui supaya jaraknya ke kantor akurat.',
          icon: 'map-pin',
          variant: 'primary',
          confirmText: 'Perbarui lokasi',
          onConfirm: fetchLocation,
        });
        return;
      }
      if (!isWithinRadius) {
        openAppDialog({
          title: 'Anda terlalu jauh dari kantor',
          message: `Jarak Anda ${formatDistance(currentDistance)} dari kantor, batasnya ${nearestOffice?.radiusMeters ?? 150} meter. Kalau sedang bertugas di luar, pilih Di luar kantor.`,
          icon: 'navigation',
          variant: 'primary',
          singleButton: false,
          confirmText: 'Pilih Di luar kantor',
          cancelText: 'Batal',
          onConfirm: () => {
            select();
            setPlace('luar');
            setTimeout(() => {
              reasonInputRef.current?.focus();
            }, 300);
          },
        });
        return;
      }
      setReason('');
      setCameraVisible(true);
      return;
    }

    // 5. Jika memilih 'Di Luar'
    if (place === 'luar') {
      if (!reason.trim()) {
        setReasonTouched(true);
        openAppDialog({
          title: 'Alasan belum diisi',
          message: 'Tulis alasan absen di luar kantor, misalnya rapat dengan klien.',
          icon: 'alert-circle',
          variant: 'primary',
          confirmText: 'Isi alasan',
        });
        return;
      }
      setCameraVisible(true);
      return;
    }
  };

  const handleMainAction = () => {
    handleTriggerAttendance(mode);
  };
  const handleLeaveFormSubmit = async (data: {
    startDate: string;
    endDate: string;
    reason: string;
    documentUrl?: string;
  }) => {
    setSubmitting(true);
    try {
      let publicDocUrl: string | undefined = undefined;
      const localDoc = data.documentUrl;
      if (localDoc && !localDoc.startsWith('http')) {
        const fileName = localDoc.split('/').pop() || 'dokumen';
        publicDocUrl = await StorageService.uploadDocument(user.id, fileName, localDoc);
      } else if (localDoc) {
        publicDocUrl = localDoc;
      }

      await onClockIn({
        type: 'izin_sakit',
        sessionType: 'izin_sakit',
        latitude: currentCoords.latitude,
        longitude: currentCoords.longitude,
        reason: data.reason,
        startDate: data.startDate,
        endDate: data.endDate,
        documentUrl: publicDocUrl,
      });

      const isTelatRequest = data.reason.includes('[TELAT');
      succeed();
      openAppDialog({
        title: isTelatRequest ? 'Izin telat terkirim' : 'Pengajuan terkirim',
        message: isTelatRequest
          ? 'Menunggu persetujuan admin. Anda tetap bisa absen masuk.'
          : 'Menunggu persetujuan admin.',
        icon: 'check-circle',
        variant: 'primary',
        confirmText: 'Selesai',
      });
      if (!isTelatRequest) setActiveTab('presensi');
    } catch (e: any) {
      fail();
      openAppDialog({
        title: 'Pengajuan gagal dikirim',
        message: e?.message || 'Periksa koneksi internet lalu coba lagi.',
        icon: 'alert-triangle',
        variant: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPhotoSubmit = async (photoUri: string, face?: number[]) => {
    setSubmitting(true);
    try {
      // Absen pertama sekaligus daftar wajah; absen berikutnya dicocokkan dengan wajah ini.
      if (face && !user.faceEnrolled) {
        const enrolled = await AttendanceService.enrollFace(user.id, face);
        if (!enrolled.success) throw new Error(enrolled.message);
        onUpdateUser?.({ ...user, faceEnrolled: true });
      }
      // 1. Upload swafoto ke Storage dulu -> dapat URL publik.
      const publicPhotoUrl = await StorageService.uploadAttendancePhoto(user.id, photoUri);

      if (pendingLeaveData) {
        // Dokumen izin selama ini cuma path lokal HP -> upload juga bila ada.
        let publicDocUrl: string | undefined = undefined;
        const localDoc = pendingLeaveData.documentUrl;
        if (localDoc && !localDoc.startsWith('http')) {
          const fileName = localDoc.split('/').pop() || 'dokumen';
          publicDocUrl = await StorageService.uploadDocument(user.id, fileName, localDoc);
        } else if (localDoc) {
          publicDocUrl = localDoc;
        }

        await onClockIn({
          type: 'izin_sakit',
          sessionType: 'izin_sakit',
          reason: pendingLeaveData.reason,
          startDate: pendingLeaveData.startDate,
          endDate: pendingLeaveData.endDate,
          documentUrl: publicDocUrl,
          photoUrl: publicPhotoUrl,
        });
        setPendingLeaveData(null);
      } else {
        const now = new Date();
        const isLate =
          mode === 'masuk' &&
          (nightShift ? isLateForShift(nightShift, sinceStart(now)) : isAfterTimeOfDay(now, lateH, lateM));
        let finalReason = place === 'luar' ? reason.trim() : undefined;
        if (isLate) {
          finalReason = finalReason ? `${finalReason} (Terlambat: Masuk > ${lateDeadStr})` : `Terlambat (> ${lateDeadStr} WIB)`;
        }

        await onClockIn({
          type: place === 'kantor' ? 'luring' : 'daring',
          sessionType: mode,
          latitude: currentCoords.latitude,
          longitude: currentCoords.longitude,
          distanceMeters: place === 'kantor' ? (currentDistance || 0) : 0,
          officeName: place === 'kantor' ? nearestOffice?.officeName : 'Di Luar Kantor',
          officeColor: place === 'kantor' ? nearestOffice?.color : undefined,
          reason: finalReason,
          photoUrl: publicPhotoUrl,
          workDate: todayStr,
          face,
        });
        setReason('');
      }
      setLastSavedAt(new Date().toISOString());
      succeed();
      setCameraVisible(false);

      // Smooth auto-redirect scroll ke paling atas dashboard
      setTimeout(() => {
        scrollRef.current?.scrollTo({ y: 0, animated: true });
      }, 150);

      if (pendingLeaveData) {
        openAppDialog({ title: 'Pengajuan terkirim', message: 'Menunggu persetujuan admin.', icon: 'check-circle', variant: 'primary', confirmText: 'Selesai' });
      } else {
        setReceipt({ session: mode, date: todayStr, photo: photoUri });
      }
    } catch (e: any) {
      fail();
      openAppDialog({
        title: 'Absen gagal disimpan',
        message: e?.message || 'Periksa koneksi internet lalu coba lagi.',
        icon: 'x-circle',
        variant: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const isSessionDone = !!
    ((mode === 'masuk' && todayMasuk) || (mode === 'pulang' && todayPulang));

  const mainButtonTitle =
    isFullLeaveActive && todayLeave
      ? `Masuk Kerja (Cabut Izin & Absen Masuk)`
      : isHalfDayLeave && todayLeave
      ? `Presensi ${mode === 'masuk' ? 'Masuk' : 'Pulang'} (Izin Setengah Hari)`
      : isSessionDone
      ? `Presensi ${mode === 'masuk' ? 'Masuk' : 'Pulang'} Sudah Selesai`
      : mode === 'masuk'
        ? isLateCheckIn
          ? 'Ambil Foto & Absen Masuk (Terlambat)'
          : 'Ambil Foto & Absen Masuk'
        : !isClockOutUnlocked
          ? `Presensi Pulang Terkunci (${clockOutCountdownText || 'Buka 17:00'})`
          : 'Ambil Foto & Absen Pulang';

  // Jam dan tempat diambil dari catatan yang tersimpan, bukan dari layar
  const receiptLog = receipt ? userHistory.find((r) => r.date === receipt.date && r.sessionType === receipt.session) : undefined;
  const receiptLate = receiptLog && receipt?.session === 'masuk' ? lateOf(receiptLog) : 0;
  const closeReceipt = () => {
    if (receipt?.session === 'masuk') setMode('pulang');
    setReceipt(null);
  };

  const renderLogRow = (item: AttendanceRecord) => {
    const isLemburReason = !!item.reason && item.reason.includes('[LEMBUR]');
    const isTelatReason = !isLemburReason && !!item.reason && item.reason.includes('[TELAT');
    const isLeave =
      (item.type === 'izin_sakit' || item.sessionType === 'izin_sakit') &&
      !isLemburReason &&
      !isTelatReason;
    const isMasuk = item.sessionType === 'masuk';
    // Absen di hari libur = lembur
    const isLemburWeekend =
      !isLeave &&
      !isLemburReason &&
      !isTelatReason &&
      isOffDay(item.date) &&
      (item.sessionType === 'masuk' || item.sessionType === 'pulang');

    const logTitleText = isLemburReason || isLemburWeekend
      ? (isLemburReason ? 'Pengajuan Lembur' : 'Lembur')
      : isTelatReason
      ? 'Izin Telat'
      : isLeave
      ? (item.status === 'sakit' ? 'Sakit' : 'Izin')
      : isMasuk
      ? 'Masuk'
      : 'Pulang';

    const isRequest = isLeave || isLemburReason || isTelatReason;
    const place = item.type === 'daring' ? 'Di luar kantor' : item.officeName;
    const photo = item.photoUrl ? resolveMediaUrl(item.photoUrl) || item.photoUrl : null;

    return (
      <TouchableOpacity
        key={item.id}
        activeOpacity={0.7}
        onPress={() => setSelectedLog(item)}
        style={styles.logRow}
        accessibilityRole="button"
      >
        {photo ? <Image source={{ uri: photo }} style={styles.logThumb} /> : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.logTitle}>
            {logTitleText}{isLemburWeekend ? (isMasuk ? ' masuk' : ' pulang') : ''}
          </Text>
          <Text style={styles.logSub} numberOfLines={2}>
            {isRequest
              ? dateRange(item)
              : [formatLogDate(item.clockInTime || item.createdAt || item.date), place].filter(Boolean).join(', ')}
          </Text>
        </View>
        {isRequest ? <ApprovalStatusText item={item} /> : <Text style={styles.logTime}>{formatLogTime(item.clockInTime)}</Text>}
      </TouchableOpacity>
    );
  };

  const confirmLogout = () => {
    setShowLogoutDialog(true);
  };

  // Jam absen dihitung dalam WIB, di mana pun perangkatnya berada
  const nowStr = clockWIB(currentTime.toISOString());
  const locationUnknown = !!locError || gpsStale || currentDistance === null;
  const locationText = locLoading
    ? 'Mencari lokasi Anda...'
    : locationUnknown
    ? locError?.startsWith('Izin')
      ? 'Izin lokasi belum aktif'
      : 'Lokasi belum terbaca'
    : isWithinRadius
    ? `${formatDistance(currentDistance!)} dari ${nearestOffice?.officeName || 'kantor'}, bisa absen di kantor`
    : `${formatDistance(currentDistance!)} dari ${nearestOffice?.officeName || 'kantor'}, di luar jarak absen`;

  // Menit telat absen masuk hari ini (0 = tepat waktu / lembur)
  const todayLate = todayMasuk?.clockInTime ? lateOf(todayMasuk) : 0;
  const lateLabel = todayLate >= 60 ? `${Math.floor(todayLate / 60)} jam ${todayLate % 60} menit` : `${todayLate} menit`;
  const statusText = todayMasuk && todayLate > 0 && !todayPulang
    ? `Anda telat ${lateLabel} hari ini.`
    : todayMasuk && todayPulang
    ? 'Presensi hari ini sudah lengkap.'
    : todayPulang
    ? 'Absen pulang sudah tercatat.'
    : todayMasuk
    ? clockOutCountdownText
      ? `Sudah absen masuk. Absen pulang dibuka ${clockOutCountdownText}.`
      : 'Sudah absen masuk. Absen pulang sudah dibuka.'
    : isFullLeaveActive
    ? `Anda sedang ${todayLeave?.status === 'sakit' ? 'sakit' : 'izin'} hari ini.`
    : isLemburDay
    ? `${getHolidayName(todayStr) || (isTodayWeekend ? 'Akhir pekan' : 'Libur shift')}. Absen hari ini dihitung lembur.`
    : tooEarlyNow
    ? `Absen masuk dibuka pukul ${checkInOpensAt}.`
    : 'Anda belum absen masuk.';

  const renderStampButton = (kind: 'masuk' | 'pulang') => {
    const record = kind === 'masuk' ? todayMasuk : todayPulang;
    const locked = !record && (kind === 'masuk' ? tooEarlyNow : !isClockOutUnlocked || (!todayMasuk && !isHalfDaySiang));
    const ready = !record && !locked;
    const ink = ready ? (kind === 'masuk' ? colors.surface : colors.ink) : record ? colors.ink : colors.muted;
    const late = kind === 'masuk' && !!record && todayLate > 0;
    const mark = late ? colors.dangerInk : colors.successInk;
    const note = record
      ? 'Tercatat'
      : locked
      ? kind === 'masuk'
        ? `Dibuka ${checkInOpensAt}`
        : isClockOutUnlocked
        ? 'Setelah absen masuk'
        : `Dibuka ${String(effectiveEndH).padStart(2, '0')}:${String(effectiveEndM).padStart(2, '0')}`
      : '';
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => handleTriggerAttendance(kind)}
        style={[
          styles.stamp,
          ready && { backgroundColor: kind === 'masuk' ? colors.successInk : colors.pulang, borderColor: kind === 'masuk' ? colors.successInk : colors.pulang, minHeight: 72 },
          locked && { backgroundColor: colors.surfaceSoft, borderColor: colors.surfaceSoft },
          late && { backgroundColor: colors.dangerSoft, borderColor: colors.izinBorder },
        ]}
        accessibilityRole="button"
        accessibilityLabel={t(`Absen ${kind}${note ? ', ' + note : ''}`)}
      >
        <Feather
          name={late ? 'alert-circle' : record ? 'check' : locked ? 'lock' : kind === 'masuk' ? 'log-in' : 'log-out'}
          size={22}
          color={record ? mark : ink}
        />
        <Text style={[styles.stampLabel, { color: ink }]}>Absen {kind}</Text>
        <Text style={[styles.stampNote, { color: record ? mark : ink }, !!record && styles.stampTime]}>
          {record ? formatLogTime(record.clockInTime) + (late ? `, telat ${lateLabel}` : '') : note}
        </Text>
      </TouchableOpacity>
    );
  };

  const actionBlock = (
    <>
      <PushPrompt userId={user.id} />

      {/* 2. Absen */}
      <Text style={[styles.status, todayLate > 0 && !todayPulang && { color: colors.dangerInk }]} accessibilityRole="header">{statusText}</Text>
      {todayLate > 0 && (
        <Text style={[styles.statusSub, { color: colors.dangerInk }]}>
          {lateCount <= 1
            ? `Ini telat pertama Anda bulan ini. Datang sebelum ${lateDeadStr} besok untuk mendapat 3 poin penuh.`
            : lateCount === 2
            ? `Ini telat kedua Anda bulan ini. Hadir tepat waktu besok agar posisi peringkat tetap terjaga.`
            : `Anda sudah ${lateCount} kali telat bulan ini. Hari telat hanya bernilai 1 poin, sedangkan tepat waktu 3 poin. Mari mulai besok dengan datang sebelum ${lateDeadStr}.`}
        </Text>
      )}
      {lastSavedAt && (todayMasuk || todayPulang) ? (
        <Text style={styles.statusSub}>Tersimpan di server pukul {formatLogTime(lastSavedAt)}.</Text>
      ) : null}
      {isLateCheckIn && !todayMasuk && !isFullLeaveActive && (
        <Text style={[styles.statusSub, { color: colors.dangerInk }]} accessibilityRole="alert">
          {todayTelatNotice
            ? `Batas terlambat ${lateDeadStr} sudah lewat dan pemberitahuan Anda sudah terkirim. Segera absen masuk; akan tercatat terlambat.`
            : `Batas terlambat ${lateDeadStr} sudah lewat. Anda tetap bisa absen masuk, tetapi akan tercatat terlambat.`}
        </Text>
      )}

      {/* Izin / sakit yang berlaku hari ini */}
      {todayLeave && (
        <View style={styles.leaveNow}>
          <View style={styles.leaveHead}>
            <Text style={styles.logTitle}>{todayLeave.status === 'sakit' ? 'Sakit' : 'Izin'}, {dateRange(todayLeave)}</Text>
            <ApprovalStatusText item={todayLeave} />
          </View>
          {todayLeave.reason ? <Text style={styles.logSub}>{plainReason(todayLeave.reason)}</Text> : null}
          {todayLeave.reviewNote ? <Text style={styles.logSub}>Catatan admin: {todayLeave.reviewNote}</Text> : null}
          {todayLeave.approvalStatus !== 'rejected' && !todayPulang && (
            <Button
              variant="outline"
              title={isHalfDaySiang ? 'Batalkan izin siang' : 'Batalkan izin hari ini'}
              style={{ marginTop: spacing.sm }}
              onPress={() => {
                const isSiang = isHalfDaySiang;
                openAppDialog({
                  title: isSiang ? 'Batalkan izin setengah hari?' : 'Batalkan izin hari ini?',
                  message: isSiang
                    ? `Anda akan bekerja penuh sampai jam pulang biasa (${workEndStr}).`
                    : 'Izin dibatalkan mulai hari ini karena Anda sudah kembali bekerja. Setelah itu Anda bisa langsung absen masuk.',
                  icon: 'calendar',
                  variant: 'primary',
                  singleButton: false,
                  confirmText: 'Batalkan izin',
                  cancelText: 'Kembali',
                  onConfirm: () => handleCancelLeaveAndClockIn(todayLeave.id),
                });
              }}
            />
          )}
        </View>
      )}

      <Text style={styles.fieldLabel}>Anda absen dari mana?</Text>
      <View style={styles.placeRow} accessibilityRole="radiogroup">
        {([['kantor', 'Di kantor', 'home'], ['luar', 'Di luar kantor', 'navigation']] as const).map(([key, label, icon]) => {
          const on = place === key;
          return (
            <TouchableOpacity
              key={key}
              activeOpacity={0.85}
              onPress={() => {
                select();
                setPlace(key);
              }}
              style={[styles.place, on && styles.placeOn]}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
            >
              <Feather name={icon} size={18} color={on ? colors.primaryDark : colors.muted} />
              <Text style={[styles.placeText, on && styles.placeTextOn]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {place === 'luar' && (
        <View style={{ marginBottom: spacing.md }}>
          <Text style={styles.fieldLabel}>Alasan di luar kantor (wajib)</Text>
          <TextInput
            ref={reasonInputRef}
            style={[styles.reasonInput, reasonTouched && !reason.trim() && { borderColor: colors.danger }]}
            placeholder="Contoh: rapat di tempat klien"
            accessibilityLabel="Alasan di luar kantor"
            value={reason}
            onChangeText={(text) => {
              setReason(text);
              if (text.trim() && reasonTouched) setReasonTouched(false);
            }}
          />
          {reasonTouched && !reason.trim() && <Text style={styles.fieldError}>Isi alasannya dulu, lalu tekan absen lagi.</Text>}
        </View>
      )}

      <View style={styles.stamps}>
        {renderStampButton('masuk')}
        {renderStampButton('pulang')}
      </View>

      {!todayMasuk && !isLemburDay && (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => {
            select();
            setLeaveCategory('telat');
            setLeaveViewMode('create');
            setActiveTab('izin');
          }}
          style={styles.link}
          accessibilityRole="button"
        >
          <Text style={styles.linkText}>Akan terlambat? Beri tahu admin</Text>
          <Feather name="chevron-right" size={18} color={colors.primaryDark} />
        </TouchableOpacity>
      )}
    </>
  );

  const leaveQuota = user.leaveQuota ?? DEFAULT_LEAVE_QUOTA;
  const leaveUsedFor = (year: number) => leaveDaysUsed(userHistory, user.id, year, true, isOffDay);
  const shortcut = (label: string, onPress: () => void) => (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => {
        select();
        onPress();
      }}
      style={[styles.link, styles.shortcut]}
      accessibilityRole="button"
    >
      <Text style={styles.linkText}>{label}</Text>
      <Feather name="chevron-right" size={18} color={colors.primaryDark} />
    </TouchableOpacity>
  );
  const leaveText = `Sisa cuti ${leaveBalance(user, userHistory, Number(todayStr.slice(0, 4)), isOffDay)}`;
  const openLeave = () => {
    setLeaveCategory('izin');
    setLeaveViewMode('list');
    setActiveTab('izin');
  };
  // HP: di dalam kepala biru, supaya terlihat tanpa menggulir
  const heroLink = (label: string, onPress: () => void) => (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => {
        select();
        onPress();
      }}
      style={styles.heroLink}
      accessibilityRole="button"
    >
      <Text style={styles.heroLinkText}>{label}</Text>
      <Feather name="chevron-right" size={18} color={colors.surface} />
    </TouchableOpacity>
  );

  const locationBlock = (
    <>
      {/* 3. Lokasi */}
      <View style={styles.sectionHead}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Lokasi Anda</Text>
          <Text style={[styles.logSub, !locLoading && { color: !locationUnknown && isWithinRadius ? colors.successInk : colors.warningInk }]}>
            {locationText}
          </Text>
        </View>
        <TouchableOpacity onPress={fetchLocation} style={styles.sectionAction} accessibilityRole="button" accessibilityLabel={t('Perbarui lokasi')}>
          <Text style={styles.linkText}>Perbarui</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.map}>
        <MapView
          userLat={currentCoords.latitude}
          userLng={currentCoords.longitude}
          officeLat={nearestOffice?.latitude ?? -7.23707}
          officeLng={nearestOffice?.longitude ?? 112.6346}
          radiusMeters={nearestOffice?.radiusMeters ?? 150}
          offices={offices}
          activeOfficeId={nearestOffice?.id}
          mainColor={nearestOffice?.color ?? colors.primary}
          height={isWide ? 340 : 190}
        />
      </View>
    </>
  );

  const weekBlock = (
    <>
      <View style={styles.sectionHead}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Minggu ini</Text>
          <Text style={styles.logSub}>Bulan ini {onTimeCount} kali hadir, {leaveCount} kali izin</Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            select();
            setActiveTab('kalender');
          }}
          style={styles.sectionAction}
          accessibilityRole="button"
        >
          <Text style={styles.linkText}>Lihat kalender</Text>
        </TouchableOpacity>
      </View>
      {weekLogs.length === 0 ? <Text style={styles.empty}>Belum ada presensi minggu ini.</Text> : weekLogs.map(renderLogRow)}
    </>
  );

  // Kolom jam = lebar isi dikurangi panel absen (460) dan jarak (56); lima angka butuh sekitar 2,9 kali ukuran huruf
  const clockSize = Math.min(168, Math.floor((Math.min(width - 64, 1116) - 516) / 2.9));

  const renderPresensiTab = () => (
    <View style={{ flex: 1 }}>
      {/* Toast "belum absen" */}
      {toastVisible && (
        <Animated.View style={[styles.toast, neoShadow.lg, { transform: [{ translateY: toastSlide }] }]}>
          <Text style={styles.toastText}>Anda belum absen hari ini.</Text>
          <TouchableOpacity onPress={dismissToast} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('Tutup pengingat')}>
            <Feather name="x" size={20} color={colors.ink} />
          </TouchableOpacity>
        </Animated.View>
      )}

      <ScrollView
        ref={scrollRef}
        refreshControl={refreshControl}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Laptop: jam di kiri, absen di kanan. HP: jam di atas, absen di bawahnya. */}
        <View style={[styles.hero, isWide && styles.heroWide]}>
          <View style={[styles.heroInner, isWide && styles.heroSplit]}>
            <View style={isWide && styles.heroClock}>
              <View style={styles.heroTop}>
                <Text style={[styles.hello, isWide && { fontSize: fontSize.xl }]} numberOfLines={1}>{greeting}, {firstName}</Text>
                {!isWide && (
                  <>
                    <LeaderboardButton rank={myRank} onPress={() => setShowLeaderboard(true)} color={colors.surface} />
                    <NotificationBell userId={user.id} color={colors.surface} onOpen={openNotification} />
                  </>
                )}
              </View>
              <View>
                <Text style={[styles.clock, isWide && { fontSize: clockSize, lineHeight: clockSize + 8, marginLeft: -clockSize / 20 }]}>{nowStr}</Text>
                <Text style={[styles.heroDate, isWide && { fontSize: fontSize.lg }]}>
                  {todayLabel}{zoneName() === 'WIB' ? '' : ', jam WIB'}{myShift ? `, shift ${myShift.name}` : ''}
                </Text>
              </View>
              <View style={{ marginTop: spacing.lg }}>
                <DayRail
                  onPrimary
                  start={workStartStr}
                  end={workEndStr}
                  now={nowStr}
                  clockIn={todayMasuk ? formatLogTime(todayMasuk.clockInTime) : undefined}
                  clockOut={todayPulang ? formatLogTime(todayPulang.clockInTime) : undefined}
                />
              </View>
            </View>
            {!isWide && (
              <View style={styles.heroLinks}>
                {heroLink(leaveText, openLeave)}
                {hasPayroll && heroLink('Slip gaji', () => setActiveTab('slip'))}
              </View>
            )}
            {isWide && <View style={styles.actionPanel}>{actionBlock}</View>}
          </View>
        </View>

        <View style={[styles.home, isWide && styles.homeWide]}>
          <View style={isWide && styles.homeMain}>
            {!isWide && actionBlock}
            {locationBlock}
          </View>
          <View style={isWide && styles.homeSide}>
            {isWide && (
              <View style={{ marginTop: spacing.xl }}>
                {shortcut(leaveText, openLeave)}
                {hasPayroll && shortcut('Slip gaji', () => setActiveTab('slip'))}
              </View>
            )}
            {weekBlock}
          </View>
        </View>
      </ScrollView>
    </View>
  );

  const renderKalenderTab = () => (
    <ScrollView
      refreshControl={refreshControl}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.page, isWide && styles.pageWide]}
    >
      <View style={styles.pageHead}>
        <Text style={styles.pageTitle} accessibilityRole="header">Kalender</Text>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => {
            select();
            printAttendanceSlip({
              user,
              year: calYear,
              month: calMonth,
              records: userHistory,
              schedule: reportSchedule,
            });
          }}
          style={styles.sectionAction}
          accessibilityRole="button"
        >
          <Text style={styles.linkText}>Cetak bulan ini</Text>
        </TouchableOpacity>
      </View>

      <Card style={isWide ? styles.calWide : undefined}>
        <View style={isWide && { flex: 3, minWidth: 0 }}>
        <MonthAttendanceCalendar
          attendances={userHistory}
          year={calYear}
          month={calMonth}
          userCreatedAt={user.createdAt}
          schedule={reportSchedule}
          isOff={isOffDay}
          onMonthChange={(y, m) => {
            setCalYear(y);
            setCalMonth(m);
            setCalDay(null);
          }}
          selectedDay={calDay}
          onSelectDay={(d) => setCalDay((prev) => (prev === d ? null : d))}
        />
        </View>
        {isWide && calDay === null && (
          <View style={[styles.calDetail, styles.calDetailWide]}>
            <Text style={styles.empty}>Pilih tanggal untuk melihat jam absen hari itu.</Text>
          </View>
        )}
        {calDay !== null && (
          <View style={[styles.calDetail, isWide && styles.calDetailWide]}>
            <Text style={styles.sectionTitle}>
              {calDay}{' '}
              {new Date(calYear, calMonth, 1).toLocaleDateString('id-ID', {
                month: 'long',
                year: 'numeric',
              })}
            </Text>
            {(() => {
              const key = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(calDay).padStart(2, '0')}`;
              const dayLogs = userHistory.filter((r) => r.date === key);
              const holidayName = isOffDay(key) ? getHolidayName(key) : null;
              if (dayLogs.length === 0) {
                if (holidayName) {
                  return (
                    <Text style={[styles.empty, { color: colors.dangerInk }]}>Libur nasional: {holidayName}</Text>
                  );
                }
                if (isOffDay(key)) {
                  return <Text style={styles.empty}>{isWeekendDateString(key) ? 'Hari libur akhir pekan (Sabtu/Minggu).' : 'Libur sesuai jadwal shift.'}</Text>;
                }
                const joinDate = user.createdAt ? user.createdAt.slice(0, 10) : null;
                if (joinDate && key < joinDate) {
                  return <Text style={styles.empty}>Belum terdaftar sebagai karyawan pada tanggal ini.</Text>;
                }
                return <Text style={styles.empty}>Tidak ada presensi di tanggal ini.</Text>;
              }
              return dayLogs.map(renderLogRow);
            })()}
          </View>
        )}
      </Card>
    </ScrollView>
  );

  const renderIzinTab = () => {
    const form = (
          <LeaveRequestForm
            key={`${leaveCategory}-${leaveFormRun}`}
            initialCategory={leaveCategory}
            onCategoryChange={setLeaveCategory}
            onSubmit={async (data) => {
              await handleLeaveFormSubmit(data);
              setLeaveViewMode('list');
              setLeaveFormRun((n) => n + 1);
            }}
            onBack={isWide ? undefined : () => setLeaveViewMode('list')}
            loading={submitting}
            leaveQuota={leaveQuota}
            leaveText={leaveText}
            leaveUsedFor={leaveUsedFor}
            isOff={isOffDay}
          />
    );
    if (leaveViewMode === 'create' && !isWide) return <View style={{ flex: 1 }}>{form}</View>;

    // Yang menunggu di atas, sisanya tetap dari yang terbaru
    const waiting = userLeaves.filter((r) => r.approvalStatus === 'pending');
    const sorted = [...waiting, ...userLeaves.filter((r) => r.approvalStatus !== 'pending')];
    const shownLeaves = showAllLeaves ? sorted : sorted.slice(0, Math.max(10, waiting.length));

    const list = (
      <ScrollView
        style={isWide && { flex: 1 }}
        refreshControl={refreshControl}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.page, isWide && styles.izinPage]}
      >
        <View style={styles.pageHead}>
          <Text style={styles.pageTitle} accessibilityRole="header">Pengajuan</Text>
          {!isWide && <Text style={styles.body}>{leaveText}</Text>}
        </View>

        {!isWide && (
          <Button
            title="Buat pengajuan"
            onPress={() => {
              setLeaveCategory('izin');
              setLeaveViewMode('create');
            }}
            style={{ marginBottom: spacing.lg }}
          />
        )}

        {sorted.length === 0 ? (
          <Text style={styles.empty}>Belum ada pengajuan. Izin, sakit, telat, dan lembur yang Anda kirim muncul di sini.</Text>
        ) : (
          <Card>
            {shownLeaves.map((item, i) => {
              const kind = leaveKind(item);
              const isTelat = kind === 'telat';
              const title = isTelat
                ? 'Izin telat'
                : kind === 'izin' && item.reason?.includes('SETENGAH HARI')
                ? 'Izin setengah hari'
                : { izin: 'Izin', sakit: 'Sakit', lembur: 'Lembur' }[kind];
              return (
                <View key={item.id} style={[styles.request, i === 0 && styles.requestFirst]}>
                  <View style={styles.leaveHead}>
                    <Text style={styles.logTitle}>{title}, {dateRange(item)}</Text>
                    <ApprovalStatusText item={item} />
                  </View>
                  {item.reason ? <Text style={styles.body}>{plainReason(item.reason)}</Text> : null}
                  {item.reviewNote ? <Text style={styles.body}>Catatan admin: {item.reviewNote}</Text> : null}
                  <Text style={styles.logSub}>
                    Dikirim {formatLogDate(item.createdAt || item.clockInTime)}, {formatLogTime(item.createdAt || item.clockInTime)}
                  </Text>
                  <View style={styles.requestActions}>
                    {item.documentUrl || item.photoUrl ? (
                      <TouchableOpacity style={styles.sectionAction} onPress={() => setSelectedLog(item)} accessibilityRole="button">
                        <Text style={styles.linkText}>{item.documentUrl ? 'Lihat surat' : 'Lihat foto'}</Text>
                      </TouchableOpacity>
                    ) : null}
                    {(item.endDate || item.date) >= todayStr && item.approvalStatus !== 'rejected' && !isTelat && (
                      <TouchableOpacity
                        style={styles.sectionAction}
                        accessibilityRole="button"
                        onPress={() => {
                          openAppDialog({
                            title: 'Batalkan pengajuan ini?',
                            message: 'Pengajuan dibatalkan mulai hari ini. Hari yang sudah lewat tetap tercatat.',
                            icon: 'calendar',
                            variant: 'primary',
                            singleButton: false,
                            confirmText: 'Batalkan pengajuan',
                            cancelText: 'Kembali',
                            onConfirm: () => handleCancelLeaveAndClockIn(item.id),
                          });
                        }}
                      >
                        <Text style={[styles.linkText, { color: colors.danger }]}>Batalkan</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
            {shownLeaves.length < sorted.length && (
              <TouchableOpacity style={styles.sectionAction} onPress={() => { select(); setShowAllLeaves(true); }} accessibilityRole="button">
                <Text style={styles.linkText}>Lihat {sorted.length - shownLeaves.length} pengajuan lama</Text>
              </TouchableOpacity>
            )}
          </Card>
        )}

        {hasAnyShift && (
          <ShiftSwapPanel user={user} shifts={companyShifts} swaps={mySwaps} onChanged={loadSwaps} />
        )}
      </ScrollView>
    );
    if (!isWide) return list;
    return (
      <View style={styles.izinWide}>
        {list}
        <View style={{ flex: 1, minWidth: 0 }}>{form}</View>
      </View>
    );
  };

  const approvedOvertimeDates = useMemo(() => {
    const set = new Set<string>();
    userLeaves.forEach((l) => {
      if (l.approvalStatus === 'approved' && l.reason && l.reason.includes('[LEMBUR]')) {
        set.add((l.startDate || l.date).slice(0, 10));
      }
    });
    return Array.from(set);
  }, [userLeaves]);

  const renderKegiatanTab = () => (
    <View style={{ flex: 1 }}>
      <UserActivitiesScreen
        user={user}
        workEndTime={workEndStr}
        approvedOvertimeDates={approvedOvertimeDates}
        isOff={isOffDay}
      />
    </View>
  );

  const renderProfilTab = () => (
    <View style={{ flex: 1 }}>
      <ProfileScreen
        user={user}
        onBack={() => setActiveTab('presensi')}
        onLogout={confirmLogout}
        onUpdateUser={onUpdateUser}
        isBottomSheet
      />
    </View>
  );

  const nav = (
    <BottomNavBar
      wide={isWide}
      activeTab={activeTab === 'slip' ? 'profil' : activeTab}
      onTabChange={(tab) => {
        setShowProfileDrawer(false);
        setActiveTab(tab);
      }}
      userName={user.fullName}
      userAvatarUrl={user.avatarUrl}
      brand={user}
      isProfileOpen={showProfileDrawer && !isWide}
      onProfilePress={isWide ? undefined : () => setShowProfileDrawer((prev) => !prev)}
    >
      <LeaderboardButton rank={myRank} onPress={() => setShowLeaderboard(true)} color={colors.ink} />
      <NotificationBell userId={user.id} onOpen={openNotification} />
    </BottomNavBar>
  );

  return (
    <View style={styles.outer}>
      {isWide && nav}
      {activeTab === 'presensi' && renderPresensiTab()}
      {activeTab === 'kegiatan' && renderKegiatanTab()}
      {activeTab === 'kalender' && renderKalenderTab()}
      {activeTab === 'izin' && renderIzinTab()}

      {activeTab === 'profil' && renderProfilTab()}
      {activeTab === 'slip' && (
        <ScrollView contentContainerStyle={[styles.page, isWide && styles.pageWide]}>
          <View style={styles.pageHead}>
            <Text style={styles.pageTitle} accessibilityRole="header">Slip gaji</Text>
          </View>
          <Card>
            <PayslipList user={user} openLatest />
          </Card>
        </ScrollView>
      )}
      {!isWide && nav}

      <LeaderboardModal
        visible={showLeaderboard}
        onClose={() => setShowLeaderboard(false)}
        user={user}
        rows={leaderRows}
        history={leaderHistory}
        boards={leaderBoards}
      />

      {/* 3/4 Height Profile Bottom Sheet with Darkened Backdrop */}
      {showProfileDrawer && !isWide && (
        <View style={styles.profileDrawerBackdrop}>
          <TouchableOpacity
            activeOpacity={1}
            style={StyleSheet.absoluteFill}
            onPress={() => setShowProfileDrawer(false)}
          />
          <View style={[styles.profileDrawerSheet, neoShadow.lg]}>
            <View style={styles.drawerHeaderRow}>
              <Text style={styles.sectionTitle}>Profil</Text>
              <TouchableOpacity
                onPress={() => setShowProfileDrawer(false)}
                style={styles.drawerCloseBtn}
                accessibilityRole="button"
                accessibilityLabel={t('Tutup profil')}
              >
                <Feather name="x" size={22} color={colors.ink} />
              </TouchableOpacity>
            </View>

            {/* Profile Content */}
            <View style={{ flex: 1 }}>
              <ProfileScreen
                user={user}
                onBack={() => setShowProfileDrawer(false)}
                onLogout={confirmLogout}
                onUpdateUser={onUpdateUser}
                isBottomSheet={true}
              />
            </View>
          </View>
        </View>
      )}

      <CameraModal
        visible={cameraVisible}
        onClose={() => {
          setCameraVisible(false);
          setPendingLeaveData(null);
        }}
        onConfirmPhoto={handleConfirmPhotoSubmit}
        faceScan={!pendingLeaveData && user.role === 'employee' && user.companyAddons?.includes('face') ? (user.faceEnrolled ? 'verify' : 'enroll') : undefined}
        attendanceTypeLabel={`Absen ${mode}, ${place === 'kantor' ? (nearestOffice?.officeName || 'kantor') : 'di luar kantor'}`}
        stamp={{
          title: mode === 'masuk' ? 'Masuk' : 'Pulang',
          color: mode === 'masuk' ? colors.masuk : colors.pulang,
          place:
            place === 'kantor'
              ? (nearestOffice?.officeName || 'Kantor') + (currentDistance !== null ? `, ${formatDistance(currentDistance)} dari titik kantor` : '')
              : 'Di luar kantor',
          name: user.fullName,
        }}
      />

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

      <ConfirmDialog
        visible={dialogConfig.visible}
        onClose={closeAppDialog}
        onConfirm={() => {
          // Tutup dulu: onConfirm boleh membuka dialog berikutnya
          closeAppDialog();
          dialogConfig.onConfirm?.();
        }}
        title={dialogConfig.title}
        message={dialogConfig.message}
        confirmText={dialogConfig.confirmText}
        cancelText={dialogConfig.cancelText}
        icon={dialogConfig.icon}
        variant={dialogConfig.variant}
        singleButton={dialogConfig.singleButton}
      />

      <Modal visible={!!receipt} onClose={closeReceipt} title={`Absen ${receipt?.session || ''} tersimpan`}>
        {receipt && (
          <View>
            <Image source={{ uri: receipt.photo }} style={styles.receiptPhoto} resizeMode="contain" accessibilityLabel={t('Foto absen Anda')} />
            {receiptLog ? (
              <View style={styles.facts}>
                {(
                  [
                    // Di web jam dan tempat sudah ada di stempel foto
                    ['Jam ' + receipt.session, Platform.OS === 'web' ? null : formatLogTime(receiptLog.clockInTime) + ' WIB'],
                    ['Status', receipt.session === 'pulang' || isOffDay(receipt.date) ? null : receiptLate ? `Telat ${duration(receiptLate)}` : 'Tepat waktu'],
                    ['Tempat', Platform.OS === 'web' ? null : receiptLog.type === 'daring' ? 'Di luar kantor' : receiptLog.officeName],
                    ['Jam pulang', receipt.session === 'masuk' && !isOffDay(receipt.date) ? workEndStr + ' WIB' : null],
                  ] as Array<[string, string | null | undefined]>
                ).map(([label, value]) =>
                  value ? (
                    <View key={label} style={styles.fact}>
                      <Text style={styles.factLabel}>{label}</Text>
                      <Text style={styles.factValue}>{value}</Text>
                    </View>
                  ) : null
                )}
              </View>
            ) : null}
            <Button title="Selesai" onPress={closeReceipt} />
          </View>
        )}
      </Modal>

      {/* Detail log + foto bukti */}
      <Modal visible={!!selectedLog} onClose={() => setSelectedLog(null)} title="Rincian presensi">
        {selectedLog && (
          <ScrollView showsVerticalScrollIndicator={false}>
          <View>
            <View style={styles.leaveHead}>
              <Text style={styles.sectionTitle}>
                {selectedLog.sessionType === 'izin_sakit' || selectedLog.type === 'izin_sakit'
                  ? { izin: 'Izin', sakit: 'Sakit', telat: 'Izin telat', lembur: 'Pengajuan lembur' }[leaveKind(selectedLog)]
                  : `${isOffDay(selectedLog.date) ? 'Lembur, absen' : 'Absen'} ${selectedLog.sessionType === 'pulang' ? 'pulang' : 'masuk'}`}
              </Text>
              {selectedLog.type === 'izin_sakit' ? <ApprovalStatusText item={selectedLog} /> : <Badge type={selectedLog.type} />}
            </View>
            <View style={styles.facts}>
              {(
                [
                  ['Waktu', `${formatLogDate(selectedLog.clockInTime)}, ${formatLogTime(selectedLog.clockInTime)} WIB`],
                  ['Kantor', selectedLog.officeName],
                  ['Jarak ke kantor', selectedLog.distanceMeters ? `${selectedLog.distanceMeters} meter` : null],
                  ['Catatan', selectedLog.reason ? plainReason(selectedLog.reason) : null],
                ] as Array<[string, string | null | undefined]>
              ).map(([label, value]) =>
                value ? (
                  <View key={label} style={styles.fact}>
                    <Text style={styles.factLabel}>{label}</Text>
                    <Text style={styles.factValue}>{value}</Text>
                  </View>
                ) : null
              )}
              {selectedLog.latitude != null && selectedLog.longitude != null ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => Linking.openURL(`https://www.google.com/maps?q=${selectedLog.latitude},${selectedLog.longitude}`).catch(() => {})}
                  style={styles.sectionAction}
                  accessibilityRole="link"
                >
                  <Text style={styles.linkText}>Lihat lokasi di peta</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {selectedLog.photoUrl ? (
              <View style={{ marginBottom: spacing.md }}>
                <Image
                  source={{ uri: resolveMediaUrl(selectedLog.photoUrl) || selectedLog.photoUrl }}
                  style={styles.fullPhoto}
                  resizeMode="contain"
                  accessibilityLabel={t('Foto bukti presensi')}
                />
                {resolveMediaUrl(selectedLog.photoUrl) ? (
                  <TouchableOpacity
                    onPress={() => Linking.openURL(resolveMediaUrl(selectedLog.photoUrl)!).catch(() => {})}
                    style={styles.sectionAction}
                    accessibilityRole="link"
                  >
                    <Text style={styles.linkText}>Buka foto ukuran penuh</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : (
              <Text style={styles.empty}>Tidak ada foto untuk catatan ini.</Text>
            )}
            {selectedLog.documentUrl ? (
              <View style={{ marginBottom: spacing.md }}>
                {/\.(png|jpe?g|webp|gif)(\?|#|$)/i.test(selectedLog.documentUrl) ? (
                  <Image source={{ uri: selectedLog.documentUrl }} style={styles.fullPhoto} resizeMode="contain" accessibilityLabel={t('Surat izin atau sakit')} />
                ) : (
                  <Button
                    variant="outline"
                    title="Buka surat"
                    onPress={() => Linking.openURL(selectedLog.documentUrl as string).catch(() => {
                      Alert.alert('Gagal', 'Surat tidak bisa dibuka.');
                    })}
                  />
                )}
              </View>
            ) : null}

            {(selectedLog.type === 'izin_sakit' || selectedLog.sessionType === 'izin_sakit') && (
              <Button
                variant="outline"
                title="Batalkan pengajuan ini"
                textColor={colors.danger}
                onPress={() => {
                  const targetId = selectedLog.id;
                  setSelectedLog(null);
                  openAppDialog({
                    title: 'Batalkan pengajuan?',
                    message: 'Pengajuan ini dihapus dan Anda bisa absen kerja seperti biasa.',
                    icon: 'alert-triangle',
                    variant: 'danger',
                    singleButton: false,
                    confirmText: 'Batalkan pengajuan',
                    cancelText: 'Kembali',
                    onConfirm: () => handleCancelLeaveAndClockIn(targetId),
                  });
                }}
              />
            )}
          </View>
          </ScrollView>
        )}
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  outer: { flex: 1, backgroundColor: colors.background },
  toast: {
    position: 'absolute',
    top: 12,
    left: 16,
    right: 16,
    zIndex: 50,
    maxWidth: 480,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.secondary,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  toastText: { flex: 1, fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },

  hero: { backgroundColor: colors.primary, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xl },
  heroWide: { paddingHorizontal: 32, paddingTop: 40, paddingBottom: 40 },
  heroInner: { width: '100%', maxWidth: 1116, alignSelf: 'center' },
  heroSplit: { flexDirection: 'row', alignItems: 'stretch', gap: 56 },
  heroClock: { flex: 1, minWidth: 0, justifyContent: 'space-between' },
  actionPanel: { width: 460, padding: 28, borderRadius: radius.xl, backgroundColor: colors.surface },
  heroLinks: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, marginTop: spacing.sm, marginBottom: -spacing.md },
  heroLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  heroLinkText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.surface },
  heroTop: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  hello: { flex: 1, minWidth: 0, fontSize: fontSize.md, fontWeight: '500', color: colors.surface },
  clock: { fontSize: fontSize.display, lineHeight: 72, fontWeight: '700', color: colors.surface, fontVariant: ['tabular-nums'], marginTop: spacing.xs },
  heroDate: { fontSize: fontSize.sm, color: colors.surface },

  home: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: spacing.lg, paddingBottom: 40 },
  homeWide: { maxWidth: 1180, flexDirection: 'row', gap: 56, paddingTop: spacing.sm, paddingHorizontal: 32 },
  homeMain: { flex: 1, minWidth: 0 },
  homeSide: { width: 460 },
  status: { fontSize: fontSize.lg, lineHeight: 28, fontWeight: '600', color: colors.ink },
  statusSub: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, marginTop: 4 },
  fieldLabel: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginTop: spacing.lg, marginBottom: spacing.xs },
  fieldError: { fontSize: fontSize.sm, color: colors.dangerInk, marginTop: 6 },
  placeRow: { flexDirection: 'row', gap: spacing.sm },
  place: {
    flex: 1,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  placeOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  placeText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.muted },
  placeTextOn: { color: colors.primaryDark, fontWeight: '600' },
  reasonInput: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    fontSize: fontSize.md,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  stamps: { gap: spacing.sm, marginTop: spacing.md },
  stamp: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  stampLabel: { flex: 1, fontSize: fontSize.lg, fontWeight: '600' },
  stampNote: { fontSize: fontSize.sm, fontVariant: ['tabular-nums'] },
  stampTime: { fontSize: fontSize.lg, fontWeight: '700' },
  link: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xs },
  shortcut: { marginTop: 0, borderTopWidth: 1, borderTopColor: colors.border },
  linkText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.primaryDark },

  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xl, marginBottom: spacing.sm },
  sectionTitle: { fontSize: fontSize.lg, fontWeight: '600', color: colors.ink },
  sectionAction: { minHeight: 44, justifyContent: 'center' },
  map: { borderRadius: radius.lg, overflow: 'hidden' },
  empty: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, paddingVertical: spacing.sm },

  logRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  logThumb: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.surfaceSoft },
  logTitle: { flexShrink: 1, fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  logSub: { fontSize: fontSize.xs, lineHeight: 19, color: colors.muted, marginTop: 2 },
  logTime: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  body: { fontSize: fontSize.sm, lineHeight: 22, color: colors.ink, marginTop: 4 },

  leaveNow: { marginTop: spacing.md, paddingVertical: spacing.sm, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  leaveHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },

  page: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: spacing.lg, paddingBottom: 40 },
  pageWide: { maxWidth: 1180, paddingHorizontal: 32, paddingTop: 40 },
  calWide: { flexDirection: 'row', gap: 40, padding: 32 },
  calDetailWide: { flex: 2, minWidth: 0, marginTop: 0, paddingTop: 0, borderTopWidth: 0, borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: 40 },
  izinWide: { flex: 1, width: '100%', maxWidth: 1180, alignSelf: 'center', flexDirection: 'row', gap: 56, paddingHorizontal: 32 },
  izinPage: { maxWidth: undefined, paddingHorizontal: 0, paddingTop: 40 },
  pageHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 44, marginBottom: spacing.md },
  pageTitle: { fontSize: fontSize.xxl, fontWeight: '600', color: colors.ink },
  calDetail: { marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, gap: spacing.xs },

  request: { paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  requestFirst: { borderTopWidth: 0, paddingTop: 0 },
  requestActions: { flexDirection: 'row', gap: spacing.xl },

  facts: { marginTop: spacing.sm, marginBottom: spacing.sm },
  fact: { flexDirection: 'row', gap: spacing.md, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  factLabel: { width: 120, fontSize: fontSize.sm, color: colors.muted },
  factValue: { flex: 1, fontSize: fontSize.sm, lineHeight: 22, color: colors.ink },
  receiptPhoto: { width: '100%', height: 340 },
  fullPhoto: { width: '100%', height: 420, borderRadius: radius.lg, backgroundColor: colors.surfaceSoft },

  profileDrawerBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    zIndex: 120,
    justifyContent: 'flex-end',
  },
  profileDrawerSheet: {
    height: '88%',
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
  },
  drawerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    minHeight: 60,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  drawerCloseBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
