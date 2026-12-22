// Paket, masa aktif, tagihan, dan impor trial. Hanya superadmin (tim PresensiPro); dijaga RLS + RPC di database.
import { supabase } from '../lib/supabase';
import { Plan } from '../types/attendance';

export const PAYROLL_PRICE = 2000;
export const GRACE_DAYS = 7;

export interface Invoice {
  id: number; companyId: string; periodStart: string; periodEnd: string; users: number; planName: string;
  addons: string[]; amount: number; status: 'unpaid' | 'paid';
}
export interface BillingCompany {
  id: string; name: string; planCode: string; addons: string[]; activeUntil: string | null; users: number; invoices: Invoice[];
}
export interface BillingData { plans: Plan[]; companies: BillingCompany[] }

export const rupiah = (n: number) => 'Rp' + n.toLocaleString('id-ID');
export const tanggal = (d: string) =>
  new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

/** Status masa aktif untuk ditampilkan; tone dipakai untuk warna. */
export function activeStatus(activeUntil: string | null): { text: string; tone: 'ok' | 'warn' | 'bad' | 'none' } {
  if (!activeUntil) return { text: 'Masa aktif belum dibatasi', tone: 'none' };
  const today = new Date(new Date().toDateString()).getTime();
  const days = Math.round((new Date(activeUntil + 'T00:00:00').getTime() - today) / 864e5);
  if (days >= 0) return { text: `Aktif sampai ${tanggal(activeUntil)} (${days} hari lagi)`, tone: days <= 7 ? 'warn' : 'ok' };
  if (days >= -GRACE_DAYS) return { text: `Lewat ${-days} hari, dikunci dalam ${GRACE_DAYS + days} hari`, tone: 'warn' };
  return { text: 'Terkunci: belum bayar', tone: 'bad' };
}

export const monthlyAmount = (c: BillingCompany, plans: Plan[]) => {
  const p = plans.find((x) => x.code === c.planCode);
  return p ? c.users * (p.pricePerUser + (c.addons.includes('payroll') ? PAYROLL_PRICE : 0)) : 0;
};

const must = <T>(r: { data: T; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

export const BillingService = {
  async load(): Promise<BillingData> {
    const [plans, companies, staff, invoices] = await Promise.all([
      supabase.from('plans').select('*').order('sort'),
      supabase.from('companies').select('id, name, plan_code, addons, active_until').order('name'),
      supabase.from('profiles').select('company_id').eq('role', 'employee'),
      supabase.from('invoices').select('*').order('id', { ascending: false }),
    ]);
    const count: Record<string, number> = {};
    (must(staff) || []).forEach((p: any) => { if (p.company_id) count[p.company_id] = (count[p.company_id] || 0) + 1; });
    const inv: Invoice[] = (must(invoices) || []).map((i: any) => ({
      id: i.id, companyId: i.company_id, periodStart: i.period_start, periodEnd: i.period_end, users: i.users,
      planName: i.plan_name, addons: i.addons || [], amount: i.amount, status: i.status,
    }));
    return {
      plans: (must(plans) || []).map((p: any) => ({
        code: p.code, name: p.name, pricePerUser: p.price_per_user, maxUsers: p.max_users, maxOffices: p.max_offices,
      })),
      companies: (must(companies) || []).map((c: any) => ({
        id: c.id, name: c.name, planCode: c.plan_code, addons: c.addons || [], activeUntil: c.active_until,
        users: count[c.id] || 0, invoices: inv.filter((i) => i.companyId === c.id),
      })),
    };
  },
  createInvoice: async (companyId: string) => must(await supabase.rpc('create_invoice', { p_company: companyId })) as number,
  markPaid: async (invoiceId: number) => { must(await supabase.rpc('pay_invoice', { p_invoice: invoiceId })); },
  importTrial: async (data: unknown, adminEmail: string, adminPassword: string) =>
    must(await supabase.rpc('import_trial', { p_data: data, p_admin_email: adminEmail, p_admin_password: adminPassword })) as string,
};
