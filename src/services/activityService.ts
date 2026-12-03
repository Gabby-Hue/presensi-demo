import { supabase } from '../lib/supabase';
import { ActivityRecord, ActivitySummary, ProjectSummaryItem } from '../types/attendance';

export type { ActivityRecord, ActivitySummary, ProjectSummaryItem };

export interface ProjectOption {
  code: string;
  name: string;
  category: 'proyek' | 'sales' | 'internal';
}

export const DEFAULT_PROJECTS: ProjectOption[] = [
  { code: 'PR01', name: 'Pengembangan Sistem Internal', category: 'proyek' },
  { code: 'PR02', name: 'Pemeliharaan Infrastruktur', category: 'proyek' },
  { code: 'SL01', name: 'Kunjungan Klien & Mitra', category: 'sales' },
  { code: 'SL02', name: 'Riset Pasar & Penjualan', category: 'sales' },
  { code: 'INT01', name: 'Operasional Kantor', category: 'internal' },
];

function mapActivityRow(r: any): ActivityRecord {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    userName: r.user_name || 'Karyawan',
    companyId: r.company_id ? String(r.company_id) : undefined,
    projectCode: r.project_code,
    projectName: r.project_name || r.project_code,
    activityDate: r.activity_date ? String(r.activity_date).slice(0, 10) : '',
    startTime: r.start_time,
    endTime: r.end_time,
    durationMinutes: Number(r.duration_minutes) || 0,
    description: r.description,
    isOvertime: !!r.is_overtime,
    overtimeStatus: r.overtime_status || 'none',
    latitude: r.latitude != null ? Number(r.latitude) : null,
    longitude: r.longitude != null ? Number(r.longitude) : null,
    locationAddress: r.location_address || null,
    photoUrl: r.photo_url || null,
    createdAt: r.created_at || new Date().toISOString(),
  };
}

export async function fetchActivities(params?: {
  date?: string;
  month?: string;
  user_id?: string;
}): Promise<ActivityRecord[]> {
  let query = supabase.from('activities').select('*').order('activity_date', { ascending: false }).order('start_time', { ascending: false }).order('id');
  if (params?.date) query = query.eq('activity_date', params.date);
  if (params?.month) {
    const [y, m] = params.month.split('-').map(Number);
    query = query.gte('activity_date', `${params.month}-01`).lt('activity_date', new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10));
  }
  if (params?.user_id) query = query.eq('user_id', params.user_id);

  // Supabase membatasi 1000 baris per permintaan
  const PAGE = 1000;
  const all: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query.range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    all.push(...(data || []));
    if (!data || data.length < PAGE) return all.map(mapActivityRow);
  }
}

export async function createActivity(payload: {
  projectCode: string;
  projectName?: string;
  activityDate: string;
  startTime: string;
  endTime: string;
  description: string;
  isOvertime?: boolean;
  overtimeStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  latitude?: number | null;
  longitude?: number | null;
  locationAddress?: string | null;
  photoUrl?: string | null;
  /** Diisi admin saat mencatat aktivitas atas nama karyawan. */
  userId?: string;
}): Promise<ActivityRecord> {
  const startParts = payload.startTime.split(':').map(Number);
  const endParts = payload.endTime.split(':').map(Number);
  const duration = Math.max(60, (endParts[0] * 60 + (endParts[1] || 0)) - (startParts[0] * 60 + (startParts[1] || 0)));

  const { data: { session } } = await supabase.auth.getSession();
  const ownerId = payload.userId || session?.user?.id;
  if (!ownerId) throw new Error('Sesi berakhir. Silakan login ulang.');
  const { data: prof, error: profError } = await supabase.from('profiles').select('full_name, company_id').eq('id', ownerId).single();
  if (profError) throw new Error(profError.message);

  const { data, error } = await supabase
    .from('activities')
    .insert({
      user_id: ownerId,
      user_name: prof.full_name || 'Karyawan',
      company_id: prof.company_id, // wajib sama dengan PT karyawan (RLS)
      project_code: payload.projectCode.toUpperCase(),
      project_name: payload.projectName || payload.projectCode,
      activity_date: payload.activityDate,
      start_time: payload.startTime,
      end_time: payload.endTime,
      duration_minutes: duration,
      description: payload.description,
      is_overtime: !!payload.isOvertime,
      overtime_status: payload.overtimeStatus || 'none',
      latitude: payload.latitude ?? null,
      longitude: payload.longitude ?? null,
      location_address: payload.locationAddress ?? null,
      photo_url: payload.photoUrl ?? null,
    })
    .select()
    .single();
  if (error) throw new Error('Kegiatan gagal disimpan: ' + error.message);
  return mapActivityRow(data);
}

export async function deleteActivity(id: string): Promise<void> {
  const { error } = await supabase.from('activities').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function fetchActivitySummary(params?: {
  month?: string;
  start_date?: string;
  end_date?: string;
}): Promise<ActivitySummary> {
  try {
    const acts = await fetchActivities({ month: params?.month });
    const projMap: Record<string, ProjectSummaryItem> = {};
    let totalMin = 0;

    for (const a of acts) {
      totalMin += a.durationMinutes;
      if (!projMap[a.projectCode]) {
        projMap[a.projectCode] = {
          projectCode: a.projectCode,
          projectName: a.projectName || a.projectCode,
          totalMinutes: 0,
          totalHours: 0,
          totalLogs: 0,
          totalContributors: 0,
          contributors: [],
        };
      }
      projMap[a.projectCode].totalMinutes += a.durationMinutes;
      projMap[a.projectCode].totalLogs += 1;
      if (!projMap[a.projectCode].contributors.includes(a.userName)) {
        projMap[a.projectCode].contributors.push(a.userName);
        projMap[a.projectCode].totalContributors = projMap[a.projectCode].contributors.length;
      }
    }

    const projects = Object.values(projMap).map((p) => ({
      ...p,
      totalHours: Math.round((p.totalMinutes / 60) * 10) / 10,
    }));

    return {
      totalHours: Math.round((totalMin / 60) * 10) / 10,
      totalLogs: acts.length,
      projectCount: projects.length,
      projects,
    };
  } catch (err) {
    console.warn('Gagal fetch activity summary:', err);
    return {
      totalHours: 0,
      totalLogs: 0,
      projectCount: 0,
      projects: [],
    };
  }
}
