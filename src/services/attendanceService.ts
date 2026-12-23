import { SAMPLE_EMAIL } from '../utils/setup';
import { SHIFT_COLOR_KEYS } from '../utils/shifts';
import { supabase, signUpClient } from '../lib/supabase';
import {
  ApprovalStatus,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceType,
  DepartmentItem,
  OfficeSettings,
  SessionType,
  UserProfile,
  WorkShift,
  ShiftSwap,
  ShiftSwapStatus,
  Company,
  Plan,
  PlanUsage,
  LoginLog,
} from '../types/attendance';
import { getDeviceInfo } from './deviceService';
import { todayWIB } from '../utils/dates';
import { OFF } from '../utils/shifts';

let currentOfficeSettings: OfficeSettings = {
  id: '00000000-0000-0000-0000-000000000001',
  officeName: 'Kantor Utama',
  latitude: -6.2088,
  longitude: 106.8456,
  radiusMeters: 150,
  color: '#2196F3',
  updatedAt: new Date().toISOString(),
};

let cachedOffices: OfficeSettings[] = [currentOfficeSettings];

const FIXED_OFFICE_ID = '00000000-0000-0000-0000-000000000001';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(v?: string | null): boolean {
  return typeof v === 'string' && UUID_REGEX.test(v);
}

const isValidCoords = (lat: number, lng: number) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180; // NaN ikut ditolak

function isHexColor(v: any): boolean {
  return typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v);
}

function mapUser(u: any): UserProfile {
  return {
    id: String(u.id),
    email: u.email,
    fullName: u.full_name || u.fullName || '',
    role: u.role || 'employee',
    department: u.department || 'None',
    companyId: u.company_id != null ? String(u.company_id) : (u.companyId != null ? String(u.companyId) : null),
    companyName: u.companies?.name || u.company_name || u.companyName || undefined,
    companyAddons: u.companies?.addons || u.companyAddons || [],
    companyLogoUrl: u.companies?.logo_url || u.companyLogoUrl || undefined,
    avatarUrl: u.avatar_url || u.avatarUrl || undefined,
    createdBy: u.created_by != null ? String(u.created_by) : null,
    phoneNumber: u.phone_number || u.phoneNumber || undefined,
    birthDate: u.birth_date || u.birthDate || undefined,
    address: u.address || undefined,
    emergencyContact: u.emergency_contact || u.emergencyContact || undefined,
    deviceModel: u.device_model || u.deviceModel || undefined,
    deviceId: u.device_id || u.deviceId || undefined,
    faceEnrolled: Array.isArray(u.face_descriptor) || !!u.faceEnrolled,
    createdAt: u.created_at || u.createdAt,
    shiftId: u.shift_id != null ? String(u.shift_id) : null,
    shiftSchedule: u.shift_schedule || null,
    shiftHistory: (u.shift_history || []).map((h: any) => ({ before: h.before, shiftId: h.shift_id, shiftSchedule: h.schedule, shifts: h.shifts.map(mapShift) })),
    leaveQuota: u.leave_quota ?? null,
    workMinutes: u.work_minutes ?? null,
  };
}

function mapSwap(s: any): ShiftSwap {
  return {
    id: String(s.id),
    companyId: s.company_id ?? null,
    department: s.department ?? null,
    requesterId: String(s.requester_id),
    partnerId: String(s.partner_id),
    swapDate: String(s.swap_date).slice(0, 10),
    requesterShiftId: s.requester_shift_id ?? null,
    partnerShiftId: s.partner_shift_id ?? null,
    requesterOff: !!s.requester_off,
    partnerOff: !!s.partner_off,
    note: s.note ?? null,
    status: s.status,
    decidedBy: s.decided_by ?? null,
    decidedAt: s.decided_at ?? null,
    createdAt: s.created_at,
  };
}

function mapShift(s: any): WorkShift {
  return {
    id: String(s.id),
    companyId: s.company_id != null ? String(s.company_id) : null,
    department: s.department,
    name: s.name,
    startTime: s.start_time,
    endTime: s.end_time,
    lateDeadline: s.late_deadline,
    color: SHIFT_COLOR_KEYS.find((k) => k === s.color) || null,
  };
}

function mapOffice(o: any): OfficeSettings {
  return {
    id: String(o.id),
    officeName: o.office_name || o.officeName || 'Kantor',
    latitude: Number(o.latitude),
    longitude: Number(o.longitude),
    radiusMeters: Number(o.radius_meters || o.radiusMeters || 150),
    color: isHexColor(o.color) ? o.color : '#2196F3',
    companyId: o.company_id != null ? String(o.company_id) : (o.companyId != null ? String(o.companyId) : null),
    workStartTime: o.work_start_time || o.workStartTime || '08:00',
    workEndTime: o.work_end_time || o.workEndTime || '17:00',
    lateDeadline: o.late_deadline || o.lateDeadline || '10:00',
    address: o.address || undefined,
    updatedAt: o.updated_at || o.updatedAt || new Date().toISOString(),
  };
}

/** Jam lama tiap kantor. Kantor pertama adalah patokan laporan, jadi ia memakai jam patokan saat itu walau kantornya berbeda. */
function withHoursHistory(rows: any[]): OfficeSettings[] {
  return rows.map((o, i) => {
    const past: any[] = o.companies?.office_hours_history || [];
    const first = rows.findIndex((x) => x.company_id === o.company_id) === i;
    return {
      ...mapOffice(o),
      hoursHistory: [...past]
        .sort((a, b) => a.before.localeCompare(b.before))
        .map((h) => {
          const was = mapOffice((!first && h.offices.find((x: any) => x.id === o.id)) || h.offices[0]);
          return { before: h.before, workStartTime: was.workStartTime!, workEndTime: was.workEndTime!, lateDeadline: was.lateDeadline! };
        }),
    };
  });
}

function mapRecord(r: any): AttendanceRecord {
  const cleanDate = r.date
    ? String(r.date).slice(0, 10)
    : r.clock_in_time || r.clockInTime
    ? String(r.clock_in_time || r.clockInTime).slice(0, 10)
    : '';

  return {
    id: String(r.id),
    userId: String(r.user_id || r.userId || r.user_email || r.userEmail),
    userName: r.user_name || r.userName || '',
    userEmail: r.user_email || r.userEmail || '',
    type: r.type,
    sessionType: r.session_type || r.sessionType || 'masuk',
    status: r.status,
    date: cleanDate,
    clockInTime: r.clock_in_time || r.clockInTime || new Date().toISOString(),
    companyId: r.company_id != null ? String(r.company_id) : (r.companyId != null ? String(r.companyId) : null),
    latitude: r.latitude != null ? Number(r.latitude) : undefined,
    longitude: r.longitude != null ? Number(r.longitude) : undefined,
    distanceMeters: r.distance_meters != null ? Number(r.distance_meters) : (r.distanceMeters != null ? Number(r.distanceMeters) : undefined),
    officeName: r.office_name || r.officeName || undefined,
    officeColor: r.office_color || r.officeColor || null,
    reason: r.reason || undefined,
    startDate: r.start_date ? String(r.start_date).slice(0, 10) : (r.startDate ? String(r.startDate).slice(0, 10) : undefined),
    endDate: r.end_date ? String(r.end_date).slice(0, 10) : (r.endDate ? String(r.endDate).slice(0, 10) : undefined),
    photoUrl: r.photo_url || r.photoUrl || undefined,
    documentUrl: r.document_url || r.documentUrl || undefined,
    createdAt: r.created_at || r.createdAt || new Date().toISOString(),
    approvalStatus: (r.approval_status || r.approvalStatus || 'approved') as ApprovalStatus,
    reviewedBy: r.reviewed_by != null ? String(r.reviewed_by) : (r.reviewedBy != null ? String(r.reviewedBy) : null),
    reviewedAt: r.reviewed_at || r.reviewedAt || null,
    reviewNote: r.review_note || r.reviewNote || null,
  };
}

function isValidEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

function toAuthEmail(raw: string): { authEmail: string; mapped: boolean } {
  const t = raw.trim().toLowerCase();
  if (isValidEmail(t)) return { authEmail: t, mapped: false };
  if (!t.includes('@')) return { authEmail: `${t}@epresensi.com`, mapped: true };
  const [local, domain] = t.split('@');
  const dom = domain.includes('.') ? domain : `${domain}.com`;
  return { authEmail: `${local}@${dom}`, mapped: true };
}

function translateAuthError(msgRaw: string): string {
  const m = (msgRaw || '').toLowerCase();
  if (m.includes('rate limit')) {
    return 'Terlalu banyak pendaftaran dalam waktu singkat. Tunggu beberapa menit lalu coba lagi.';
  }
  if (m.includes('invalid login credentials') || m.includes('invalid_credentials')) {
    return 'Email atau kata sandi salah.';
  }
  if (m.includes('email not confirmed') || m.includes('email_not_confirmed')) {
    return 'Email belum diverifikasi. Matikan Confirm email di Supabase atau cek inbox.';
  }
  if (m.includes('user already registered') || m.includes('already been registered')) {
    return 'Email ini sudah terdaftar. Langsung masuk, atau gunakan email lain.';
  }
  if (m.includes('password should be at least 6')) {
    return 'Kata sandi minimal 6 karakter.';
  }
  if (m.includes('invalid email') || m.includes('email_address_invalid')) {
    return 'Format email tidak valid. Gunakan email dengan @ dan domain.';
  }
  return msgRaw || 'Login gagal. Coba lagi.';
}

export class AttendanceService {
  /**
   * Login ketat via Supabase Auth + device lock untuk karyawan
   */
  static async signInWithEmail(email: string, pass: string): Promise<{ user: UserProfile | null; error: string | null }> {
    const raw = email.trim();
    const { authEmail } = toAuthEmail(raw);

    try {
      let { data, error } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: pass,
      });

      // Jika gagal dengan authEmail hasil mapping, coba cari email asli di database profiles (bisa login pakai username / nama)
      if (error && error.message) {
        try {
          const { data: matchedEmail } = await supabase.rpc('login_email_for', { identifier: raw });

          if (matchedEmail && matchedEmail.toLowerCase() !== authEmail.toLowerCase()) {
            const retryAuth = await supabase.auth.signInWithPassword({
              email: matchedEmail,
              password: pass,
            });
            if (retryAuth.data?.user && !retryAuth.error) {
              data = retryAuth.data;
              error = null;
            }
          }
        } catch {}
      }

      if (error) {
        return { user: null, error: translateAuthError(error.message) };
      }
      if (!data?.user) {
        return { user: null, error: 'Login gagal. Coba lagi.' };
      }

      const profile = await this.getCurrentProfile(data.user.id);
      if (!profile) {
        return { user: null, error: 'Akun belum terdaftar di data profil karyawan. Hubungi admin.' };
      }

      // Device lock: superadmin & admin bebas; employee dikunci ke device pertama
      // PT dengan absen wajah tidak dikunci ke perangkat: wajah yang memastikan orangnya.
      if (profile.role === 'employee' && !profile.companyAddons?.includes('face')) {
        const dev = await getDeviceInfo();
        const devId = (dev as any).deviceId ?? (dev as any).id ?? null;
        const devModel = (dev as any).modelName ?? (dev as any).model ?? null;

        if (profile.deviceId && devId && profile.deviceId !== devId) {
          await supabase.auth.signOut();
          return {
            user: null,
            error: `Akun ini terkunci pada perangkat (${profile.deviceModel || 'HP lain'}). Hubungi admin untuk reset perangkat.`,
          };
        }

        // Ikat device jika belum terikat
        if (!profile.deviceId && devId) {
          await supabase
            .from('profiles')
            .update({ device_id: devId, device_model: devModel })
            .eq('id', profile.id);
          profile.deviceId = devId;
          profile.deviceModel = devModel;
        }
      }

      if (profile.role !== 'employee') {
        const { error: logError } = await supabase.from('audit_logs').insert({
          user_id: profile.id,
          user_name: profile.fullName || 'Admin',
          user_role: profile.role,
          company_id: profile.companyId || null,
          action: 'login',
          description: 'Masuk ke aplikasi',
        });
        if (logError) console.warn('Audit login gagal dicatat:', logError.message);
      }

      // Log login; login pertama admin PT juga memulai masa aktif satu bulan.
      const dev = await getDeviceInfo().catch(() => null);
      const { error: loginLogError } = await supabase.rpc('record_login', {
        p_device: dev ? [dev.brand, dev.modelName, dev.osName].filter(Boolean).join(' ') : null,
      });
      if (loginLogError) console.warn('Log login gagal dicatat:', loginLogError.message);

      return { user: profile, error: null };
    } catch (err: any) {
      return { user: null, error: err?.message || 'Login gagal. Coba lagi.' };
    }
  }

  static async getLoginLogs(limit = 300): Promise<LoginLog[]> {
    const { data, error } = await supabase
      .from('login_logs')
      .select('id, user_id, role, user_name, device, at, companies(name)')
      .order('at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      id: r.id,
      userId: r.user_id,
      role: r.role,
      userName: r.user_name || '',
      device: r.device || undefined,
      at: r.at,
      companyName: r.companies?.name || undefined,
    }));
  }

  /** Masa aktif PT sendiri, untuk pengingat bayar di dasbor admin PT. */
  static async getMyActiveUntil(companyId: string): Promise<string | null> {
    const { data } = await supabase.from('companies').select('active_until').eq('id', companyId).maybeSingle();
    return data?.active_until ?? null;
  }

  static async signOut(): Promise<void> {
    try {
      await supabase.auth.signOut();
    } catch {}
  }

  static async getCurrentProfile(userId?: string): Promise<UserProfile | null> {
    try {
      let targetId = userId;
      if (!targetId) {
        const { data } = await supabase.auth.getSession();
        targetId = data.session?.user?.id;
      }
      if (!targetId) return null;

      const { data, error } = await supabase
        .from('profiles')
        .select('*, companies(name, addons, logo_url)')
        .eq('id', targetId)
        .maybeSingle();

      if (error || !data) return null;
      return mapUser(data);
    } catch {
      return null;
    }
  }

  /** Daftar wajah sekali. Menggantinya harus lewat reset admin (dijaga di database). */
  static async enrollFace(userId: string, face: number[]): Promise<{ success: boolean; message: string }> {
    const { error } = await supabase.from('profiles').update({ face_descriptor: face }).eq('id', userId);
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Wajah terdaftar. Absen berikutnya akan dicocokkan dengan wajah ini.' };
  }

  static async updateAvatar(userId: string, avatarUrl: string): Promise<{ success: boolean; user?: UserProfile; message?: string }> {
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ avatar_url: avatarUrl })
        .eq('id', userId);

      if (error) throw new Error(error.message);
      const user = await this.getCurrentProfile(userId);
      return { success: true, user: user || undefined };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal memperbarui foto profil.' };
    }
  }

  static async updatePersonalInfo(
    userId: string,
    info: { phoneNumber: string; birthDate: string; address: string; emergencyContact: string }
  ): Promise<{ success: boolean; user?: UserProfile; message?: string }> {
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          phone_number: info.phoneNumber || null,
          birth_date: info.birthDate || null,
          address: info.address || null,
          emergency_contact: info.emergencyContact || null,
        })
        .eq('id', userId);
      if (error) throw new Error(error.message);
      const user = await this.getCurrentProfile(userId);
      return { success: true, user: user || undefined };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal menyimpan info pribadi.' };
    }
  }

  static async createEmployeeAccount(params: {
    email: string;
    password: string;
    fullName: string;
    department?: string;
    createdBy?: string | null;
    role?: 'employee' | 'admin';
    companyId?: string | null;
  }): Promise<{ success: boolean; message: string }> {
    const cleanName = params.fullName.trim();
    const typedRaw = params.email.trim();
    if (!cleanName || !typedRaw || !params.password) {
      return { success: false, message: 'Lengkapi nama, departemen, email, dan kata sandi dulu.' };
    }
    if (params.password.length < 6) return { success: false, message: 'Kata sandi minimal 6 karakter.' };

    const { authEmail, mapped } = toAuthEmail(typedRaw);

    // Database juga menolak, tetapi di sana akun auth sudah terlanjur dibuat. Cek dulu di sini.
    if ((params.role || 'employee') === 'employee' && params.companyId) {
      const usage = await this.getPlanUsage(params.companyId);
      if (usage && usage.users >= usage.maxUsers) {
        return { success: false, message: `Kuota paket ${usage.planName} sudah penuh (${usage.maxUsers} user). Hubungi PresensiPro untuk menambah user.` };
      }
    }

    try {
      let newUserId: string | null = null;

      const { data: authData, error: authError } = await signUpClient.auth.signUp({
        email: authEmail,
        password: params.password,
        options: {
          data: {
            full_name: cleanName,
            role: params.role || 'employee',
          },
        },
      });

      if (authData?.user?.id) {
        newUserId = authData.user.id;
      }

      // Jika user sudah pernah terdaftar di auth.users (misal akun sebelumnya pernah dihapus dari profiles):
      if (!newUserId || authError) {
        const errLower = (authError?.message || '').toLowerCase();
        const isAlreadyRegistered =
          errLower.includes('already registered') ||
          errLower.includes('already been registered') ||
          errLower.includes('user_already_exists');

        if (isAlreadyRegistered || !newUserId) {
          // Cek apakah email ini benar-benar sedang dipakai oleh user AKTIF di profiles
          const { data: activeEmail } = await supabase.rpc('login_email_for', { identifier: authEmail });

          if (activeEmail) {
            return {
              success: false,
              message: `Email "${typedRaw}" sudah aktif digunakan. Gunakan email lain atau ubah data akun yang ada.`,
            };
          }

          // Akun ini pernah dihapus dari profiles sehingga tersisa di auth.users.
          // Kita klaim ulang (revive) akun ini:
          let revivedLogin = await signUpClient.auth.signInWithPassword({
            email: authEmail,
            password: params.password,
          });

          if (!revivedLogin.data?.user) {
            revivedLogin = await signUpClient.auth.signInWithPassword({
              email: authEmail,
              password: '123456',
            });
          }

          if (revivedLogin.data?.user) {
            newUserId = revivedLogin.data.user.id;
            try {
              await signUpClient.auth.updateUser({
                password: params.password,
                data: {
                  full_name: cleanName,
                  role: params.role || 'employee',
                },
              });
            } catch {}
            await signUpClient.auth.signOut();
          } else {
            return {
              success: false,
              message: translateAuthError(authError?.message || 'Email ini sudah terdaftar di sistem autentikasi.'),
            };
          }
        } else {
          return { success: false, message: translateAuthError(authError!.message) };
        }
      }

      const { error: profileError } = await supabase.from('profiles').upsert({
        id: newUserId,
        email: authEmail,
        full_name: cleanName,
        role: params.role || 'employee',
        department: params.department?.trim() || 'General',
        company_id: params.companyId || null,
        created_by: params.createdBy || null,
      });

      if (profileError) {
        return { success: false, message: `Akun auth berhasil dibuat, tapi profil gagal: ${profileError.message}` };
      }

      // Simpan salinan sandi lewat edge function supaya admin bisa melihatnya nanti.
      await this.resetUserPassword(newUserId!, params.password);

      const label = params.role === 'admin' ? 'admin cabang' : 'karyawan';
      return {
        success: true,
        message: mapped
          ? `Akun ${label} ${cleanName} (${typedRaw}) berhasil dibuat. Untuk masuk, ketik "${typedRaw}".`
          : `Akun ${label} ${cleanName} (${typedRaw}) berhasil dibuat.`,
      };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal membuat akun.' };
    }
  }

  static async updateEmployeeAccount(params: {
    id: string;
    fullName: string;
    department?: string;
    password?: string;
    leaveQuota?: number;
  }): Promise<{ success: boolean; message: string }> {
    const cleanName = params.fullName.trim();
    if (!cleanName) return { success: false, message: 'Nama tidak boleh kosong.' };

    try {
      const updateData: any = {
        full_name: cleanName,
        department: params.department?.trim() || 'General',
      };
      if (params.leaveQuota != null) updateData.leave_quota = params.leaveQuota;

      const { error } = await supabase
        .from('profiles')
        .update(updateData)
        .eq('id', params.id);

      if (error) throw new Error(error.message);
      if (params.password && params.password.length >= 6) {
        const res = await this.resetUserPassword(params.id, params.password);
        if (!res.success) return res;
      }
      return { success: true, message: `Data ${cleanName} berhasil diperbarui.` };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal memperbarui data.' };
    }
  }

  /** Khusus superadmin (dijaga trigger guard_profile_fields): pindah PT. Shift lama milik PT asal, jadi dilepas. */
  static async moveEmployeeToCompany(id: string, companyId: string, department: string): Promise<{ success: boolean; message: string }> {
    const { error } = await supabase
      .from('profiles')
      .update({ company_id: companyId, department: department.trim() || 'General', shift_id: null, shift_schedule: null })
      .eq('id', id);
    return error ? { success: false, message: error.message } : { success: true, message: 'Karyawan dipindahkan.' };
  }

  static async deleteEmployeeAccount(id: string): Promise<{ success: boolean; message: string }> {
    try {
      const { error } = await supabase.from('profiles').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return { success: true, message: 'Akun berhasil dihapus.' };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal menghapus akun.' };
    }
  }

  static async resetUserPassword(id: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    try {
      const { data, error } = await supabase.functions.invoke('admin-set-password', {
        body: { userId: id, password: newPassword },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message);
      return { success: true, message: 'Kata sandi berhasil diperbarui.' };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal memperbarui kata sandi.' };
    }
  }

  static async getEmployeePassword(id: string): Promise<string | null> {
    const { data } = await supabase.from('employee_passwords').select('password').eq('user_id', id).maybeSingle();
    return data?.password ?? null;
  }

  static async resetEmployeeDevice(id: string): Promise<{ success: boolean; message: string }> {
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ device_model: null, device_id: null, face_descriptor: null })
        .eq('id', id);

      if (error) throw new Error(error.message);
      return { success: true, message: 'Kunci perangkat dan data wajah direset. Karyawan bisa login dari HP baru dan mendaftarkan wajah lagi.' };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal reset perangkat.' };
    }
  }

  static async getOfficeSettings(): Promise<OfficeSettings | null> {
    const offices = await this.getOfficeList();
    if (offices.length > 0) {
      currentOfficeSettings = offices[0];
      return currentOfficeSettings;
    }
    return null;
  }

  static async getOfficeList(companyId?: string): Promise<OfficeSettings[]> {
    try {
      let query = supabase
        .from('office_settings')
        .select('*, companies(office_hours_history(before, offices))')
        .order('updated_at', { ascending: false });

      if (companyId) {
        query = query.eq('company_id', companyId);
      }

      const { data, error } = await query;
      if (!error && data) {
        const mapped = withHoursHistory(data);
        if (mapped.length > 0) {
          cachedOffices = mapped;
          currentOfficeSettings = mapped[0];
        }
        return mapped;
      }
    } catch {}
    return [];
  }

  static async addOffice(params: {
    officeName: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    color?: string;
    workStartTime?: string;
    workEndTime?: string;
    lateDeadline?: string;
    address?: string;
    companyId?: string | null;
  }): Promise<{ success: boolean; message: string; office?: OfficeSettings }> {
    const name = params.officeName.trim();
    if (!name) return { success: false, message: 'Nama kantor tidak boleh kosong.' };
    if (!isValidCoords(params.latitude, params.longitude)) {
      return { success: false, message: `Koordinat ${name} tidak valid. Latitude -90 sampai 90, longitude -180 sampai 180.` };
    }
    if (!Number.isInteger(params.radiusMeters) || params.radiusMeters <= 0) {
      return { success: false, message: 'Radius harus bilangan bulat positif (meter).' };
    }
    const officeColor = isHexColor(params.color) ? (params.color as string) : '#2196F3';

    try {
      const usage = params.companyId ? await this.getPlanUsage(params.companyId) : null;
      if (usage && usage.offices >= usage.maxOffices) {
        return { success: false, message: `Paket ${usage.planName} hanya untuk ${usage.maxOffices} titik kantor. Naik paket untuk menambah kantor.` };
      }
      const { data, error } = await supabase
        .from('office_settings')
        .insert({
          office_name: name,
          latitude: params.latitude,
          longitude: params.longitude,
          radius_meters: params.radiusMeters,
          color: officeColor,
          company_id: params.companyId || null,
          work_start_time: params.workStartTime || '08:00',
          work_end_time: params.workEndTime || '17:00',
          late_deadline: params.lateDeadline || '10:00',
          address: params.address?.trim() || null,
        })
        .select()
        .single();

      if (error) throw new Error(error.message);
      const office = mapOffice(data);
      await this.getOfficeList();
      return { success: true, message: `Titik ${name} berhasil ditambahkan.`, office };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal menambah titik kantor.' };
    }
  }

  static async updateOffice(
    id: string,
    params: {
      officeName: string;
      latitude: number;
      longitude: number;
      radiusMeters: number;
      color?: string;
      workStartTime?: string;
      workEndTime?: string;
      lateDeadline?: string;
      address?: string;
    }
  ): Promise<{ success: boolean; message: string }> {
    const name = params.officeName.trim();
    if (!name) return { success: false, message: 'Nama kantor tidak boleh kosong.' };
    if (!isValidCoords(params.latitude, params.longitude)) {
      return { success: false, message: `Koordinat ${name} tidak valid. Latitude -90 sampai 90, longitude -180 sampai 180.` };
    }
    if (!Number.isInteger(params.radiusMeters) || params.radiusMeters <= 0) {
      return { success: false, message: 'Radius harus bilangan bulat positif (meter).' };
    }
    const officeColor = isHexColor(params.color) ? (params.color as string) : '#2196F3';

    try {
      const { error } = await supabase
        .from('office_settings')
        .update({
          office_name: name,
          latitude: params.latitude,
          longitude: params.longitude,
          radius_meters: params.radiusMeters,
          color: officeColor,
          work_start_time: params.workStartTime || '08:00',
          work_end_time: params.workEndTime || '17:00',
          late_deadline: params.lateDeadline || '10:00',
          address: params.address?.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);

      if (error) throw new Error(error.message);
      await this.getOfficeList();
      return { success: true, message: `Titik ${name} berhasil diperbarui.` };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal memperbarui titik kantor.' };
    }
  }

  static async deleteOffice(id: string): Promise<{ success: boolean; message: string }> {
    try {
      const { error } = await supabase.from('office_settings').delete().eq('id', id);
      if (error) throw new Error(error.message);
      await this.getOfficeList();
      return { success: true, message: 'Titik kantor dihapus.' };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal menghapus titik kantor.' };
    }
  }

  static async updateOfficeSettings(newSettings: Partial<OfficeSettings>): Promise<OfficeSettings> {
    currentOfficeSettings = { ...currentOfficeSettings, ...newSettings, updatedAt: new Date().toISOString() };
    try {
      const list = await this.getOfficeList();
      const targetId = list.length > 0 && list[0].id ? list[0].id : FIXED_OFFICE_ID;
      await supabase.from('office_settings').upsert({
        id: targetId,
        office_name: currentOfficeSettings.officeName,
        latitude: currentOfficeSettings.latitude,
        longitude: currentOfficeSettings.longitude,
        radius_meters: currentOfficeSettings.radiusMeters,
        color: currentOfficeSettings.color,
        updated_at: currentOfficeSettings.updatedAt,
      });
      currentOfficeSettings.id = targetId;
      await this.getOfficeList();
    } catch {}
    return currentOfficeSettings;
  }

  static async getAllUsers(companyId?: string): Promise<UserProfile[]> {
    try {
      let query = supabase.from('profiles').select('*, companies(name, addons, logo_url)').order('created_at', { ascending: false });
      if (companyId) {
        query = query.eq('company_id', companyId);
      }
      const { data, error } = await query;
      if (error || !data) return [];
      return data.map(mapUser);
    } catch {
      return [];
    }
  }

  /** Rekan satu PT tanpa data pribadi; untuk layar karyawan (RLS menutup tabel profiles). */
  static async getColleagues(): Promise<UserProfile[]> {
    const { data, error } = await supabase.rpc('company_colleagues');
    if (error) throw new Error(error.message);
    return (data || []).map(mapUser);
  }

  /** Presensi satu PT tanpa alasan, foto, dan lokasi; untuk peringkat karyawan. */
  static async getAttendanceBrief(fromDate: string): Promise<AttendanceRecord[]> {
    const PAGE = 1000;
    const all: any[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.rpc('company_attendance_brief', { from_date: fromDate }).range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      all.push(...(data || []));
      if (!data || data.length < PAGE) return all.map(mapRecord);
    }
  }

  static async getTodayAttendances(companyId?: string): Promise<AttendanceRecord[]> {
    const today = todayWIB();
    try {
      let query = supabase
        .from('attendances')
        .select('*')
        .eq('date', today)
        .order('clock_in_time', { ascending: false });

      if (companyId) {
        query = query.eq('company_id', companyId);
      }

      const { data, error } = await query;
      if (error || !data) return [];
      return data.map(mapRecord);
    } catch {
      return [];
    }
  }

  static async getUserAttendances(userId: string): Promise<AttendanceRecord[]> {
    try {
      const { data, error } = await supabase
        .from('attendances')
        .select('*')
        .eq('user_id', userId)
        .order('clock_in_time', { ascending: false });

      if (!error && data) {
        return data.map(mapRecord);
      }
    } catch {}
    return [];
  }

  static async submitAttendance(params: {
    user: UserProfile;
    type: AttendanceType;
    sessionType?: SessionType;
    status?: AttendanceStatus;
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
    /** Descriptor wajah saat absen; dicocokkan dan dibuang oleh trigger database. */
    face?: number[];
    /** Tanggal kerja (shift malam: pulang lewat tengah malam tercatat di tanggal masuk). Hanya hari ini/kemarin. */
    workDate?: string;
  }): Promise<AttendanceRecord> {
    const now = new Date();
    const yesterday = todayWIB(new Date(now.getTime() - 24 * 3600e3));
    const today = params.workDate === yesterday ? yesterday : todayWIB(now);
    const isSakit = params.type === 'izin_sakit' && (params.status === 'sakit' || (params.reason && params.reason.includes('[SAKIT]')));
    const status = params.type === 'izin_sakit' ? (isSakit ? 'sakit' : 'izin') : (params.status || 'hadir');
    const sType = params.sessionType || (params.type === 'izin_sakit' ? 'izin_sakit' : 'masuk');

    // Validasi & pastikan user_id berupa UUID valid
    let targetUserId = params.user.id;
    if (!isUuid(targetUserId)) {
      if (params.user.email) {
        const { data: p } = await supabase.from('profiles').select('id').eq('email', params.user.email.trim().toLowerCase()).maybeSingle();
        if (p?.id && isUuid(p.id)) {
          targetUserId = p.id;
        }
      }
    }

    if (!isUuid(targetUserId)) {
      throw new Error('Sesi akun tidak valid atau belum terdaftar di database. Silakan keluar lalu masuk kembali dengan akun resmi.');
    }

    const validCompanyId = isUuid(params.user.companyId) ? params.user.companyId : null;

    // Anti-duplikat presensi di sisi klien sebelum insert
    if (sType === 'masuk' || sType === 'pulang') {
      const { data: existing } = await supabase
        .from('attendances')
        .select('id')
        .eq('user_id', targetUserId)
        .eq('date', today)
        .eq('session_type', sType)
        .maybeSingle();

      if (existing) {
        throw new Error('Presensi sesi ini pada tanggal ini sudah tersimpan. Tidak bisa absen dua kali.');
      }
    } else if (sType === 'izin_sakit') {
      const reqStart = params.startDate || today;
      const reqEnd = params.endDate || today;
      const { data: existingPending } = await supabase
        .from('attendances')
        .select('id')
        .eq('user_id', targetUserId)
        .eq('session_type', 'izin_sakit')
        .eq('approval_status', 'pending')
        .eq('start_date', reqStart)
        .eq('end_date', reqEnd)
        .maybeSingle();

      if (existingPending) {
        throw new Error('Pengajuan izin/sakit untuk tanggal ini sudah menunggu persetujuan admin.');
      }
    }

    const newRecordData: any = {
      user_id: targetUserId,
      user_name: params.user.fullName,
      user_email: params.user.email,
      type: params.type,
      session_type: sType,
      status,
      date: today,
      clock_in_time: now.toISOString(),
      latitude: params.latitude ?? null,
      longitude: params.longitude ?? null,
      distance_meters: params.distanceMeters ?? null,
      office_name: params.officeName ?? null,
      office_color: params.officeColor ?? null,
      reason: params.reason ?? null,
      start_date: params.startDate || today,
      end_date: params.endDate || today,
      photo_url: params.photoUrl ?? null,
      document_url: params.documentUrl ?? null,
      face_probe: params.face ?? null,
      approval_status: sType === 'izin_sakit' ? 'pending' : 'approved',
      company_id: validCompanyId,
    };

    const { data, error } = await supabase
      .from('attendances')
      .insert(newRecordData)
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error('Presensi sesi ini pada tanggal ini sudah tersimpan. Tidak bisa absen dua kali.');
      }
      throw new Error(`Gagal menyimpan presensi: ${error.message}`);
    }

    return mapRecord(data);
  }

  static async getUserTodayStatus(userId: string): Promise<AttendanceRecord | null> {
    const today = todayWIB();
    const recs = await this.getUserAttendances(userId);
    return recs.find((r) => r.date === today && r.sessionType !== 'izin_sakit') || null;
  }

  static async getCompanies(): Promise<Company[]> {
    try {
      const { data, error } = await supabase.from('companies').select('*').order('name');
      if (!error && data) {
        // Jumlah kantor per PT untuk kuota cabang; superadmin membaca semua PT.
        const { data: offices } = await supabase.from('office_settings').select('company_id');
        const officeCount: Record<string, number> = {};
        (offices || []).forEach((o: any) => {
          if (o.company_id) officeCount[o.company_id] = (officeCount[o.company_id] || 0) + 1;
        });
        return data.map((c: any) => ({
          id: String(c.id),
          name: c.name,
          createdAt: c.created_at,
          planCode: c.plan_code || 'starter',
          extraUsers: c.extra_users || 0,
          addons: c.addons || [],
          slug: c.slug || undefined,
          logoUrl: c.logo_url || undefined,
          adminPhone: c.admin_phone || undefined,
          officeCount: officeCount[c.id] || 0,
        }));
      }
    } catch {}
    return [];
  }

  static async getPlans(): Promise<Plan[]> {
    const { data } = await supabase.from('plans').select('*').order('sort');
    return (data || []).map((p: any) => ({
      code: p.code,
      name: p.name,
      pricePerUser: p.price_per_user,
      maxUsers: p.max_users,
      maxOffices: p.max_offices,
    }));
  }

  /** Pemakaian kuota satu PT. null bila tidak terbaca: biarkan database yang memutuskan. */
  static async getPlanUsage(companyId: string): Promise<PlanUsage | null> {
    try {
      const [company, users, offices] = await Promise.all([
        supabase.from('companies').select('extra_users, plans(name, max_users, max_offices)').eq('id', companyId).maybeSingle(),
        supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('role', 'employee'),
        supabase.from('office_settings').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
      ]);
      const plan: any = company.data?.plans;
      if (!plan || users.count == null || offices.count == null) return null;
      return {
        planName: plan.name,
        users: users.count,
        maxUsers: plan.max_users + (company.data?.extra_users || 0),
        offices: offices.count,
        maxOffices: plan.max_offices,
      };
    } catch {
      return null;
    }
  }

  static async updateCompanyPlan(
    id: string,
    params: { planCode: string; extraUsers: number; payroll: boolean; face: boolean }
  ): Promise<{ success: boolean; message: string }> {
    if (!Number.isInteger(params.extraUsers) || params.extraUsers < 0) {
      return { success: false, message: 'User tambahan harus angka bulat, minimal 0.' };
    }
    try {
      const { data: current, error: readError } = await supabase.from('companies').select('addons').eq('id', id).single();
      if (readError) throw new Error(readError.message);
      const others = ((current?.addons || []) as string[]).filter((x) => x !== 'payroll' && x !== 'face');
      const addons = [...others, ...(params.payroll ? ['payroll'] : []), ...(params.face ? ['face'] : [])];
      const { error } = await supabase
        .from('companies')
        .update({ plan_code: params.planCode, extra_users: params.extraUsers, addons })
        .eq('id', id);
      if (error) throw new Error(error.message);
      return { success: true, message: 'Paket berhasil disimpan.' };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal menyimpan paket.' };
    }
  }

  static async createCompany(name: string, planCode?: string): Promise<{ success: boolean; message: string }> {
    const trimmed = name.trim();
    if (!trimmed) return { success: false, message: 'Nama PT tidak boleh kosong.' };
    try {
      const { error } = await supabase.from('companies').insert(planCode ? { name: trimmed, plan_code: planCode } : { name: trimmed });
      if (error) throw new Error(error.message);
      return { success: true, message: `PT ${trimmed} berhasil dibuat.` };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal membuat PT.' };
    }
  }

  static async updateCompanyProfile(
    id: string,
    p: { slug: string; adminPhone: string; logoUrl?: string },
  ): Promise<{ success: boolean; message: string }> {
    const slug = p.slug.trim().toLowerCase();
    const phone = p.adminPhone.trim();
    if (slug && !/^[a-z0-9-]{3,40}$/.test(slug)) return { success: false, message: 'Kode link 3-40 huruf kecil, angka, atau tanda minus.' };
    if (phone && !/^[0-9+ -]{6,20}$/.test(phone)) return { success: false, message: 'Nomor admin hanya angka, spasi, + atau -.' };
    const row: any = { slug: slug || null, admin_phone: phone || null };
    if (p.logoUrl) row.logo_url = p.logoUrl;
    const { error } = await supabase.from('companies').update(row).eq('id', id);
    if (error) return { success: false, message: error.code === '23505' ? 'Kode link sudah dipakai PT lain.' : error.message };
    return { success: true, message: 'Profil PT disimpan.' };
  }

  static async getCompanyBranding(slug: string): Promise<{ name: string; logoUrl?: string; adminPhone?: string } | null> {
    const { data } = await supabase.rpc('company_branding', { p_slug: slug });
    const c = data?.[0];
    return c ? { name: c.name, logoUrl: c.logo_url || undefined, adminPhone: c.admin_phone || undefined } : null;
  }

  static async deleteCompany(id: string, _force = false): Promise<{ success: boolean; message: string }> {
    try {
      const { error } = await supabase.from('companies').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return { success: true, message: 'PT berhasil dihapus.' };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal menghapus PT.' };
    }
  }

  static async getPendingApprovals(companyId?: string): Promise<AttendanceRecord[]> {
    try {
      let query = supabase
        .from('attendances')
        .select('*')
        .eq('approval_status', 'pending')
        .order('clock_in_time', { ascending: false });

      if (companyId) {
        query = query.eq('company_id', companyId);
      }

      const { data, error } = await query;
      if (!error && data) {
        return data.map(mapRecord);
      }
    } catch {}
    return [];
  }

  static async getAllAttendances(params?: {
    month?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
    companyId?: string;
    /** Hanya izin, sakit, telat, dan lembur. */
    leaveOnly?: boolean;
    /** Lempar error alih-alih mengembalikan daftar kosong (payroll: kosong berarti semua alpa). */
    strict?: boolean;
  }): Promise<AttendanceRecord[]> {
    try {
      let query = supabase.from('attendances').select('*').order('clock_in_time', { ascending: false });
      if (params?.companyId) {
        query = query.eq('company_id', params.companyId);
      }
      if (params?.leaveOnly) query = query.eq('session_type', 'izin_sakit');
      if (params?.month) {
        query = query.gte('date', `${params.month}-01`).lte('date', `${params.month}-31`);
      }
      if (params?.startDate) {
        query = query.gte('date', params.startDate);
      }
      if (params?.endDate) {
        query = query.lte('date', params.endDate);
      }
      if (params?.limit) {
        query = query.limit(params.limit);
        const { data, error } = await query;
        if (error) throw error;
        return (data || []).map(mapRecord);
      }
      const PAGE = 1000;
      const all: any[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await query.range(from, from + PAGE - 1);
        if (error) throw error;
        all.push(...(data || []));
        if (!data || data.length < PAGE) break;
      }
      return all.map(mapRecord);
    } catch (e) {
      if (params?.strict) throw e;
      console.warn('getAllAttendances gagal', e);
    }
    return [];
  }

  /** Untuk panduan langkah awal. null bila gagal dimuat. */
  static async getSetupFacts(companyId: string): Promise<{ department: boolean; attendance: boolean } | null> {
    const [dept, att] = await Promise.all([
      supabase.from('departments').select('id').eq('company_id', companyId).limit(1),
      supabase.from('attendances').select('id').eq('company_id', companyId).eq('session_type', 'masuk')
        .or(`user_email.is.null,user_email.not.like.*${SAMPLE_EMAIL}`).limit(1),
    ]);
    if (dept.error || att.error) return null;
    return { department: dept.data.length > 0, attendance: att.data.length > 0 };
  }

  static async getDepartments(companyId?: string): Promise<string[]> {
    try {
      let query = supabase.from('departments').select('name').order('name');
      if (companyId) {
        query = query.eq('company_id', companyId);
      }
      const { data, error } = await query;
      if (!error && data && data.length > 0) {
        return Array.from(new Set(data.map((d: any) => d.name).filter(Boolean)));
      }
      return ['HR', 'Engineering', 'Sales'];
    } catch {}
    return ['HR', 'Engineering', 'Sales'];
  }

  static async getDepartmentItems(companyId?: string): Promise<DepartmentItem[]> {
    try {
      let query = supabase.from('departments').select('*').order('name');
      if (companyId) {
        query = query.eq('company_id', companyId);
      }
      let { data, error } = await query;
      if (error) return [];

      // Auto-inisialisasi 3 departemen standar jika cabang belum memiliki departemen
      if (companyId && (!data || data.length === 0)) {
        try {
          const defaults = [
            { name: 'HR', company_id: companyId },
            { name: 'Engineering', company_id: companyId },
            { name: 'Sales', company_id: companyId },
          ];
          const ins = await supabase.from('departments').insert(defaults).select('*');
          if (ins.data && ins.data.length > 0) {
            data = ins.data;
          }
        } catch {}
      }

      if (!data) return [];

      let profQuery = supabase.from('profiles').select('department, company_id');
      if (companyId) {
        profQuery = profQuery.eq('company_id', companyId);
      }
      const { data: profiles } = await profQuery;
      const deptCounts: Record<string, number> = {};
      (profiles || []).forEach((p: any) => {
        const d = p.department || 'None';
        deptCounts[d] = (deptCounts[d] || 0) + 1;
      });

      return data.map((i: any) => ({
        id: String(i.id),
        name: String(i.name),
        companyId: i.company_id ? String(i.company_id) : null,
        employeeCount: deptCounts[i.name] || 0,
        createdAt: i.created_at,
      }));
    } catch {
      return [];
    }
  }

  static async addDepartment(
    name: string,
    companyId?: string
  ): Promise<{ success: boolean; message: string; departments: string[]; department?: DepartmentItem }> {
    const trimmed = name.trim();
    if (!trimmed) {
      return { success: false, message: 'Nama departemen tidak boleh kosong.', departments: [] };
    }
    try {
      const { data, error } = await supabase
        .from('departments')
        .insert({
          name: trimmed,
          company_id: companyId || null,
        })
        .select()
        .single();

      if (error) throw new Error(error.code === '23505' ? `Departemen ${trimmed} sudah ada.` : error.message);
      const allDepts = await this.getDepartments(companyId);
      return {
        success: true,
        message: `Departemen ${trimmed} berhasil ditambahkan.`,
        departments: allDepts,
        department: data
          ? {
              id: String(data.id),
              name: String(data.name),
              companyId: data.company_id ? String(data.company_id) : null,
              employeeCount: 0,
              createdAt: data.created_at,
            }
          : undefined,
      };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal menambahkan departemen.', departments: [] };
    }
  }

  static async updateDepartment(
    id: string,
    name: string
  ): Promise<{ success: boolean; message: string }> {
    const trimmed = name.trim();
    if (!trimmed) {
      return { success: false, message: 'Nama departemen tidak boleh kosong.' };
    }
    try {
      const { error } = await supabase.from('departments').update({ name: trimmed }).eq('id', id);
      if (error) throw new Error(error.code === '23505' ? `Departemen ${trimmed} sudah ada.` : error.message);
      return { success: true, message: `Departemen berhasil diubah menjadi "${trimmed}".` };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal mengubah nama departemen.' };
    }
  }

  static async reassignDepartment(
    fromDepartment: string,
    toDepartment: string,
    companyId?: string
  ): Promise<{ success: boolean; message: string; affectedRows?: number }> {
    try {
      let query = supabase.from('profiles').update({ department: toDepartment }).eq('department', fromDepartment);
      if (companyId) {
        query = query.eq('company_id', companyId);
      }
      const { error } = await query;
      if (error) throw new Error(error.message);
      return { success: true, message: `Karyawan dipindahkan ke ${toDepartment}.` };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal memindahkan karyawan.' };
    }
  }

  static async deleteDepartment(
    idOrName: string,
    options?: string | { action?: 'unassign' | 'reassign'; reassignTo?: string }
  ): Promise<{ success: boolean; message: string }> {
    try {
      const isIdUuid = isUuid(idOrName);
      let deptName = idOrName;

      if (isIdUuid) {
        const { data: dept } = await supabase.from('departments').select('name, company_id').eq('id', idOrName).maybeSingle();
        if (dept?.name) deptName = dept.name;
      }

      const reassignTo = typeof options === 'string' ? options : options?.reassignTo;
      const targetDept = reassignTo || 'None';

      // Selalu unassign / reassign karyawan dari profil
      await supabase
        .from('profiles')
        .update({ department: targetDept })
        .eq('department', deptName);

      // Hapus dari tabel departments (baik by ID maupun by Name)
      if (isIdUuid) {
        await supabase.from('departments').delete().eq('id', idOrName);
      }
      await supabase.from('departments').delete().eq('name', deptName);

      return { success: true, message: `Departemen "${deptName}" berhasil dihapus.` };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal menghapus departemen.' };
    }
  }

  /** Satu pengajuan atau banyak sekaligus. Yang sudah diputuskan orang lain tidak ditimpa. */
  static async reviewApproval(
    id: string | string[],
    decision: 'approved' | 'rejected',
    reviewerId?: string,
    note?: string
  ): Promise<{ success: boolean; message: string }> {
    try {
      const { data, error } = await supabase
        .from('attendances')
        .update({
          approval_status: decision,
          reviewed_by: reviewerId || null,
          reviewed_at: new Date().toISOString(),
          review_note: note?.trim() || null,
        })
        .in('id', [id].flat())
        .eq('approval_status', 'pending')
        .select('id');

      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error('Pengajuan ini sudah diproses sebelumnya. Muat ulang halaman.');
      return {
        success: true,
        message: decision === 'approved' ? 'Pengajuan disetujui.' : 'Pengajuan ditolak.',
      };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal memproses persetujuan.' };
    }
  }

  static async cancelLeave(
    id: string,
    todayDate?: string,
    opts?: { note?: string; full?: boolean }
  ): Promise<{ success: boolean; message: string; attendance?: AttendanceRecord }> {
    try {
      const curDate = todayDate || todayWIB();
      const { data: rec } = await supabase.from('attendances').select('*').eq('id', id).maybeSingle();

      if (!rec) {
        return { success: false, message: 'Data pengajuan izin tidak ditemukan.' };
      }

      const startDate = (rec.start_date || rec.date || '').slice(0, 10);
      const endDate = (rec.end_date || rec.date || '').slice(0, 10);

      // Jika opsi full, atau pengajuan masih pending, atau izin 1 hari saja (startDate === endDate), atau belum berjalan (startDate >= curDate):
      // Langsung hapus record agar tanggal benar-benar bersih dan bebas untuk presensi
      if (opts?.full || rec.approval_status === 'pending' || startDate >= curDate || startDate === endDate) {
        const { error } = await supabase.from('attendances').delete().eq('id', id);
        if (error) throw new Error(error.message);
        return { success: true, message: 'Pengajuan izin berhasil dicabut/dibatalkan.' };
      }

      // Jika izin multi-hari yang sudah berjalan di masa lalu (misal izin tgl 10-15, dan hari ini tgl 13):
      // Mundurkan end_date ke hari kemarin agar hari ini & seterusnya bebas untuk presensi
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = todayWIB(yesterday);

      const { data, error } = await supabase
        .from('attendances')
        .update({
          end_date: yesterdayStr >= startDate ? yesterdayStr : startDate,
          review_note: opts?.note || 'Izin dicabut / kembali bekerja lebih awal',
        })
        .eq('id', id)
        .select()
        .single();

      if (error) throw new Error(error.message);
      return {
        success: true,
        message: 'Izin berhasil disesuaikan.',
        attendance: data ? mapRecord(data) : undefined,
      };
    } catch (e: any) {
      return { success: false, message: e?.message || 'Gagal membatalkan izin.' };
    }
  }

  static async getAuditLogs(companyId?: string): Promise<import('../types/attendance').AuditLog[]> {
    try {
      let query = supabase.from('audit_logs').select('*, companies(name, addons, logo_url)').order('created_at', { ascending: false }).limit(100);
      if (companyId) {
        query = query.eq('company_id', companyId);
      }
      const { data, error } = await query;
      if (!error && data) {
        return data.map((l: any) => ({
          id: String(l.id),
          userId: String(l.user_id),
          userName: l.user_name || 'Admin',
          userRole: l.user_role || 'admin',
          companyId: l.company_id ? String(l.company_id) : null,
          companyName: l.companies?.name || null,
          action: l.action,
          description: l.description,
          createdAt: l.created_at,
        }));
      }
    } catch {}
    return [];
  }

  // ================= SHIFT (per departemen, opsional) =================
  static async getShifts(companyId?: string): Promise<WorkShift[]> {
    let query = supabase.from('shifts').select('*').order('department').order('start_time');
    if (companyId) query = query.eq('company_id', companyId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data || []).map(mapShift);
  }

  static async getShift(id: string): Promise<WorkShift | null> {
    const { data } = await supabase.from('shifts').select('*').eq('id', id).maybeSingle();
    return data ? mapShift(data) : null;
  }

  static async addShift(s: Omit<WorkShift, 'id'>): Promise<WorkShift> {
    const row = {
      company_id: s.companyId || null,
      department: s.department,
      name: s.name,
      start_time: s.startTime,
      end_time: s.endTime,
      late_deadline: s.lateDeadline,
    };
    let { data, error } = await supabase.from('shifts').insert({ ...row, color: s.color }).select().single();
    // database tanpa kolom color (migrasi 20261204120000): jam shift tetap tersimpan
    if (error?.code === 'PGRST204') ({ data, error } = await supabase.from('shifts').insert(row).select().single());
    if (error) throw new Error(error.message);
    return mapShift(data);
  }

  // ================= TUKAR SHIFT =================
  /** Tukar shift perusahaan / karyawan. fromDate membatasi tanggal (default semua). */
  static async getShiftSwaps(params: { companyId?: string | null; userId?: string; fromDate?: string; status?: ShiftSwapStatus[] }): Promise<ShiftSwap[]> {
    let q = supabase.from('shift_swaps').select('*').order('swap_date', { ascending: false }).limit(500);
    if (params.companyId) q = q.eq('company_id', params.companyId);
    if (params.userId) q = q.or('requester_id.eq.' + params.userId + ',partner_id.eq.' + params.userId);
    if (params.fromDate) q = q.gte('swap_date', params.fromDate);
    if (params.status?.length) q = q.in('status', params.status);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data || []).map(mapSwap);
  }

  static async createShiftSwap(s: {
    companyId?: string | null;
    department?: string | null;
    requesterId: string;
    partnerId: string;
    swapDate: string;
    /** id shift atau OFF */
    requesterShiftId: string;
    partnerShiftId: string;
    note?: string;
  }): Promise<ShiftSwap> {
    // Satu orang hanya boleh punya satu tukar shift aktif per tanggal
    const { data: clash } = await supabase
      .from('shift_swaps')
      .select('id')
      .eq('swap_date', s.swapDate)
      .in('status', ['pending_admin', 'approved'])
      .or(
        'requester_id.in.(' + s.requesterId + ',' + s.partnerId + '),partner_id.in.(' + s.requesterId + ',' + s.partnerId + ')'
      )
      .limit(1);
    if (clash && clash.length) throw new Error('Anda atau rekan sudah punya pengajuan tukar shift di tanggal ini.');
    const { data, error } = await supabase
      .from('shift_swaps')
      .insert({
        company_id: s.companyId || null,
        department: s.department || null,
        requester_id: s.requesterId,
        partner_id: s.partnerId,
        swap_date: s.swapDate,
        requester_shift_id: s.requesterShiftId === OFF ? null : s.requesterShiftId,
        partner_shift_id: s.partnerShiftId === OFF ? null : s.partnerShiftId,
        requester_off: s.requesterShiftId === OFF,
        partner_off: s.partnerShiftId === OFF,
        note: s.note?.trim() || null,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapSwap(data);
  }

  /** Ubah status; hanya berhasil bila status sebelumnya masih `from` (cegah keputusan ganda). */
  static async setShiftSwapStatus(id: string, from: ShiftSwapStatus, to: ShiftSwapStatus, decidedBy?: string): Promise<void> {
    const patch: any = { status: to };
    if (to === 'approved' || to === 'rejected') {
      patch.decided_by = decidedBy || null;
      patch.decided_at = new Date().toISOString();
    }
    const { data, error } = await supabase.from('shift_swaps').update(patch).eq('id', id).eq('status', from).select('id');
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) throw new Error('Pengajuan ini sudah diproses sebelumnya. Muat ulang halaman.');
  }

  static async updateShift(id: string, s: Pick<WorkShift, 'name' | 'startTime' | 'endTime' | 'lateDeadline' | 'color'>): Promise<WorkShift> {
    const row = { name: s.name, start_time: s.startTime, end_time: s.endTime, late_deadline: s.lateDeadline };
    let { data, error } = await supabase.from('shifts').update({ ...row, color: s.color }).eq('id', id).select().single();
    if (error?.code === 'PGRST204') ({ data, error } = await supabase.from('shifts').update(row).eq('id', id).select().single());
    if (error) throw new Error(error.message);
    return mapShift(data);
  }

  static async deleteShift(id: string): Promise<void> {
    // Jadwal yang masih menunjuk shift ini diabaikan (weekPattern/shiftIdFor) -> kembali ke jam kantor
    const { error } = await supabase.from('shifts').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  /** Jadwal mingguan karyawan; null = jam kantor. shift_id (data lama) dilepas agar hanya ada satu sumber jadwal. */
  static async setUserShiftSchedule(userId: string | string[], schedule: Record<string, string | null> | null): Promise<void> {
    const { error } = await supabase.from('profiles').update({ shift_schedule: schedule, shift_id: null }).in('id', [userId].flat());
    if (error) throw error;
  }

  /** Batas absen masuk lebih awal (menit sebelum jam masuk). null = tanpa batas. Default 30. */
  static async getEarlyCheckinMinutes(companyId?: string | null): Promise<number | null> {
    if (!companyId) return 30;
    const { data, error } = await supabase.from('companies').select('early_checkin_minutes').eq('id', companyId).maybeSingle();
    if (error || !data) return 30;
    return data.early_checkin_minutes ?? null;
  }

  static async setEarlyCheckinMinutes(companyId: string, minutes: number | null): Promise<void> {
    const { error } = await supabase.from('companies').update({ early_checkin_minutes: minutes }).eq('id', companyId);
    if (error) throw error;
  }

  /** Ubah data kerja banyak karyawan dalam satu permintaan. */
  static async updateEmployees(ids: string[], changes: { leaveQuota?: number; workMinutes?: number | null }): Promise<void> {
    const patch: any = {};
    if (changes.leaveQuota !== undefined) patch.leave_quota = changes.leaveQuota;
    if (changes.workMinutes !== undefined) patch.work_minutes = changes.workMinutes;
    const { error } = await supabase.from('profiles').update(patch).in('id', ids);
    if (error) throw new Error(error.message);
  }
}
