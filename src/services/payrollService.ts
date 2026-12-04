import { supabase } from '../lib/supabase';
import { UserProfile } from '../types/attendance';
import { PayAmounts, PayRules, PayrollRow, Salary } from '../utils/payroll';

export interface Payslip extends PayAmounts {
  id: string;
  userId: string | null;
  userName: string;
  department: string | null;
  month: string; // YYYY-MM
  attendance: PayrollRow;
  note: string | null;
  finalizedAt: string;
}

const mapSlip = (p: any): Payslip => ({
  id: p.id, userId: p.user_id, userName: p.user_name, department: p.department, month: p.month, attendance: p.attendance,
  base: p.base, allowance: p.allowance, overtime: p.overtime, bonus: p.bonus,
  alphaCut: p.alpha_cut, lateCut: p.late_cut, otherCut: p.other_cut, cuts: p.cuts || [], adds: p.adds || [], total: p.total,
  note: p.note, finalizedAt: p.finalized_at,
});

// Kolom dari migrasi 20261203200000 dan 20261204120000 belum terpasang di database ini.
const missingColumn = (error: { code?: string } | null) => error?.code === 'PGRST204';
const OLD_DATABASE = 'Belum tersimpan. Database perlu diperbarui dulu oleh pengelola aplikasi untuk slip gaji dan BPJS.';

// Semua fungsi melempar error: data gaji yang gagal dimuat tidak boleh terbaca sebagai nol.
export const PayrollService = {
  async getSalaries(companyId: string): Promise<Record<string, Salary>> {
    const { data, error } = await supabase.from('salaries').select('*').eq('company_id', companyId);
    if (error) throw new Error(error.message);
    return Object.fromEntries((data || []).map((s: any) => [s.user_id, { base: s.base, allowance: s.allowance, bpjs: s.bpjs || {}, drafts: s.drafts || {} }]));
  },

  /** Satu upsert untuk semua: berhasil semua atau tidak sama sekali. */
  async saveSalaries(companyId: string, salaries: Record<string, Salary>): Promise<void> {
    const updated_at = new Date().toISOString();
    const rows = Object.entries(salaries).map(([user_id, s]) => ({ user_id, company_id: companyId, base: s.base, allowance: s.allowance, updated_at }));
    let { error } = await supabase.from('salaries').upsert(rows.map((r) => ({ ...r, bpjs: salaries[r.user_id].bpjs || {}, drafts: salaries[r.user_id].drafts || {} })));
    if (missingColumn(error) && !Object.values(salaries).some((s) => Object.keys({ ...s.bpjs, ...s.drafts }).length)) ({ error } = await supabase.from('salaries').upsert(rows));
    if (error) throw new Error(missingColumn(error) ? OLD_DATABASE : error.message);
  },

  async getRules(companyId: string): Promise<PayRules> {
    const { data, error } = await supabase.from('payroll_rules').select('*').eq('company_id', companyId).maybeSingle();
    if (error) throw new Error(error.message);
    return { alphaPerDay: data?.alpha_per_day ?? 0, latePerEvent: data?.late_per_event ?? 0, overtimePerHour: data?.overtime_per_hour ?? 0 };
  },

  async saveRules(companyId: string, r: PayRules): Promise<void> {
    const { error } = await supabase.from('payroll_rules').upsert({
      company_id: companyId, alpha_per_day: r.alphaPerDay, late_per_event: r.latePerEvent, overtime_per_hour: r.overtimePerHour,
    });
    if (error) throw new Error(error.message);
  },

  async getMonthSlips(companyId: string, month: string): Promise<Payslip[]> {
    const { data, error } = await supabase.from('payslips').select('*').eq('company_id', companyId).eq('month', month).order('user_name');
    if (error) throw new Error(error.message);
    return (data || []).map(mapSlip);
  },

  async getMySlips(userId: string): Promise<Payslip[]> {
    const { data, error } = await supabase.from('payslips').select('*').eq('user_id', userId).order('month', { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapSlip);
  },

  /** Satu insert untuk semua: berhasil semua atau tidak sama sekali. */
  async finalize(companyId: string, month: string, items: { user: UserProfile; attendance: PayrollRow; pay: PayAmounts; note?: string }[]): Promise<void> {
    const { error } = await supabase.from('payslips').insert(
      items.map(({ user, attendance, pay, note }) => ({
        company_id: companyId, user_id: user.id, user_name: user.fullName, department: user.department || null, month, attendance,
        base: pay.base, allowance: pay.allowance, overtime: pay.overtime, bonus: pay.bonus,
        alpha_cut: pay.alphaCut, late_cut: pay.lateCut, other_cut: pay.otherCut, cuts: pay.cuts, adds: pay.adds, note: note?.trim() || null,
      }))
    );
    if (error) throw new Error(error.code === '23505' ? 'Sebagian gaji bulan ini sudah difinalkan. Muat ulang halaman.' : missingColumn(error) ? OLD_DATABASE : error.message);
  },

  async cancelSlip(id: string): Promise<void> {
    const { data, error } = await supabase.from('payslips').delete().eq('id', id).select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Slip tidak ditemukan. Muat ulang halaman.');
  },
};
