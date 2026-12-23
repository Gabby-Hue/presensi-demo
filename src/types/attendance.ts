export type UserRole = 'superadmin' | 'admin' | 'employee';

export interface Company {
  id: string;
  name: string;
  createdAt?: string;
  planCode: string;
  /** User di atas kuota paket, ditagih per bulan. */
  extraUsers: number;
  /** Fitur berbayar terpisah, misalnya 'payroll'. */
  addons: string[];
  officeCount: number;
  /** Kode link login: ?pt=slug */
  slug?: string;
  logoUrl?: string;
  /** Nomor yang ditampilkan di login untuk lupa kata sandi. */
  adminPhone?: string;
}

export interface Plan {
  code: string;
  name: string;
  pricePerUser: number;
  maxUsers: number;
  maxOffices: number;
}

export interface PlanUsage {
  planName: string;
  users: number;
  maxUsers: number;
  offices: number;
  maxOffices: number;
}

export interface DepartmentItem {
  id: string;
  name: string;
  companyId?: string | null;
  employeeCount: number;
  createdAt?: string;
}

export type AttendanceType = 'luring' | 'daring' | 'izin_sakit';

export type SessionType = 'masuk' | 'pulang' | 'izin_sakit';

export type AttendanceStatus = 'hadir' | 'izin' | 'sakit';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  department?: string;
  companyId?: string | null;
  companyName?: string;
  companyAddons?: string[];
  companyLogoUrl?: string;
  avatarUrl?: string;
  createdBy?: string | null;
  phoneNumber?: string;
  /** YYYY-MM-DD */
  birthDate?: string;
  address?: string;
  emergencyContact?: string;
  deviceModel?: string;
  deviceId?: string;
  faceEnrolled?: boolean;
  createdAt?: string;
  /** Data lama: shift tetap. Sekarang jadwal diatur lewat shiftSchedule saja. */
  shiftId?: string | null;
  /** Jadwal per hari ("0"=Minggu … "6"=Sabtu -> id shift / 'off' libur / null jam kantor). Hari tanpa kunci ikut shiftId. */
  shiftSchedule?: Record<string, string | null> | null;
  /** Jadwal lama, urut tanggal: berlaku untuk tanggal sebelum `before`. Ditulis trigger database. */
  shiftHistory?: { before: string; shiftId: string | null; shiftSchedule: Record<string, string | null> | null; shifts: WorkShift[] }[];
  /** Jatah cuti (izin) per tahun dalam hari. Kosong = default 12. */
  leaveQuota?: number | null;
  /** Lama kerja khusus dalam menit (mis. 600 = 10 jam). Kosong = ikut shift / jam kantor. */
  workMinutes?: number | null;
  /** (hanya di aplikasi) shift per tanggal dari tukar shift yang disetujui: tanggal -> id shift. */
  shiftOverrides?: Record<string, string | null>;
}

export type ShiftSwapStatus = 'pending_admin' | 'approved' | 'rejected' | 'cancelled';

export interface ShiftSwap {
  id: string;
  companyId?: string | null;
  department?: string | null;
  requesterId: string;
  partnerId: string;
  swapDate: string; // YYYY-MM-DD
  requesterShiftId?: string | null;
  partnerShiftId?: string | null;
  /** Pihak itu libur di swapDate sebelum ditukar. */
  requesterOff: boolean;
  partnerOff: boolean;
  note?: string | null;
  status: ShiftSwapStatus;
  decidedBy?: string | null;
  decidedAt?: string | null;
  createdAt: string;
}

export interface WorkShift {
  id: string;
  companyId?: string | null;
  department: string;
  name: string;
  startTime: string;
  endTime: string;
  lateDeadline: string;
  color?: 'biru' | 'kuning' | 'oranye' | 'hijau' | 'ungu' | 'toska' | 'cokelat' | 'abu' | null; // kosong = belum dipilih
}

export interface OfficeSettings {
  id: string;
  officeName: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  color: string;
  companyId?: string | null;
  workStartTime?: string;
  workEndTime?: string;
  lateDeadline?: string;
  /** Jam lama, urut tanggal: berlaku untuk tanggal sebelum `before`. Dibaca lewat scheduleFor. */
  hoursHistory?: { before: string; workStartTime: string; workEndTime: string; lateDeadline: string }[];
  address?: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  type: AttendanceType;
  sessionType: SessionType;
  status: AttendanceStatus;
  date: string; // YYYY-MM-DD
  clockInTime: string; // ISO string
  companyId?: string | null;
  latitude?: number;
  longitude?: number;
  distanceMeters?: number;
  officeName?: string;
  officeColor?: string | null;
  reason?: string;
  startDate?: string;
  endDate?: string;
  photoUrl?: string;
  documentUrl?: string;
  createdAt: string;
  approvalStatus: ApprovalStatus;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
}

export interface LocationCoords {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  userRole: string;
  companyId?: string | null;
  companyName?: string | null;
  action: string;
  description?: string | null;
  createdAt: string;
}

export interface ActivityRecord {
  id: string;
  userId: string;
  userName: string;
  companyId?: string | null;
  projectCode: string;
  projectName?: string;
  activityDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  durationMinutes: number;
  description: string;
  isOvertime?: boolean;
  overtimeStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  latitude?: number | null;
  longitude?: number | null;
  locationAddress?: string | null;
  photoUrl?: string | null;
  createdAt: string;
}

export interface ProjectSummaryItem {
  projectCode: string;
  projectName: string;
  totalMinutes: number;
  totalHours: number;
  totalLogs: number;
  totalContributors: number;
  contributors: string[];
}

export interface ActivitySummary {
  totalHours: number;
  totalLogs: number;
  projectCount: number;
  projects: ProjectSummaryItem[];
}

export interface LoginLog {
  id: number;
  userId: string;
  role: string;
  userName: string;
  device?: string;
  at: string;
  companyName?: string;
}
