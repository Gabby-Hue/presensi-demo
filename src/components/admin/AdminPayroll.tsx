import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { Feather } from '@expo/vector-icons';
import { AttendanceRecord, OfficeSettings, ShiftSwap, UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { Payslip, PayrollService } from '../../services/payrollService';
import { exportPayrollXLSX } from '../../services/exportService';
import { printPayslip } from '../../services/printService';
import { select, succeed, fail } from '../../services/feedbackService';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { todayWIB } from '../../utils/dates';
import { swapOverrides } from '../../utils/shifts';
import { BPJS, BPJS_KEYS, DEFAULT_BPJS, PayCut, PayDraft, PayRules, PayrollRow, Salary, buildPayroll, calcBpjs, calcPay, monthLabel, payLines, rupiah } from '../../utils/payroll';
import { deptName } from '../../utils/staff';
import { BulkSalary } from './BulkSalary';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DepartmentFilter } from '../ui/DepartmentFilter';
import { Modal } from '../ui/Modal';
import { PercentInput } from '../ui/PercentInput';
import { PayBreakdown, TakeHome } from '../ui/PayBreakdown';
import { t } from '../../i18n';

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

const NO_PAY: Salary = { base: 0, allowance: 0, bpjs: {} };
const NO_ADJ: PayDraft = { adds: [], cuts: [], note: '' };
const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/** Baris presensi yang bisa dibaca; angka nol tidak ditulis. */
const attendanceText = (a: PayrollRow) =>
  [
    'hadir ' + a.hadir + ' dari ' + a.hariKerja + ' hari kerja',
    a.alpha && 'alpa ' + a.alpha + ' hari',
    a.terlambat && 'telat ' + a.terlambat + ' kali',
    a.jamLembur && 'lembur ' + String(a.jamLembur).replace('.', ',') + ' jam',
  ].filter(Boolean).join(', ');

const MoneyField: React.FC<{ label: string; value: number; onChange: (n: number) => void; style?: object }> = ({ label, value, onChange, style }) => (
  <TextInput style={[styles.input, style]} keyboardType="number-pad" accessibilityLabel={label} placeholder="0" placeholderTextColor={colors.muted}
    value={value ? rupiah(value) : ''} maxLength={18} onChangeText={(t) => onChange(Number(t.replace(/\D/g, '')) || 0)} />
);

const MoneyInput: React.FC<{ label: string; value: number; onChange: (n: number) => void }> = (p) => (
  <View style={{ flex: 1, minWidth: 190 }}>
    <Text style={[styles.label, { marginBottom: 6 }]}>{p.label}</Text>
    <MoneyField {...p} />
  </View>
);

/** Satu baris slip: nama di kiri, angka di kanan. Tanpa onChange = dihitung otomatis. */
const SlipRow: React.FC<{ label: string; hint?: string; value: number; input?: React.ReactNode; onChange?: (n: number) => void; onRemove?: () => void }> = ({ label, hint, value, input, onChange, onRemove }) => (
  <View style={styles.slipRow}>
    <View style={styles.grow}>
      <Text style={styles.slipText}>{label}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
    {input}
    {onRemove && (
      <TouchableOpacity style={styles.remove} onPress={() => { select(); onRemove(); }} accessibilityRole="button" accessibilityLabel={t('Hapus ' + label)}>
        <Feather name="x" size={18} color={colors.muted} />
      </TouchableOpacity>
    )}
    {onChange ? <MoneyField label={label} value={value} onChange={onChange} style={styles.money} /> : <Text style={[styles.auto, !!input && { minWidth: 102 }]}>{rupiah(value)}</Text>}
  </View>
);

/** Baris yang namanya bebas, mis. uang makan atau kasbon. */
const NamedRows: React.FC<{ kind: 'pendapatan' | 'potongan'; list: PayCut[]; onChange: (list: PayCut[]) => void }> = ({ kind, list, onChange }) => {
  const set = (i: number, c: Partial<PayCut>) => onChange(list.map((x, j) => (j === i ? { ...x, ...c } : x)));
  return (
    <>
      {list.map((c, i) => {
        const name = c.label || kind + ' ' + (i + 1);
        return (
          <View key={i} style={styles.slipRow}>
            <TextInput style={[styles.input, styles.grow, { paddingHorizontal: 10 }]} value={c.label} maxLength={40} onChangeText={(label) => set(i, { label })}
              placeholder="Nama" placeholderTextColor={colors.muted} accessibilityLabel={'Nama ' + kind + ' ' + (i + 1)} />
            <TouchableOpacity style={styles.remove} onPress={() => { select(); onChange(list.filter((_, j) => j !== i)); }} accessibilityRole="button" accessibilityLabel={t('Hapus ' + name)}>
              <Feather name="x" size={18} color={colors.muted} />
            </TouchableOpacity>
            <MoneyField label={'Jumlah ' + name} value={c.amount} onChange={(amount) => set(i, { amount })} style={styles.money} />
          </View>
        );
      })}
      <TouchableOpacity style={styles.addRow} onPress={() => { select(); onChange([...list, { label: '', amount: 0 }]); }} accessibilityRole="button">
        <Feather name="plus" size={18} color={colors.primaryDark} />
        <Text style={styles.link}>Tambah {kind}</Text>
      </TouchableOpacity>
    </>
  );
};

const Subtotal: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <View style={styles.subtotal}>
    <Text style={styles.name}>{label}</Text>
    <Text style={styles.amount}>{rupiah(value)}</Text>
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
  const [dept, setDept] = useState(''); // kosong = semua departemen
  const [bulk, setBulk] = useState(false);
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
    return buildPayroll(staff, ready.records, ready.shifts, offices, month, today).map((attendance) => {
      const saved = ready.salaries[attendance.userId] || NO_PAY;
      const draft = saved.drafts?.[month];
      return { user: staff.find((u) => u.id === attendance.userId)!, attendance, note: draft?.note, pay: calcPay(attendance, saved, rules || ready.rules, draft) };
    });
  }, [ready, rules, users, offices, month, today]);

  if (!companyId) {
    return <Card title="Gaji bulanan"><Text style={styles.sub}>Akun admin ini belum terhubung ke perusahaan.</Text></Card>;
  }

  const shownDrafts = drafts.filter((d) => !dept || deptName(d.user.department) === dept);
  const shownSlips = (ready?.slips || []).filter((s) => !dept || deptName(s.department) === dept);
  const payable = shownDrafts.filter((d) => d.pay.base > 0 && d.pay.total >= 0);
  const skipped = shownDrafts.length - payable.length;
  const unfilled = shownDrafts.filter((d) => !d.pay.base).length;
  const current = editing && drafts.find((d) => d.user.id === editing.id);
  const livePay = current && rules ? calcPay(current.attendance, salary, rules, adj) : null;
  const slip = current && livePay ? payLines(livePay, current.attendance) : null;
  const bpjs = salary.bpjs || {};
  // Isian slip ikut disimpan per bulan, jadi Simpan tidak membuang bonus, potongan, atau catatan
  const withDraft = (): Salary => {
    const { [month]: _, ...drafts } = salary.drafts || {};
    const draft = { ...adj, adds: adj.adds.filter((c) => c.amount), cuts: adj.cuts.filter((c) => c.amount) };
    return { ...salary, drafts: draft.adds.length || draft.cuts.length || draft.note.trim() ? { ...drafts, [month]: draft } : drafts };
  };
  const addBpjs = () => {
    select();
    setSalary({ ...salary, bpjs: { ...DEFAULT_BPJS, ...bpjs } });
    setAdj({ ...adj, cuts: adj.cuts.filter((c) => c.label.trim() || c.amount) }); // baris kosong dari Tambah potongan tidak jadi dipakai
  };
  const unfinished = month === thisMonth ? ' Bulan ini belum selesai, absen setelah hari ini tidak akan ikut dihitung.' : '';
  const rulesChanged = !!ready && !!rules && JSON.stringify(rules) !== JSON.stringify(ready.rules);

  // Semua karyawan bulan itu, termasuk yang sudah final
  const downloadAttendance = () => {
    if (!ready) return;
    select();
    const staff = users
      .filter((u) => (u.createdAt || '').slice(0, 7) <= month && (!dept || deptName(u.department) === dept))
      .map((u) => ({ ...u, shiftOverrides: swapOverrides(ready.swaps, u.id) }));
    exportPayrollXLSX(buildPayroll(staff, ready.records, ready.shifts, offices, month, today), `rekap-kehadiran-gaji-${month}.xlsx`);
  };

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
        await PayrollService.saveSalaries(companyId, { [current.user.id]: withDraft() });
        await PayrollService.finalize(companyId, month, [{ user: current.user, attendance: current.attendance, pay: livePay, note: adj.note }]);
      });
    }
  };

  const openDraft = (u: UserProfile) => {
    select();
    setError(null);
    setSalary(ready?.salaries[u.id] || NO_PAY);
    setAdj(ready?.salaries[u.id]?.drafts?.[month] || NO_ADJ);
    setEditing(u);
  };

  const moveMonth = (n: number) => {
    select();
    setMonth((m) => shiftMonth(m, n));
  };

  return (
    <View>
      <Card>
        <View style={styles.top}>
        <View style={styles.monthNav}>
          <TouchableOpacity onPress={() => moveMonth(-1)} disabled={bulk} style={[styles.navBtn, bulk && { opacity: 0.35 }]} accessibilityLabel={t('Bulan sebelumnya')}>
            <Feather name="chevron-left" size={20} color={colors.ink} />
          </TouchableOpacity>
          <Text style={styles.month}>{monthLabel(month)}</Text>
          <TouchableOpacity onPress={() => moveMonth(1)} disabled={bulk || month >= thisMonth} style={[styles.navBtn, (bulk || month >= thisMonth) && { opacity: 0.35 }]} accessibilityLabel={t('Bulan berikutnya')}>
            <Feather name="chevron-right" size={18} color={colors.ink} />
          </TouchableOpacity>
        </View>
          {ready && <DepartmentFilter people={[...drafts.map((d) => d.user), ...ready.slips]} value={dept} onChange={setDept} />}
        </View>
        <Text style={[styles.sub, { marginTop: spacing.sm }]}>Slip terlihat oleh karyawan setelah difinalkan.</Text>
        {error && !bulk ? <Text style={styles.error}>{error}</Text> : null}
        {!ready ? (
          error ? <Button title="Coba lagi" variant="outline" onPress={load} /> : <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
        ) : bulk ? (
          <BulkSalary
            staff={shownDrafts.map((d) => d.user)}
            salaries={ready.salaries}
            busy={busy}
            error={error}
            onCancel={() => { setError(null); setBulk(false); }}
            onSave={(changed) => run(async () => {
              await PayrollService.saveSalaries(companyId, changed);
              setBulk(false);
            })}
          />
        ) : (
          <>
            {shownDrafts.length > 0 && (
              <View style={[styles.top, { alignItems: 'center', marginTop: spacing.lg, marginBottom: spacing.sm }]}>
                <View>
                  <Text style={[styles.section, { marginTop: 0, marginBottom: 0 }]}>Belum final, {shownDrafts.length} karyawan</Text>
                  {unfilled > 0 && <Text style={styles.warn}>{unfilled} gajinya belum diisi</Text>}
                </View>
                {shownDrafts.length > 1 && (
                  <Button title="Isi gaji sekaligus" variant={unfilled ? 'primary' : 'outline'} fullWidth={false} disabled={busy} onPress={() => { select(); setError(null); setBulk(true); }} />
                )}
              </View>
            )}
            {shownDrafts.map(({ user, attendance, pay }) => (
              <TouchableOpacity key={user.id} style={styles.row} onPress={() => openDraft(user)} accessibilityRole="button" accessibilityLabel={t('Atur gaji ' + user.fullName)}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name} numberOfLines={1}>{user.fullName}</Text>
                  <Text style={styles.sub}>{deptName(user.department)}, {attendanceText(attendance)}</Text>
                  {(user.createdAt || '').slice(0, 7) === month && <Text style={styles.warn}>Baru bergabung bulan ini, gaji pokok dihitung penuh</Text>}
                </View>
                {pay.base > 0
                  ? <Text style={[styles.amount, pay.total < 0 && { color: colors.dangerInk }]}>{rupiah(pay.total)}</Text>
                  : <Text style={styles.warn}>Isi gaji</Text>}
                <Feather name="chevron-right" size={18} color={colors.faint} />
              </TouchableOpacity>
            ))}
            {payable.length > 0 && (
              <Button title={'Finalkan gaji ' + payable.length + ' karyawan'} loading={busy} disabled={busy || rulesChanged} fullWidth={false} style={styles.submit} onPress={() => setConfirm('all')} />
            )}
            {rulesChanged && <Text style={styles.warn}>Simpan aturan di bawah dulu sebelum memfinalkan.</Text>}

            {shownSlips.length > 0 && <Text style={styles.section}>Sudah final, {shownSlips.length} karyawan</Text>}
            {shownSlips.map((s) => (
              <TouchableOpacity key={s.id} style={styles.row} onPress={() => { select(); setError(null); setViewing(s); }} accessibilityRole="button" accessibilityLabel={t('Lihat slip ' + s.userName)}>
                <Text style={[styles.name, { flex: 1 }]} numberOfLines={1}>{s.userName}</Text>
                <Text style={styles.amount}>{rupiah(s.total)}</Text>
                <Feather name="chevron-right" size={18} color={colors.faint} />
              </TouchableOpacity>
            ))}
            {shownSlips.length > 0 && (
              <View style={styles.sumRow}>
                <Text style={styles.name}>Total</Text>
                <Text style={styles.amount}>{rupiah(shownSlips.reduce((a, s) => a + s.total, 0))}</Text>
              </View>
            )}
            {shownDrafts.length + shownSlips.length > 0 && (
              <Button title="Unduh rekap kehadiran" icon="download" variant="outline" fullWidth={false} style={styles.submit} onPress={downloadAttendance} />
            )}
            {!shownDrafts.length && !shownSlips.length && <Text style={styles.sub}>Belum ada karyawan {dept ? 'departemen ' + dept + ' ' : ''}di bulan ini.</Text>}
          </>
        )}
      </Card>

      {ready && rules && (
        <Card title="Aturan gaji" subtitle="Berlaku untuk semua karyawan. Slip yang sudah final tidak berubah.">
          <View style={styles.fields}>
            <MoneyInput label="Potongan alpa, per hari" value={rules.alphaPerDay} onChange={(n) => setRules({ ...rules, alphaPerDay: n })} />
            <MoneyInput label="Potongan telat, per kali" value={rules.latePerEvent} onChange={(n) => setRules({ ...rules, latePerEvent: n })} />
            <MoneyInput label="Upah lembur, per jam" value={rules.overtimePerHour} onChange={(n) => setRules({ ...rules, overtimePerHour: n })} />
          </View>
          {error && !bulk && !editing && !viewing ? <Text style={styles.error}>{error}</Text> : null}
          <Button title="Simpan aturan" variant="outline" disabled={busy || !rulesChanged} fullWidth={false} style={styles.submit}
            onPress={() => run(() => PayrollService.saveRules(companyId, rules), false)} />
        </Card>
      )}

      <Modal visible={!!current} onClose={() => setEditing(null)} title={current ? 'Slip gaji ' + current.user.fullName : ''}>
        {current && livePay && slip && rules && (
          <View>
            <Text style={styles.sub}>{monthLabel(month)}, {attendanceText(current.attendance)}</Text>
            <Text style={styles.section}>Pendapatan</Text>
            <SlipRow label="Gaji pokok" value={salary.base} onChange={(base) => setSalary({ ...salary, base })} />
            <SlipRow label="Tunjangan tetap" value={salary.allowance} onChange={(allowance) => setSalary({ ...salary, allowance })} />
            {current.attendance.jamLembur > 0 && (
              <SlipRow label="Lembur" value={livePay.overtime}
                hint={rules.overtimePerHour ? String(current.attendance.jamLembur).replace('.', ',') + ' jam x ' + rupiah(rules.overtimePerHour) : 'Upah per jam belum diisi di Aturan gaji'} />
            )}
            <NamedRows kind="pendapatan" list={adj.adds} onChange={(adds) => setAdj({ ...adj, adds })} />
            <Subtotal label="Total pendapatan" value={slip.incomeTotal} />

            <Text style={styles.section}>Potongan</Text>
            {current.attendance.alpha > 0 && (
              <SlipRow label="Alpa" value={livePay.alphaCut}
                hint={rules.alphaPerDay ? current.attendance.alpha + ' hari x ' + rupiah(rules.alphaPerDay) : current.attendance.alpha + ' hari, tarif belum diisi di Aturan gaji'} />
            )}
            {current.attendance.terlambat > 0 && (
              <SlipRow label="Telat" value={livePay.lateCut}
                hint={rules.latePerEvent ? current.attendance.terlambat + ' kali x ' + rupiah(rules.latePerEvent) : current.attendance.terlambat + ' kali, tarif belum diisi di Aturan gaji'} />
            )}
            {calcBpjs(salary).map((l) => (
              <SlipRow key={l.key} label={BPJS[l.key].name} value={l.amount}
                input={<PercentInput label={'Persen ' + BPJS[l.key].name} value={l.rate} onChange={(n) => setSalary({ ...salary, bpjs: { ...bpjs, [l.key]: n } })} />}
                onRemove={() => {
                  const { [l.key]: _, ...rest } = bpjs;
                  setSalary({ ...salary, bpjs: rest });
                }} />
            ))}
            <NamedRows kind="potongan" list={adj.cuts} onChange={(cuts) => setAdj({ ...adj, cuts })} />
            {adj.cuts.length > 0 && BPJS_KEYS.some((k) => bpjs[k] === undefined) && (
              <TouchableOpacity style={styles.suggest} onPress={addBpjs} accessibilityRole="button">
                <Text style={styles.suggestText}>Tambahkan BPJS</Text>
                <Text style={styles.hint}>Dipotong dari gaji tiap bulan, persennya bisa diubah</Text>
              </TouchableOpacity>
            )}
            <Subtotal label="Total potongan" value={slip.cutTotal} />

            <TakeHome total={livePay.total} />
            <Text style={[styles.label, { marginTop: spacing.lg, marginBottom: 6 }]}>Catatan di slip (boleh kosong)</Text>
            <TextInput style={styles.input} value={adj.note} onChangeText={(note) => setAdj({ ...adj, note })} placeholder="Contoh: kasbon cicilan kedua"
              placeholderTextColor={colors.muted} accessibilityLabel="Catatan di slip" />
            {livePay.total < 0 && <Text style={styles.error}>Potongan melebihi gaji, belum bisa difinalkan.</Text>}
            {rulesChanged && <Text style={styles.warn}>Aturan gaji belum disimpan. Simpan dulu sebelum memfinalkan.</Text>}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.actions}>
              <View style={{ flex: 1 }}>
                <Button title="Simpan" variant="outline" disabled={busy} onPress={() => run(() => PayrollService.saveSalaries(companyId, { [current.user.id]: withDraft() }))} />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="Finalkan" loading={busy} disabled={busy || rulesChanged || salary.base <= 0 || livePay.total < 0} onPress={() => setConfirm('one')} />
              </View>
            </View>
            <Text style={[styles.sub, { marginTop: spacing.sm }]}>Simpan: masih bisa diubah, belum terlihat karyawan. Finalkan: angkanya dikunci dan slip muncul di akun karyawan.</Text>
          </View>
        )}
      </Modal>

      <Modal visible={!!viewing} onClose={() => setViewing(null)} title={viewing ? viewing.userName + ', ' + monthLabel(viewing.month) : ''}>
        {viewing && (
          <View>
            <PayBreakdown pay={viewing} attendance={viewing.attendance} note={viewing.note} />
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.actions}>
              <View style={{ flex: 1 }}>
                <Button title="Batalkan final" variant="outline" textColor={colors.dangerInk} disabled={busy} onPress={() => setConfirm('cancel')} />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="Cetak atau PDF" onPress={() => printPayslip(viewing, currentAdmin.companyName)} />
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
                ? payable.length + ' karyawan' + (dept ? ' departemen ' + dept : '') + ', total ' + rupiah(payable.reduce((a, d) => a + d.pay.total, 0)) + '. Sudah termasuk lembur, alpa, telat, BPJS, serta tambahan dan potongan yang sudah disimpan.' +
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
  top: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md, zIndex: 10 },
  monthNav: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  navBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md },
  month: { minWidth: 150, textAlign: 'center', fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  section: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink, marginTop: spacing.xl, marginBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 60, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  name: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  sub: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22, marginTop: 2 },
  warn: { fontSize: fontSize.sm, fontWeight: '500', color: colors.warningInk, lineHeight: 22 },
  amount: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, textAlign: 'right', fontVariant: ['tabular-nums'] },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.md, paddingRight: 28, borderTopWidth: 1, borderTopColor: colors.borderStrong },
  error: { fontSize: fontSize.sm, color: colors.dangerInk, lineHeight: 22, marginVertical: spacing.xs },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink },
  input: {
    minHeight: touch.inputMinHeight,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    fontSize: fontSize.sm,
    color: colors.ink,
    backgroundColor: colors.surface,
    fontVariant: ['tabular-nums'],
  },
  submit: { marginTop: spacing.md, alignSelf: 'flex-start' },
  grow: { flex: 1, minWidth: 0 },
  suggest: { minHeight: 44, justifyContent: 'center', paddingVertical: spacing.sm, paddingHorizontal: 14, marginBottom: spacing.sm, borderRadius: radius.md, backgroundColor: colors.surfaceSoft },
  suggestText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.muted },
  slipRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingVertical: 4 },
  slipText: { fontSize: fontSize.sm, color: colors.ink },
  hint: { fontSize: fontSize.xs, lineHeight: 18, color: colors.muted },
  money: { width: 132, paddingHorizontal: 10, textAlign: 'right' },
  auto: { paddingLeft: spacing.xs, paddingRight: 11, textAlign: 'right', fontSize: fontSize.sm, color: colors.ink, fontVariant: ['tabular-nums'] },
  remove: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 44, alignSelf: 'flex-start' },
  link: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  subtotal: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingTop: spacing.sm, paddingRight: 11, borderTopWidth: 1, borderTopColor: colors.border },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
});
