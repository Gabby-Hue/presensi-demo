import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { IconButton } from '../ui/IconButton';
import { Feather } from '@expo/vector-icons';
import { UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { SelectDropdown } from '../ui/SelectDropdown';
import { colors, fontSize, radius, shiftColors, spacing, touch } from '../../theme';
import { select, succeed, fail } from '../../services/feedbackService';
import { DAY_LABELS, OFF, SHIFT_COLOR_KEYS, ShiftColor, ShiftSchedule, freeShiftColor, isOvernight, shiftColorMap, shiftIdFor, validateShiftTimes, weekPattern } from '../../utils/shifts';
import { todayWIB } from '../../utils/dates';
import { formatTimeInput, startTimeChange } from '../../utils/time';
import { t } from '../../i18n';

interface Props {
  currentAdmin: UserProfile;
  users: UserProfile[];
  onChanged: () => void;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
// Kosong agar admin langsung mengetik; jam telat & pulang terisi otomatis dari jam masuk.
const emptyForm = { name: '', start: '', end: '', late: '', color: SHIFT_COLOR_KEYS[0] as ShiftColor };
const TIME_PLACEHOLDER = { start: '08:00', late: '08:30', end: '16:00' } as const;

const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Senin dulu
const COLOR_NAMES: Record<ShiftColor, string> = { biru: 'Biru', kuning: 'Kuning', oranye: 'Oranye', hijau: 'Hijau', ungu: 'Ungu', toska: 'Toska', cokelat: 'Cokelat', abu: 'Abu-abu' };
const OFF_COLOR = { bg: colors.dangerSoft, text: colors.dangerInk };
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
  const [confirm, setConfirm] = useState<{ type: 'shift'; shift: WorkShift } | { type: 'dept'; dept: string } | { type: 'copy'; from: UserProfile; staff: UserProfile[] } | null>(null);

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

  const colorKeys = useMemo(() => shiftColorMap(shifts), [shifts]);
  const colorOf = (s: WorkShift) => ({ bg: shiftColors[colorKeys[s.id]], text: colors.ink });
  const newForm = (dept: string) => ({ ...emptyForm, color: freeShiftColor(shifts.filter((s) => s.department === dept).map((s) => colorKeys[s.id])) });
  const warnColorLost = (s: WorkShift) => {
    if (s.color !== form.color) setFormError('Jam shift tersimpan, tapi warnanya belum. Database perlu diperbarui dulu oleh pengelola aplikasi.');
  };

  const addShift = async (dept: string) => {
    const name = form.name.trim();
    if (!name) return setFormError('Nama shift wajib diisi, contoh: Shift Pagi.');
    if (![form.start, form.end, form.late].every((t) => TIME_RE.test(t))) return setFormError('Tulis jam dengan format 07:00.');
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
          color: form.color,
        });
        setShifts((list) => list.map((s) => (s.id === updated.id ? updated : s)));
        setEditingId(null);
        setForm(emptyForm);
        setFormOpen(false);
        warnColorLost(updated);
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
        color: form.color,
      });
      setShifts((s) => [...s, created]);
      setForm(emptyForm);
      setFormOpen(false);
      warnColorLost(created);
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
      setFormError(e?.message || 'Gagal menghapus departemen dari shift.');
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

  /** Samakan jadwal satu departemen dengan jadwal satu orang. */
  const copyWeek = async (from: UserProfile, staff: UserProfile[]) => {
    const next = hasAnyShift(from) ? (Object.fromEntries(weekPattern(withLocal(from), shifts).map((v, d) => [d, v])) as ShiftSchedule) : null;
    setBusy(true);
    setFormError(null);
    try {
      await Promise.all(Object.values(saveQueue.current)); // ketukan sebelumnya selesai dulu agar tidak menimpa
      await AttendanceService.setUserShiftSchedule(staff.map((u) => u.id), next);
      setSchedules((s) => ({ ...s, ...Object.fromEntries(staff.map((u) => [u.id, next])) }));
      succeed();
      onChanged();
    } catch (e: any) {
      fail();
      setFormError('Jadwal gagal disamakan. ' + (e?.message || ''));
    } finally {
      setBusy(false);
    }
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

  const renderWeek = (u: UserProfile, active: string, staff: UserProfile[]) => {
    const week = weekPattern(withLocal(u), shifts);
    const offDays = WEEK.filter((d) => week[d] === OFF);
    return (
      <View key={u.id} style={styles.staffBlock}>
        <View style={styles.staffRow}>
          <View style={styles.staffInfo}>
            <Text style={styles.staffName} numberOfLines={1}>{u.fullName}</Text>
            <Text style={[styles.sub, !offDays.length && { color: colors.warningInk }]}>
              {offDays.length ? 'Libur ' + offDays.map((d) => DAY_LABELS[d]).join(', ') : 'Belum ada hari libur'}
            </Text>
          </View>
          {active !== OFF && (
            <TouchableOpacity style={styles.textBtn} onPress={() => paint(u, active)} accessibilityRole="button" accessibilityLabel={t('Isi semua hari kerja ' + u.fullName)}>
              <Text style={styles.linkText}>Isi semua hari kerja</Text>
            </TouchableOpacity>
          )}
          {staff.length > 1 && (
            <TouchableOpacity style={styles.textBtn} disabled={busy} onPress={() => { select(); setConfirm({ type: 'copy', from: u, staff: staff.filter((x) => x.id !== u.id) }); }}
              accessibilityRole="button" accessibilityLabel={t('Salin jadwal ' + u.fullName + ' ke semua karyawan departemen ini')}>
              <Text style={[styles.linkText, busy && { color: colors.faint }]}>Salin ke semua</Text>
            </TouchableOpacity>
          )}
          {hasAnyShift(u) && (
            <TouchableOpacity style={styles.textBtn} onPress={() => saveWeek(u, null)} accessibilityRole="button" accessibilityLabel={t('Kembalikan ' + u.fullName + ' ke jam kantor')}>
              <Text style={styles.linkText}>Pakai jam kantor</Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.weekRow}>
          {WEEK.map((d) => {
            const s = shifts.find((x) => x.id === week[d]);
            const c = week[d] === OFF ? OFF_COLOR : s ? colorOf(s) : OFFICE_COLOR;
            const label = week[d] === OFF ? 'Libur' : s ? s.startTime : 'Kantor';
            return (
              <TouchableOpacity key={d} onPress={() => paint(u, active, d)} disabled={busy} style={[styles.dayCell, { backgroundColor: c.bg }]}
                accessibilityRole="button" accessibilityLabel={t(u.fullName + ', ' + DAY_LABELS[d] + ': ' + (s ? s.name : label))}>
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
    setForm(newForm(dept));
    setFormError(null);
    setFormOpen(true);
  };

  if (currentAdmin.role !== 'superadmin' && !currentAdmin.companyId) {
    return (
      <Card title="Shift kerja" subtitle="Akun admin ini belum terhubung ke perusahaan.">
        <Text style={styles.error}>Hubungi admin pusat untuk menautkan akun ini ke perusahaan sebelum mengatur shift.</Text>
      </Card>
    );
  }

  return (
    <Card>
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 16 }} />
      ) : loadError ? (
        <Text style={styles.error}>{loadError}</Text>
      ) : (
        <View>
          <Text style={styles.label}>Tambah departemen yang memakai shift</Text>
          <SelectDropdown
            options={hiddenDepts.map((d) => ({ value: d, label: d }))}
            value=""
            onChange={addDept}
            icon="plus"
            placeholder={hiddenDepts.length ? 'Pilih departemen' : 'Semua departemen sudah ditambahkan'}
            emptyText="Semua departemen sudah ditambahkan."
            accessibilityLabel="Tambah departemen yang memakai shift"
          />
          <Text style={[styles.sub, { marginTop: 6 }]}>Departemen lain tetap memakai jam kantor.</Text>
          <Text style={[styles.sub, { marginBottom: spacing.lg }]}>Perubahan jadwal atau jam shift berlaku mulai hari ini. Tanggal sebelumnya tidak ikut berubah.</Text>

          {visibleDepts.length === 0 && (
            <Text style={styles.sub}>Belum ada departemen yang memakai shift. Semua karyawan masih memakai jam kantor.</Text>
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
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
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
                    <Text style={styles.sub}>
                      {deptShifts.length ? deptShifts.length + ' jam shift' : 'Belum ada jam shift'}, {staff.length} karyawan
                    </Text>
                  </View>
                  <Feather name={open ? 'chevron-up' : 'chevron-down'} size={20} color={colors.muted} />
                </TouchableOpacity>

                {open && (
                  <View style={styles.body}>
                    {(deptShifts.length > 0 || !formOpen) && <Text style={styles.step}>Jam shift</Text>}
                    {deptShifts.map((s) => {
                      const mem = membersOf(s);
                      return (
                        <View key={s.id} style={styles.shiftRow}>
                          <View style={[styles.shiftSwatch, { backgroundColor: colorOf(s).bg }]} />
                          <View style={styles.shiftInfo}>
                            <Text style={styles.staffName}>{s.name}</Text>
                            <Text style={styles.sub}>
                              {s.startTime} sampai {s.endTime} WIB{isOvernight(s) ? ' besoknya' : ''}, telat setelah {s.lateDeadline}
                            </Text>
                            <Text style={styles.sub}>
                              {mem.length ? 'Hari ini ' + mem.length + ' orang: ' + mem.map((u) => u.fullName).join(', ') : 'Hari ini tidak ada karyawan'}
                            </Text>
                          </View>
                          <View style={styles.shiftActions}>
                            <IconButton
                              icon="edit-2"
                              label={`Edit ${s.name}`}
                              disabled={busy}
                              onPress={() => {
                                select();
                                setEditingId(s.id);
                                setForm({ name: s.name, start: s.startTime, end: s.endTime, late: s.lateDeadline, color: colorKeys[s.id] });
                                setFormError(null);
                                setFormOpen(true);
                              }}
                            />
                            <IconButton icon="trash-2" danger label={`Hapus ${s.name}`} disabled={busy} onPress={() => { select(); setConfirm({ type: 'shift', shift: s }); }} />
                          </View>
                        </View>
                      );
                    })}

                    {deptShifts.length === 0 && !formOpen && (
                      <Text style={styles.sub}>Buat jam shift pertama untuk departemen ini.</Text>
                    )}

                    {formOpen ? (
                      <View style={styles.form}>
                        <Text style={styles.staffName}>{editingId ? 'Edit jam shift' : 'Jam shift baru'}</Text>
                        <View style={styles.formCols}>
                        <View style={styles.formCol}>
                        <View>
                          <Text style={styles.label}>Nama shift</Text>
                          <TextInput style={styles.input} placeholder="Contoh: Shift Pagi" value={form.name}
                            accessibilityLabel="Nama shift"
                            onChangeText={(t) => setForm((f) => ({ ...f, name: t }))} />
                        </View>
                        <View style={styles.row}>
                          {([['start', 'Jam masuk'], ['late', 'Telat setelah'], ['end', 'Jam pulang']] as const).map(([k, lbl]) => (
                            <View key={k} style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.label}>{lbl}</Text>
                              <TextInput style={styles.input} value={form[k]} placeholder={TIME_PLACEHOLDER[k]}
                                maxLength={5} keyboardType="number-pad" accessibilityLabel={lbl}
                                onChangeText={(t) => {
                                  if (k !== 'start') return setForm((f) => ({ ...f, [k]: formatTimeInput(t) }));
                                  const p = startTimeChange(t);
                                  setForm((f) => ({ ...f, start: p.start, ...(p.late ? { late: p.late } : {}), ...(p.end ? { end: p.end } : {}) }));
                                }} />
                            </View>
                          ))}
                        </View>
                        <Text style={styles.sub}>Isi jam masuk dulu, dua jam lainnya terisi otomatis dan bisa diubah. Untuk shift malam, jam pulang boleh lebih kecil dari jam masuk.</Text>
                        </View>
                        <View style={styles.formCol}>
                          <Text style={styles.label}>Warna di jadwal</Text>
                          <View style={styles.palette} accessibilityRole="radiogroup">
                            {SHIFT_COLOR_KEYS.map((k) => {
                              const owner = deptShifts.find((s) => s.id !== editingId && colorKeys[s.id] === k);
                              const on = form.color === k;
                              const taken = !!owner && !on && deptShifts.length < SHIFT_COLOR_KEYS.length;
                              return (
                                <TouchableOpacity key={k} style={[styles.colorBtn, on && styles.optionOn]} disabled={taken}
                                  onPress={() => { select(); setForm((f) => ({ ...f, color: k })); }}
                                  accessibilityRole="radio" accessibilityState={{ checked: on, disabled: taken }}
                                  accessibilityLabel={t(COLOR_NAMES[k] + (taken ? ', dipakai ' + owner.name : ''))}>
                                  <View style={[styles.colorSwatch, { backgroundColor: shiftColors[k] }, taken && { opacity: 0.3 }]}>
                                    {on && <Feather name="check" size={18} color={colors.ink} />}
                                  </View>
                                  <Text style={[styles.colorName, on && styles.optionTextOn, taken && { color: colors.muted }]} numberOfLines={1}>{taken ? 'Dipakai' : COLOR_NAMES[k]}</Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                          <Text style={[styles.sub, { marginTop: spacing.xs }]}>Di departemen ini satu warna untuk satu shift. Departemen lain boleh memakai warna yang sama.</Text>
                        </View>
                        </View>
                        {formError ? <Text style={styles.error}>{formError}</Text> : null}
                        <View style={styles.formActions}>
                          <Button title="Batal" variant="outline" fullWidth={false} style={{ flex: 1 }} onPress={() => { select(); setFormOpen(false); setEditingId(null); setForm(emptyForm); setFormError(null); }} />
                          <Button title="Simpan" fullWidth={false} style={{ flex: 1 }} disabled={busy} onPress={() => addShift(dept)} />
                        </View>
                      </View>
                    ) : (
                      <Button title="Tambah jam shift" variant="outline" fullWidth={false} style={styles.addBtn} onPress={() => { select(); setEditingId(null); setForm(newForm(dept)); setFormError(null); setFormOpen(true); }} />
                    )}

                    {deptShifts.length > 0 && (
                      <>
                        <Text style={[styles.step, { marginTop: spacing.xl }]}>Jadwal mingguan</Text>
                        <Text style={styles.sub}>
                          Pilih shift atau libur, lalu ketuk harinya. Langsung tersimpan dan berulang tiap minggu, termasuk tanggal merah.
                        </Text>
                        <View style={styles.options}>
                          {[...deptShifts.map((s) => ({ id: s.id, name: s.name + ', ' + s.startTime + ' sampai ' + s.endTime, c: colorOf(s) })),
                            { id: OFF, name: 'Libur', c: OFF_COLOR }].map((o) => {
                            const on = o.id === active;
                            return (
                              <TouchableOpacity key={o.id} onPress={() => { select(); setBrush(o.id); }} accessibilityRole="button" accessibilityState={{ selected: on }}
                                style={[styles.option, on && styles.optionOn]}>
                                <View style={[styles.optionKey, { backgroundColor: o.c.bg }]} />
                                <Text style={[styles.optionText, on && styles.optionTextOn]}>{o.name}</Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                        {formError && !formOpen ? <Text style={styles.error}>{formError}</Text> : null}
                        {staff.length === 0 ? (
                          <Text style={styles.sub}>Belum ada karyawan di departemen ini.</Text>
                        ) : (
                          staff.map((u) => renderWeek(u, active, staff))
                        )}
                      </>
                    )}

                    <TouchableOpacity style={styles.deleteDeptBtn} disabled={busy} onPress={() => { select(); setConfirm({ type: 'dept', dept }); }} accessibilityRole="button">
                      <Text style={styles.deleteText}>Berhenti memakai shift untuk departemen ini</Text>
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
          else if (c?.type === 'copy') copyWeek(c.from, c.staff);
        }}
        title={confirm?.type === 'copy' ? 'Salin jadwal ke semua?' : confirm?.type === 'dept' ? 'Berhenti memakai shift?' : 'Hapus jam shift?'}
        message={
          confirm?.type === 'copy'
            ? 'Jadwal mingguan ' + confirm.staff.length + ' karyawan lain di departemen ini diganti menjadi sama dengan jadwal ' + confirm.from.fullName + '.'
            : confirm?.type === 'dept'
            ? 'Semua jam shift departemen ' + confirm.dept + ' akan dihapus dan karyawannya kembali ke jam kantor. Karyawan departemen lain yang memakai shift ini juga kembali ke jam kantor.'
            : confirm?.type === 'shift'
            ? confirm.shift.name + ' (' + confirm.shift.startTime + ' sampai ' + confirm.shift.endTime + ') akan dihapus. Karyawan yang memakai shift ini kembali ke jam kantor pada hari itu.'
            : ''
        }
        confirmText={confirm?.type === 'copy' ? 'Salin' : 'Hapus'}
        icon={confirm?.type === 'copy' ? 'copy' : 'trash-2'}
        variant={confirm?.type === 'copy' ? 'primary' : 'danger'}
      />
    </Card>
  );
};

const styles = StyleSheet.create({
  dept: { borderTopWidth: 1, borderTopColor: colors.border },
  deptHead: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingVertical: spacing.sm, gap: spacing.sm },
  deptName: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  sub: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22, fontVariant: ['tabular-nums'] },
  body: { paddingBottom: spacing.sm },
  step: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, marginTop: spacing.xs, marginBottom: spacing.xs },
  shiftRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.md, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.borderMuted },
  shiftSwatch: { width: 24, height: 44, borderRadius: radius.sm },
  palette: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  colorBtn: { flexBasis: '22%', flexGrow: 1, minWidth: 60, padding: 4, borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong },
  colorSwatch: { height: 34, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  colorName: { fontSize: fontSize.xs, color: colors.ink, textAlign: 'center', marginTop: 4 },
  shiftInfo: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 },
  shiftActions: { flexDirection: 'row' },
  textBtn: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  deleteText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.dangerInk },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: 6 },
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
  row: { flexDirection: 'row', gap: spacing.sm },
  error: { color: colors.dangerInk, fontSize: fontSize.sm, lineHeight: 22 },
  form: { gap: spacing.md, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  // Dua kolom di laptop, satu di HP
  formCols: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xxl, rowGap: spacing.md },
  formCol: { flexGrow: 1, flexShrink: 1, flexBasis: 300, minWidth: 0, gap: spacing.md },
  formActions: { flexDirection: 'row', gap: spacing.sm, width: '100%', maxWidth: 400 },
  addBtn: { alignSelf: 'flex-start', marginTop: spacing.sm },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginVertical: spacing.md },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong },
  optionOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  optionKey: { width: 16, height: 16, borderRadius: radius.xs, borderWidth: 1, borderColor: colors.borderStrong },
  optionText: { fontSize: fontSize.sm, color: colors.ink, flexShrink: 1 },
  optionTextOn: { fontWeight: '600', color: colors.primaryDark },
  staffBlock: { paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, gap: spacing.xs },
  staffRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.xl },
  staffInfo: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 },
  staffName: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  weekRow: { flexDirection: 'row', gap: 2, borderRadius: radius.sm, overflow: 'hidden' },
  dayCell: { flex: 1, minWidth: 0, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  dayName: { fontSize: fontSize.xs },
  dayValue: { fontSize: fontSize.xs, fontWeight: '600', marginTop: 2, fontVariant: ['tabular-nums'] },
  deleteDeptBtn: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginTop: spacing.md },
});
