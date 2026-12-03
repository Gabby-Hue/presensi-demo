import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { SelectDropdown } from '../ui/SelectDropdown';
import { colors, fontSize, radius } from '../../theme';
import { select, succeed, fail } from '../../services/feedbackService';
import { DAY_LABELS, OFF, ShiftSchedule, isOvernight, shiftIdFor, validateShiftTimes, weekPattern } from '../../utils/shifts';
import { todayWIB } from '../../utils/dates';
import { formatTimeInput, startTimeChange } from '../../utils/time';

interface Props {
  currentAdmin: UserProfile;
  users: UserProfile[];
  onChanged: () => void;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
// Kosong agar admin langsung mengetik; jam telat & pulang terisi otomatis dari jam masuk.
const emptyForm = { name: '', start: '', end: '', late: '' };
const TIME_PLACEHOLDER = { start: '08:00', late: '08:30', end: '16:00' } as const;

const shiftColor = (s: WorkShift, list: WorkShift[]) => SHIFT_COLORS[Math.max(0, list.findIndex((x) => x.id === s.id)) % SHIFT_COLORS.length];
const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Senin dulu
const SHIFT_COLORS = [
  { bg: '#DBEAFE', text: '#1E40AF' },
  { bg: '#FEF3C7', text: '#92400E' },
  { bg: '#E0E7FF', text: '#3730A3' },
  { bg: '#CCFBF1', text: '#115E59' },
];
const OFF_COLOR = { bg: '#FEE2E2', text: '#B91C1C' };
const OFFICE_COLOR = { bg: colors.surfaceSoft, text: colors.muted };

/**
 * Shift per departemen (opsional). Departemen tanpa shift tetap ikut jam kantor.
 * Tiap karyawan punya satu jadwal mingguan: setiap hari berisi shift, libur, atau jam kantor.
 * Shift boleh lewat tengah malam (mis. 22:00 - 06:00).
 */
export const AdminShiftManager: React.FC<Props> = ({ currentAdmin, users, onChanged }) => {
  const companyId = currentAdmin.role === 'superadmin' ? undefined : currentAdmin.companyId || undefined;
  const [departments, setDepartments] = useState<string[]>([]);
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openDept, setOpenDept] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // jadwal lokal agar perubahan langsung terlihat sebelum daftar user di-refresh (null = jam kantor)
  const [schedules, setSchedules] = useState<Record<string, ShiftSchedule | null>>({});
  // isian yang dipasang saat hari diketuk: id shift atau OFF
  const [brush, setBrush] = useState<string | null>(null);
  // Divisi yang baru ditambahkan admin (belum punya jam shift) agar tetap tampil.
  const [addedDepts, setAddedDepts] = useState<string[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  // id shift yang sedang diedit (null = form tambah)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ type: 'shift'; shift: WorkShift } | { type: 'dept'; dept: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [depts, list] = await Promise.all([
        AttendanceService.getDepartments(companyId),
        AttendanceService.getShifts(companyId),
      ]);
      setDepartments(depts);
      setShifts(list);
      setLoadError(null);
    } catch (e: any) {
      const msg = String(e?.message || e);
      setLoadError(
        /relation .*shifts.* does not exist|42P01/i.test(msg + (e?.code || ''))
          ? 'Tabel shift belum ada. Jalankan supabase/migrations/20261120082208_add_shifts.sql di Supabase SQL Editor.'
          : 'Gagal memuat data shift. Periksa koneksi lalu buka menu ini lagi. (' + msg + ')'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [companyId]);

  const withLocal = (u: UserProfile): UserProfile =>
    u.id in schedules ? { ...u, shiftId: null, shiftSchedule: schedules[u.id] } : u;
  const employeesByDept = useMemo(() => {
    const m: Record<string, UserProfile[]> = {};
    users.filter((u) => u.role === 'employee').forEach((u) => {
      (m[u.department || 'None'] ||= []).push(u);
    });
    return m;
  }, [users]);

  const addShift = async (dept: string) => {
    const name = form.name.trim();
    if (!name) return setFormError('Nama shift wajib diisi (mis. Shift Pagi).');
    if (![form.start, form.end, form.late].every((t) => TIME_RE.test(t))) return setFormError('Format jam harus HH:MM, mis. 07:00.');
    const timeError = validateShiftTimes(form.start, form.end, form.late);
    if (timeError) return setFormError(timeError);
    setBusy(true);
    setFormError(null);
    try {
      if (editingId) {
        const updated = await AttendanceService.updateShift(editingId, {
          name,
          startTime: form.start,
          endTime: form.end,
          lateDeadline: form.late,
        });
        setShifts((list) => list.map((s) => (s.id === updated.id ? updated : s)));
        setEditingId(null);
        setForm(emptyForm);
        setFormOpen(false);
        succeed();
        onChanged();
        return;
      }
      const created = await AttendanceService.addShift({
        companyId: companyId || null,
        department: dept,
        name,
        startTime: form.start,
        endTime: form.end,
        lateDeadline: form.late,
      });
      setShifts((s) => [...s, created]);
      setForm(emptyForm);
      setFormOpen(false);
      succeed();
    } catch (e: any) {
      fail();
      setFormError(e?.message || (editingId ? 'Gagal menyimpan perubahan shift.' : 'Gagal menambah shift.'));
    } finally {
      setBusy(false);
    }
  };

  const removeShift = async (s: WorkShift) => {
    setBusy(true);
    try {
      await AttendanceService.deleteShift(s.id);
      setShifts((list) => list.filter((x) => x.id !== s.id));
      succeed();
      onChanged();
    } catch (e: any) {
      fail();
      setFormError(e?.message || 'Gagal menghapus shift.');
    } finally {
      setBusy(false);
    }
  };

  const removeDept = async (dept: string) => {
    setBusy(true);
    setFormError(null);
    try {
      const deptShifts = shifts.filter((s) => s.department === dept);
      for (const s of deptShifts) await AttendanceService.deleteShift(s.id);
      const staff = employeesByDept[dept] || [];
      for (const u of staff) {
        if (hasAnyShift(u)) await AttendanceService.setUserShiftSchedule(u.id, null);
      }
      const ids = new Set(deptShifts.map((s) => s.id));
      setShifts((list) => list.filter((s) => !ids.has(s.id)));
      setSchedules((sc) => ({ ...sc, ...Object.fromEntries(staff.map((u) => [u.id, null])) }));
      setAddedDepts((d) => d.filter((x) => x !== dept));
      if (openDept === dept) setOpenDept(null);
      succeed();
      onChanged();
    } catch (e: any) {
      fail();
      setFormError(e?.message || 'Gagal menghapus divisi dari shift.');
    } finally {
      setBusy(false);
    }
  };

  // Antrian simpan per karyawan agar ketukan cepat tidak saling menimpa di database.
  const saveQueue = useRef<Record<string, Promise<void>>>({});
  const latest = useRef<Record<string, ShiftSchedule | null>>({});

  const saveWeek = (u: UserProfile, next: ShiftSchedule | null) => {
    select();
    setFormError(null);
    latest.current[u.id] = next;
    setSchedules((s) => ({ ...s, [u.id]: next }));
    saveQueue.current[u.id] = (saveQueue.current[u.id] || Promise.resolve()).then(async () => {
      if (latest.current[u.id] !== next) return; // sudah ada perubahan lebih baru yang memuat perubahan ini
      try {
        await AttendanceService.setUserShiftSchedule(u.id, next);
      } catch (e: any) {
        fail();
        setFormError('Jadwal ' + u.fullName + ' gagal disimpan. ' + (e?.message || ''));
        // kembali ke data tersimpan, kecuali admin sudah mengubah lagi
        if (latest.current[u.id] === next) {
          setSchedules((s) => {
            const { [u.id]: _, ...rest } = s;
            return rest;
          });
        }
      }
      onChanged();
    });
  };

  /** Isi satu hari, atau semua hari yang bukan libur bila day tidak diberikan. */
  const paint = (u: UserProfile, value: string, day?: number) => {
    const week = weekPattern(withLocal(u), shifts);
    saveWeek(u, Object.fromEntries(week.map((v, d) => [d, d === day || (day === undefined && v !== OFF) ? value : v])));
  };

  const today = todayWIB();
  const membersOf = (s: WorkShift) =>
    users.filter((u) => u.role === 'employee' && shiftIdFor(withLocal(u), today, shifts) === s.id);

  const hasAnyShift = (u: UserProfile) => {
    const x = withLocal(u);
    return !!x.shiftId || Object.keys(x.shiftSchedule || {}).length > 0;
  };

  const renderWeek = (u: UserProfile, deptShifts: WorkShift[], active: string) => {
    const week = weekPattern(withLocal(u), shifts);
    const offDays = WEEK.filter((d) => week[d] === OFF);
    return (
      <View key={u.id} style={styles.staffBlock}>
        <View style={styles.staffRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.staffName} numberOfLines={1}>{u.fullName}</Text>
            <Text style={[styles.deptSub, !offDays.length && { color: '#B45309', fontWeight: '700' }]}>
              {offDays.length ? 'Libur ' + offDays.map((d) => DAY_LABELS[d]).join(', ') : 'Belum ada hari libur'}
            </Text>
          </View>
          {active !== OFF && (
            <TouchableOpacity onPress={() => paint(u, active)} hitSlop={8} accessibilityLabel={'Isi semua hari kerja ' + u.fullName}>
              <Text style={styles.linkText}>Isi hari kerja</Text>
            </TouchableOpacity>
          )}
          {hasAnyShift(u) && (
            <TouchableOpacity onPress={() => saveWeek(u, null)} hitSlop={8} accessibilityLabel={'Kembalikan ' + u.fullName + ' ke jam kantor'}>
              <Text style={[styles.linkText, { color: colors.muted }]}>Reset</Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.weekRow}>
          {WEEK.map((d) => {
            const s = shifts.find((x) => x.id === week[d]);
            const c = week[d] === OFF ? OFF_COLOR : s ? shiftColor(s, deptShifts) : OFFICE_COLOR;
            const label = week[d] === OFF ? 'Libur' : s ? s.startTime : 'Kantor';
            return (
              <TouchableOpacity key={d} onPress={() => paint(u, active, d)} style={[styles.dayCell, { backgroundColor: c.bg }]}
                accessibilityRole="button" accessibilityLabel={u.fullName + ', ' + DAY_LABELS[d] + ': ' + (s ? s.name : label)}>
                <Text style={[styles.dayName, { color: c.text }]}>{DAY_LABELS[d]}</Text>
                <Text style={[styles.dayValue, { color: c.text }]} numberOfLines={1}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  };

  const visibleDepts = departments.filter(
    (d) =>
      shifts.some((s) => s.department === d) ||
      addedDepts.includes(d) ||
      (employeesByDept[d] || []).some(hasAnyShift)
  );
  const hiddenDepts = departments.filter((d) => !visibleDepts.includes(d));

  const addDept = (dept: string) => {
    select();
    setAddedDepts((d) => (d.includes(dept) ? d : [...d, dept]));
    setOpenDept(dept);
    setForm(emptyForm);
    setFormError(null);
    setFormOpen(true);
  };

  if (currentAdmin.role !== 'superadmin' && !currentAdmin.companyId) {
    return (
      <Card title="Shift Kerja" subtitle="Akun admin ini belum terhubung ke perusahaan." icon="clock">
        <Text style={styles.error}>Hubungi admin pusat untuk menautkan akun ini ke perusahaan sebelum mengatur shift.</Text>
      </Card>
    );
  }

  return (
    <Card title="Shift Kerja" subtitle="Pilih divisi, buat jam shiftnya, lalu isi jadwal mingguan tiap karyawan termasuk hari liburnya. Divisi lain tetap jam kantor." icon="clock">
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 16 }} />
      ) : loadError ? (
        <Text style={styles.error}>{loadError}</Text>
      ) : (
        <View style={{ gap: 8 }}>
          <Text style={styles.label}>Tambah divisi</Text>
          <SelectDropdown
            options={hiddenDepts.map((d) => ({ value: d, label: d }))}
            value=""
            onChange={addDept}
            icon="plus"
            placeholder={hiddenDepts.length ? 'Pilih divisi yang memakai shift' : 'Semua divisi sudah ditambahkan'}
            emptyText="Semua divisi sudah ditambahkan."
            accessibilityLabel="Tambah divisi yang memakai shift"
          />

          {visibleDepts.length === 0 && (
            <View style={styles.emptyBox}>
              <Feather name="clock" size={22} color={colors.muted} />
              <Text style={styles.emptyTitle}>Belum ada divisi yang memakai shift</Text>
              <Text style={styles.deptSub}>Semua karyawan masih memakai jam kantor. Pilih divisi di atas untuk mulai.</Text>
            </View>
          )}

          {visibleDepts.map((dept) => {
            const deptShifts = shifts.filter((s) => s.department === dept);
            const staff = employeesByDept[dept] || [];
            const open = openDept === dept;
            const active = brush === OFF || deptShifts.some((s) => s.id === brush) ? brush! : deptShifts[0]?.id;
            return (
              <View key={dept} style={styles.dept}>
                <TouchableOpacity
                  style={styles.deptHead}
                  activeOpacity={0.8}
                  onPress={() => {
                    select();
                    setOpenDept(open ? null : dept);
                    setForm(emptyForm);
                    setFormError(null);
                    setFormOpen(false);
                    setEditingId(null);
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.deptName}>{dept}</Text>
                    <Text style={styles.deptSub}>
                      {deptShifts.length ? `${deptShifts.length} jam shift · ${staff.length} karyawan` : `Belum ada jam shift · ${staff.length} karyawan`}
                    </Text>
                  </View>
                  <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
                </TouchableOpacity>

                {open && (
                  <View style={styles.body}>
                    <Text style={styles.step}>1. Jam shift</Text>
                    {deptShifts.map((s) => (
                      <View key={s.id} style={styles.shiftRow}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.shiftName}>{s.name}</Text>
                          <Text style={styles.deptSub}>
                            {s.startTime} - {s.endTime} WIB{isOvernight(s) ? ' (lewat tengah malam)' : ''} · telat setelah {s.lateDeadline}
                          </Text>
                          {(() => {
                            const mem = membersOf(s);
                            return (
                              <Text style={styles.members} numberOfLines={2}>
                                {mem.length ? 'Hari ini ' + mem.length + ' orang: ' + mem.map((u) => u.fullName).join(', ') : 'Hari ini belum ada karyawan'}
                              </Text>
                            );
                          })()}
                        </View>
                        <TouchableOpacity
                          onPress={() => {
                            select();
                            setEditingId(s.id);
                            setForm({ name: s.name, start: s.startTime, end: s.endTime, late: s.lateDeadline });
                            setFormError(null);
                            setFormOpen(true);
                          }}
                          disabled={busy}
                          hitSlop={10}
                          style={{ marginRight: 14 }}
                          accessibilityLabel={`Ubah ${s.name}`}
                        >
                          <Feather name="edit-2" size={16} color={busy ? colors.faint : colors.primary} />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => { select(); setConfirm({ type: 'shift', shift: s }); }} disabled={busy} hitSlop={10} accessibilityLabel={`Hapus ${s.name}`}>
                          <Feather name="trash-2" size={17} color={busy ? colors.faint : colors.danger} />
                        </TouchableOpacity>
                      </View>
                    ))}

                    {deptShifts.length === 0 && !formOpen && (
                      <Text style={[styles.deptSub, { marginTop: 8 }]}>Belum ada jam shift. Buat jam shift pertama untuk divisi ini.</Text>
                    )}

                    {formOpen ? (
                      <View style={styles.formBox}>
                        <Text style={styles.label}>{editingId ? 'Ubah jam shift' : 'Jam shift baru'}</Text>
                        <TextInput style={styles.input} placeholder="Nama shift, mis. Shift Pagi" value={form.name}
                          placeholderTextColor={colors.faint} accessibilityLabel="Nama shift"
                          onChangeText={(t) => setForm((f) => ({ ...f, name: t }))} />
                        <View style={styles.row}>
                          {([['start', 'Masuk'], ['late', 'Batas telat'], ['end', 'Pulang']] as const).map(([k, lbl]) => (
                            <View key={k} style={{ flex: 1 }}>
                              <Text style={styles.label}>{lbl}</Text>
                              <TextInput style={styles.input} value={form[k]} placeholder={TIME_PLACEHOLDER[k]} placeholderTextColor={colors.faint}
                                maxLength={5} keyboardType="number-pad" accessibilityLabel={lbl}
                                onChangeText={(t) => {
                                  if (k !== 'start') return setForm((f) => ({ ...f, [k]: formatTimeInput(t) }));
                                  const p = startTimeChange(t);
                                  setForm((f) => ({ ...f, start: p.start, ...(p.late ? { late: p.late } : {}), ...(p.end ? { end: p.end } : {}) }));
                                }} />
                            </View>
                          ))}
                        </View>
                        <Text style={[styles.deptSub, { marginTop: 4 }]}>Ketik jam masuk (mis. 0800), batas telat +30 menit dan jam pulang +8 jam terisi otomatis dan bisa diubah. Jam pulang lebih kecil dari jam masuk berarti lewat tengah malam.</Text>
                        {formError ? <Text style={styles.error}>{formError}</Text> : null}
                        <View style={styles.row}>
                          <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => { select(); setFormOpen(false); setEditingId(null); setForm(emptyForm); setFormError(null); }}>
                            <Text style={styles.secondaryBtnText}>Batal</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={[styles.addBtn, { flex: 2 }, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => addShift(dept)}>
                            <Feather name="check" size={14} color="#FFFFFF" style={{ marginRight: 6 }} />
                            <Text style={styles.addBtnText}>{editingId ? 'Simpan perubahan' : 'Simpan jam shift'}</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <TouchableOpacity style={styles.secondaryBtn} onPress={() => { select(); setEditingId(null); setForm(emptyForm); setFormError(null); setFormOpen(true); }}>
                        <Feather name="plus" size={14} color={colors.primary} style={{ marginRight: 6 }} />
                        <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>Tambah jam shift</Text>
                      </TouchableOpacity>
                    )}

                    {deptShifts.length > 0 && (
                      <>
                        <Text style={[styles.step, { marginTop: 14 }]}>2. Jadwal mingguan</Text>
                        <Text style={styles.deptSub}>
                          Pilih isian di bawah, lalu ketuk harinya. Tersimpan otomatis dan berulang tiap minggu. Hari yang diisi shift tetap masuk walau tanggal merah.
                        </Text>
                        <View style={styles.chips}>
                          {[...deptShifts.map((s) => ({ id: s.id, name: s.name + ' ' + s.startTime + '-' + s.endTime, c: shiftColor(s, deptShifts) })),
                            { id: OFF, name: 'Libur', c: OFF_COLOR }].map((o) => {
                            const on = o.id === active;
                            return (
                              <TouchableOpacity key={o.id} onPress={() => { select(); setBrush(o.id); }} accessibilityRole="button" accessibilityState={{ selected: on }}
                                style={[styles.chip, { backgroundColor: o.c.bg, borderColor: on ? o.c.text : 'transparent' }]}>
                                {on && <Feather name="check" size={13} color={o.c.text} />}
                                <Text style={[styles.chipText, { color: o.c.text }]}>{o.name}</Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                        {formError && !formOpen ? <Text style={styles.error}>{formError}</Text> : null}
                        {staff.length === 0 ? (
                          <Text style={styles.deptSub}>Belum ada karyawan di departemen ini.</Text>
                        ) : (
                          staff.map((u) => renderWeek(u, deptShifts, active))
                        )}
                      </>
                    )}

                    <TouchableOpacity style={styles.deleteDeptBtn} disabled={busy} onPress={() => { select(); setConfirm({ type: 'dept', dept }); }}>
                      <Feather name="trash-2" size={13} color={colors.danger} style={{ marginRight: 6 }} />
                      <Text style={styles.deleteDeptText}>Hapus divisi dari Shift Kerja</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      <ConfirmDialog
        visible={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const c = confirm;
          setConfirm(null);
          if (c?.type === 'shift') removeShift(c.shift);
          else if (c?.type === 'dept') removeDept(c.dept);
        }}
        title={confirm?.type === 'dept' ? 'Hapus divisi dari Shift Kerja?' : 'Hapus jam shift?'}
        message={
          confirm?.type === 'dept'
            ? 'Semua jam shift divisi ' + confirm.dept + ' akan dihapus dan karyawannya kembali ke jam kantor. Karyawan divisi lain yang memakai shift ini juga kembali ke jam kantor.'
            : confirm?.type === 'shift'
            ? confirm.shift.name + ' (' + confirm.shift.startTime + ' - ' + confirm.shift.endTime + ') akan dihapus. Karyawan yang memakai shift ini kembali ke jam kantor pada hari itu.'
            : ''
        }
        confirmText="Hapus"
        icon="trash-2"
        variant="danger"
      />
    </Card>
  );
};

const styles = StyleSheet.create({
  dept: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  deptHead: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 8 },
  deptName: { fontSize: fontSize.md, fontWeight: '800', color: colors.ink },
  deptSub: { fontSize: fontSize.xs, color: colors.muted, marginTop: 2 },
  body: { paddingHorizontal: 12, paddingBottom: 12, gap: 6, borderTopWidth: 1, borderTopColor: colors.border },
  shiftRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  shiftName: { fontSize: fontSize.sm, fontWeight: '700', color: colors.ink },
  label: { fontSize: fontSize.xs, fontWeight: '700', color: colors.muted, marginTop: 6 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 8, fontSize: fontSize.sm, color: colors.ink, backgroundColor: '#FFFFFF', marginTop: 4 },
  row: { flexDirection: 'row', gap: 8 },
  error: { color: colors.danger, fontSize: fontSize.xs, fontWeight: '600', marginTop: 4 },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: 10, marginTop: 8 },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: fontSize.sm },
  emptyBox: { alignItems: 'center', gap: 6, paddingVertical: 24, paddingHorizontal: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: radius.md },
  emptyTitle: { fontSize: fontSize.sm, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  formBox: { gap: 4, marginTop: 8, padding: 10, borderRadius: radius.md, backgroundColor: colors.surfaceSoft, borderWidth: 1, borderColor: colors.border },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, paddingVertical: 10, marginTop: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: '#FFFFFF' },
  secondaryBtnText: { fontWeight: '700', fontSize: fontSize.sm, color: colors.ink },
  deleteDeptBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 14, paddingVertical: 8, borderRadius: radius.md, borderWidth: 1, borderColor: colors.dangerSoft, backgroundColor: '#FFFFFF' },
  deleteDeptText: { color: colors.danger, fontWeight: '700', fontSize: fontSize.xs },
  members: { fontSize: fontSize.xs, color: colors.ink, marginTop: 2 },
  step: { fontSize: fontSize.sm, fontWeight: '800', color: colors.ink, marginTop: 10 },
  staffBlock: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 6 },
  staffRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  staffName: { fontSize: fontSize.sm, fontWeight: '700', color: colors.ink },
  linkText: { fontSize: fontSize.xs, fontWeight: '700', color: colors.primary },
  weekRow: { flexDirection: 'row', gap: 4 },
  dayCell: { flex: 1, minWidth: 0, minHeight: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  dayName: { fontSize: 11, fontWeight: '600' },
  dayValue: { fontSize: 11, fontWeight: '800', marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 8, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 2 },
  chipText: { fontSize: fontSize.xs, fontWeight: '700' },
});
