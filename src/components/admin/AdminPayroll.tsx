import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { AttendanceRecord, OfficeSettings, ShiftSwap, UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { Payslip, PayrollService } from '../../services/payrollService';
import { printPayslip } from '../../services/exportService';
import { select, succeed, fail } from '../../services/feedbackService';
import { colors, fontSize, radius } from '../../theme';
import { todayWIB } from '../../utils/dates';
import { swapOverrides } from '../../utils/shifts';
import { PayRules, Salary, buildPayroll, calcPay, monthLabel, rupiah } from '../../utils/payroll';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';
import { PayBreakdown } from '../ui/PayBreakdown';

interface Props {
  currentAdmin: UserProfile;
  users: UserProfile[];
  offices: OfficeSettings[];
}

interface Data {
  month: string;
  records: AttendanceRecord[];
  shifts: WorkShift[];
  swaps: ShiftSwap[];
  salaries: Record<string, Salary>;
  rules: PayRules;
  slips: Payslip[];
}

const NO_PAY: Salary = { base: 0, allowance: 0 };
const NO_ADJ = { bonus: 0, otherCut: 0, note: '' };
const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

const MoneyInput: React.FC<{ label: string; value: number; onChange: (n: number) => void }> = ({ label, value, onChange }) => (
  <View style={{ flex: 1, minWidth: 130 }}>
    <Text style={styles.label}>{label}</Text>
    <TextInput style={styles.input} keyboardType="number-pad" accessibilityLabel={label} placeholder="0" placeholderTextColor={colors.faint}
      value={value ? rupiah(value) : ''} maxLength={18}
      onChangeText={(t) => onChange(Number(t.replace(/\D/g, '')) || 0)} />
  </View>
);

/** Gaji bulanan: hitung dari presensi, tambah penyesuaian, lalu finalkan jadi slip permanen. */
export const AdminPayroll: React.FC<Props> = ({ currentAdmin, users, offices }) => {
  const companyId = currentAdmin.companyId;
  const today = todayWIB();
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(shiftMonth(thisMonth, -1));
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rules, setRules] = useState<PayRules | null>(null);
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [salary, setSalary] = useState(NO_PAY);
  const [adj, setAdj] = useState(NO_ADJ);
  const [viewing, setViewing] = useState<Payslip | null>(null);
  const [confirm, setConfirm] = useState<'all' | 'one' | 'cancel' | null>(null);

  const request = useRef(0);
  const load = useCallback(async () => {
    if (!companyId) return;
    const id = ++request.current;
    try {
      const [records, shifts, swaps, salaries, r, slips] = await Promise.all([
        AttendanceService.getAllAttendances({ strict: true }),
        AttendanceService.getShifts(companyId),
        AttendanceService.getShiftSwaps({ companyId, status: ['approved'], fromDate: month + '-01' }),
        PayrollService.getSalaries(companyId),
        PayrollService.getRules(companyId),
        PayrollService.getMonthSlips(companyId, month),
      ]);
      if (id !== request.current) return; // admin sudah pindah bulan
      setData({ month, records, shifts, swaps, salaries, rules: r, slips });
      setRules(r);
      setError(null);
    } catch (e: any) {
      if (id !== request.current) return;
      setData(null);
      setError('Gagal memuat data gaji. (' + (e?.message || e) + ')');
    }
  }, [companyId, month]);
  useEffect(() => {
    load();
  }, [load]);

  const ready = data?.month === month ? data : null;

  // Karyawan yang belum difinalkan di bulan ini (yang bergabung setelah bulan ini tidak ikut)
  const drafts = useMemo(() => {
    if (!ready) return [];
    const done = new Set(ready.slips.map((s) => s.userId));
    const staff = users
      .filter((u) => u.role === 'employee' && !done.has(u.id) && (u.createdAt || '').slice(0, 7) <= month)
      .map((u) => ({ ...u, shiftOverrides: swapOverrides(ready.swaps, u.id) }));
    return buildPayroll(staff, ready.records, ready.shifts, offices, month, today).map((attendance) => ({
      user: staff.find((u) => u.id === attendance.userId)!,
      attendance,
      pay: calcPay(attendance, ready.salaries[attendance.userId] || NO_PAY, ready.rules),
    }));
  }, [ready, users, offices, month, today]);

  if (!companyId) {
    return <Card title="Payroll" icon="credit-card"><Text style={styles.sub}>Akun admin ini belum terhubung ke perusahaan.</Text></Card>;
  }

  const payable = drafts.filter((d) => d.pay.base > 0 && d.pay.total >= 0);
  const skipped = drafts.length - payable.length;
  const current = editing && drafts.find((d) => d.user.id === editing.id);
  const livePay = current && ready ? calcPay(current.attendance, salary, ready.rules, adj) : null;
  const unfinished = month === thisMonth ? ' Bulan ini belum selesai, absen setelah hari ini tidak akan ikut dihitung.' : '';
  const rulesChanged = !!ready && !!rules && JSON.stringify(rules) !== JSON.stringify(ready.rules);

  const run = async (fn: () => Promise<void>, close = true) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      succeed();
      if (close) {
        setEditing(null);
        setViewing(null);
      }
      await load();
    } catch (e: any) {
      fail();
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const onConfirm = () => {
    const c = confirm;
    setConfirm(null);
    if (c === 'all') run(() => PayrollService.finalize(companyId, month, payable));
    if (c === 'cancel' && viewing) run(() => PayrollService.cancelSlip(viewing.id));
    if (c === 'one' && current && livePay) {
      run(async () => {
        await PayrollService.saveSalary(companyId, current.user.id, salary);
        await PayrollService.finalize(companyId, month, [{ user: current.user, attendance: current.attendance, pay: livePay, note: adj.note }]);
      });
    }
  };

  const openDraft = (u: UserProfile) => {
    select();
    setError(null);
    setSalary(ready?.salaries[u.id] || NO_PAY);
    setAdj(NO_ADJ);
    setEditing(u);
  };

  const moveMonth = (n: number) => {
    select();
    setMonth((m) => shiftMonth(m, n));
  };

  return (
    <View style={{ gap: 14 }}>
      <Card title="Gaji bulanan" subtitle="Dihitung otomatis dari presensi. Slip terlihat oleh karyawan setelah difinalkan." icon="credit-card">
        <View style={styles.monthNav}>
          <TouchableOpacity onPress={() => moveMonth(-1)} style={styles.navBtn} accessibilityLabel="Bulan sebelumnya">
            <Feather name="chevron-left" size={18} color={colors.ink} />
          </TouchableOpacity>
          <Text style={styles.month}>{monthLabel(month)}</Text>
          <TouchableOpacity onPress={() => moveMonth(1)} disabled={month >= thisMonth} style={[styles.navBtn, month >= thisMonth && { opacity: 0.35 }]} accessibilityLabel="Bulan berikutnya">
            <Feather name="chevron-right" size={18} color={colors.ink} />
          </TouchableOpacity>
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!ready ? (
          error ? <Button title="Coba lagi" variant="outline" onPress={load} /> : <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
        ) : (
          <>
            {drafts.length > 0 && <Text style={styles.section}>Belum final ({drafts.length})</Text>}
            {drafts.map(({ user, attendance, pay }) => (
              <TouchableOpacity key={user.id} style={styles.row} onPress={() => openDraft(user)} accessibilityRole="button" accessibilityLabel={'Atur gaji ' + user.fullName}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name} numberOfLines={1}>{user.fullName}</Text>
                  <Text style={styles.sub}>
                    Hadir {attendance.hadir}/{attendance.hariKerja} · alpa {attendance.alpha} · telat {attendance.terlambat}x · lembur {attendance.jamLembur} jam
                  </Text>
                  {(user.createdAt || '').slice(0, 7) === month && <Text style={styles.warn}>Bergabung di bulan ini, gaji pokok dihitung penuh</Text>}
                </View>
                {pay.base > 0
                  ? <Text style={[styles.amount, pay.total < 0 && { color: colors.danger }]}>{rupiah(pay.total)}</Text>
                  : <Text style={styles.warn}>Isi gaji</Text>}
                <Feather name="chevron-right" size={16} color={colors.faint} />
              </TouchableOpacity>
            ))}
            {payable.length > 0 && (
              <Button title={'Finalkan ' + payable.length + ' karyawan'} icon="check" loading={busy} disabled={busy || rulesChanged} style={{ marginTop: 12 }} onPress={() => setConfirm('all')} />
            )}
            {rulesChanged && <Text style={styles.warn}>Simpan aturan di bawah dulu sebelum memfinalkan.</Text>}

            {ready.slips.length > 0 && <Text style={styles.section}>Sudah final ({ready.slips.length})</Text>}
            {ready.slips.map((s) => (
              <TouchableOpacity key={s.id} style={styles.row} onPress={() => { select(); setError(null); setViewing(s); }} accessibilityRole="button" accessibilityLabel={'Lihat slip ' + s.userName}>
                <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>{s.userName}</Text>
                <Text style={styles.amount}>{rupiah(s.total)}</Text>
                <Feather name="chevron-right" size={16} color={colors.faint} />
              </TouchableOpacity>
            ))}
            {ready.slips.length > 0 && <Text style={styles.sum}>Total final: {rupiah(ready.slips.reduce((a, s) => a + s.total, 0))}</Text>}
            {!drafts.length && !ready.slips.length && <Text style={styles.sub}>Belum ada karyawan di bulan ini.</Text>}
          </>
        )}
      </Card>

      {ready && rules && (
        <Card title="Aturan potongan dan lembur" subtitle="Berlaku untuk semua karyawan. Slip yang sudah final tidak berubah." icon="sliders">
          <View style={styles.fields}>
            <MoneyInput label="Potongan alpa per hari" value={rules.alphaPerDay} onChange={(n) => setRules({ ...rules, alphaPerDay: n })} />
            <MoneyInput label="Potongan telat per kejadian" value={rules.latePerEvent} onChange={(n) => setRules({ ...rules, latePerEvent: n })} />
            <MoneyInput label="Upah lembur per jam" value={rules.overtimePerHour} onChange={(n) => setRules({ ...rules, overtimePerHour: n })} />
          </View>
          <Button title="Simpan aturan" variant="outline" disabled={busy || !rulesChanged} style={{ marginTop: 12 }}
            onPress={() => run(() => PayrollService.saveRules(companyId, rules), false)} />
        </Card>
      )}

      <Modal visible={!!current} onClose={() => setEditing(null)} title={current ? current.user.fullName : ''}>
        {current && livePay && (
          <View>
            <Text style={styles.section}>Gaji tetap</Text>
            <View style={styles.fields}>
              <MoneyInput label="Gaji pokok" value={salary.base} onChange={(n) => setSalary({ ...salary, base: n })} />
              <MoneyInput label="Tunjangan" value={salary.allowance} onChange={(n) => setSalary({ ...salary, allowance: n })} />
            </View>
            <Text style={styles.section}>Penyesuaian {monthLabel(month)}</Text>
            <View style={styles.fields}>
              <MoneyInput label="Bonus" value={adj.bonus} onChange={(n) => setAdj({ ...adj, bonus: n })} />
              <MoneyInput label="Potongan lain" value={adj.otherCut} onChange={(n) => setAdj({ ...adj, otherCut: n })} />
            </View>
            <Text style={styles.label}>Catatan di slip</Text>
            <TextInput style={styles.input} value={adj.note} onChangeText={(note) => setAdj({ ...adj, note })} placeholder="mis. potongan kasbon"
              placeholderTextColor={colors.faint} accessibilityLabel="Catatan di slip" />
            <PayBreakdown pay={livePay} attendance={current.attendance} />
            {livePay.total < 0 && <Text style={styles.error}>Potongan melebihi gaji, belum bisa difinalkan.</Text>}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.actions}>
              <View style={{ flex: 1 }}>
                <Button title="Simpan gaji" variant="outline" disabled={busy} onPress={() => run(() => PayrollService.saveSalary(companyId, current.user.id, salary), false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="Finalkan" icon="check" loading={busy} disabled={busy || rulesChanged || salary.base <= 0 || livePay.total < 0} onPress={() => setConfirm('one')} />
              </View>
            </View>
            <Text style={styles.sub}>Bonus, potongan lain, dan catatan baru tersimpan saat difinalkan.</Text>
          </View>
        )}
      </Modal>

      <Modal visible={!!viewing} onClose={() => setViewing(null)} title={viewing ? viewing.userName + ' · ' + monthLabel(viewing.month) : ''}>
        {viewing && (
          <View>
            <PayBreakdown pay={viewing} attendance={viewing.attendance} note={viewing.note} />
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.actions}>
              <View style={{ flex: 1 }}>
                <Button title="Batalkan final" variant="outline" textColor={colors.danger} disabled={busy} onPress={() => setConfirm('cancel')} />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="Unduh PDF" icon="download" onPress={() => printPayslip(viewing, currentAdmin.companyName)} />
              </View>
            </View>
          </View>
        )}
      </Modal>

      <ConfirmDialog
        visible={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={onConfirm}
        title={confirm === 'cancel' ? 'Batalkan slip final?' : 'Finalkan gaji ' + monthLabel(month) + '?'}
        message={
          confirm === 'cancel'
            ? 'Slip dihapus dan karyawan tidak bisa melihatnya lagi. Gaji akan dihitung ulang dari data presensi saat ini.'
            : (confirm === 'all'
                ? payable.length + ' karyawan, total ' + rupiah(payable.reduce((a, d) => a + d.pay.total, 0)) + ', tanpa bonus atau potongan lain.' +
                  (skipped ? ' ' + skipped + ' karyawan dilewati karena gaji belum diisi atau potongan melebihi gaji.' : '')
                : 'Gaji diterima ' + rupiah(livePay?.total || 0) + '.') + ' Angkanya dikunci dan langsung terlihat oleh karyawan.' + unfinished
        }
        confirmText={confirm === 'cancel' ? 'Batalkan final' : 'Finalkan'}
        cancelText="Kembali"
        icon={confirm === 'cancel' ? 'trash-2' : 'check'}
        variant={confirm === 'cancel' ? 'danger' : 'primary'}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  monthNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  navBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  month: { fontSize: fontSize.md, fontWeight: '800', color: colors.ink },
  section: { fontSize: fontSize.sm, fontWeight: '800', color: colors.ink, marginTop: 14, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.borderMuted },
  name: { fontSize: fontSize.sm, fontWeight: '700', color: colors.ink },
  sub: { fontSize: fontSize.xs, color: colors.muted, marginTop: 2 },
  warn: { fontSize: fontSize.xs, fontWeight: '700', color: colors.warningInk, marginTop: 2 },
  amount: { fontSize: fontSize.sm, fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] },
  sum: { fontSize: fontSize.sm, fontWeight: '800', color: colors.ink, textAlign: 'right', marginTop: 10 },
  error: { fontSize: fontSize.xs, fontWeight: '600', color: colors.danger, marginVertical: 6 },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  label: { fontSize: fontSize.xs, fontWeight: '700', color: colors.muted, marginTop: 6 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 10, fontSize: fontSize.sm, color: colors.ink, backgroundColor: '#FFFFFF', marginTop: 4 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
});
