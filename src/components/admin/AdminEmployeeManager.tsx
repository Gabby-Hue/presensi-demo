import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput, fieldBox } from '../ui/Text';
import { IconButton } from '../ui/IconButton';
import { PasswordInput } from '../ui/PasswordInput';
import { UserProfile } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Choices } from '../ui/Chart';
import { DepartmentDropdown } from '../ui/DepartmentDropdown';
import { DepartmentFilter } from '../ui/DepartmentFilter';
import { deptName, parseStaffList } from '../../utils/staff';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { select, succeed, fail } from '../../services/feedbackService';
import { DEFAULT_LEAVE_QUOTA } from '../../utils/payroll';
import { DAY_LABELS, OFF, weekPattern } from '../../utils/shifts';
import { SelectDropdown } from '../ui/SelectDropdown';
import { WorkShift } from '../../types/attendance';
import { t } from '../../i18n';

// Lama kerja khusus (menit). Kosong = ikut jam pulang shift / jam kantor.
const WORK_OPTIONS = [
  { value: '', label: 'Ikut shift atau jam kantor' },
  ...[6, 7, 8, 9, 10, 11, 12].map((h) => ({ value: String(h * 60), label: h + ' jam' })),
];

interface AdminEmployeeManagerProps {
  currentAdmin: UserProfile;
  users: UserProfile[];
  onChanged: () => void;
  onSelectEmployee?: (u: UserProfile) => void;
}

export const AdminEmployeeManager: React.FC<AdminEmployeeManagerProps> = ({
  currentAdmin,
  users,
  onChanged,
  onSelectEmployee,
}) => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [department, setDepartment] = useState('');
  const [departments, setDepartments] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    AttendanceService.getDepartments(currentAdmin.companyId || undefined).then((list) => {
      if (list && list.length > 0) setDepartments(list);
    });
  }, [currentAdmin.companyId, users]);

  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editQuota, setEditQuota] = useState('');
  // Lama kerja khusus (string kosong = ikut default)
  const [editWork, setEditWork] = useState('');
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [query, setQuery] = useState('');
  const [dept, setDept] = useState('');
  // Daftarkan banyak orang: satu baris per orang
  const [many, setMany] = useState(false);
  const [list, setList] = useState('');
  const [progress, setProgress] = useState('');
  // Ubah sekaligus semua yang sedang tampil; isian kosong = tidak diubah
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkQuota, setBulkQuota] = useState('');
  const [bulkWork, setBulkWork] = useState('keep');
  const [showAdd, setShowAdd] = useState(false);
  // Karyawan yang rinciannya sedang dibuka
  const [openId, setOpenId] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const togglePassword = async (id: string) => {
    select();
    if (revealed[id] != null) return setRevealed(({ [id]: _, ...rest }) => rest);
    const pw = await AttendanceService.getEmployeePassword(id);
    setRevealed((s) => ({ ...s, [id]: pw ?? 'Belum tersimpan. Reset lewat tombol edit supaya bisa dilihat.' }));
    setOpenId(id);
  };
  const [userToDelete, setUserToDelete] = useState<UserProfile | null>(null);
  const [userToResetDevice, setUserToResetDevice] = useState<UserProfile | null>(null);
  const [feedbackModal, setFeedbackModal] = useState<{
    title: string;
    message: string;
    variant: 'primary' | 'danger';
  } | null>(null);


  const handleCreateAccount = async () => {
    setFormError(null);
    if (!fullName.trim() || !email.trim() || !password) {
      setFormError('Lengkapi nama, email, dan kata sandi dulu.');
      return;
    }
    if (password.length < 6) {
      setFormError('Kata sandi minimal 6 karakter.');
      return;
    }
    setLoading(true);
    const { success, message } = await AttendanceService.createEmployeeAccount({
      email,
      password,
      fullName: fullName.trim(),
      department: department.trim() || 'None',
      role: 'employee',
      companyId: currentAdmin.companyId ?? null,
      createdBy: currentAdmin.id,
    });
    setLoading(false);
    if (!success) {
      fail();
      setFormError(message);
      return;
    }
    succeed();
    setFullName('');
    setEmail('');
    setPassword('');
    setDepartment('');
    setShowAdd(false);
    setFeedbackModal({
      title: 'Berhasil',
      message,
      variant: 'primary',
    });
    onChanged();
  };

  const handleCreateMany = async () => {
    setFormError(null);
    const { rows, bad } = parseStaffList(list);
    if (bad.length) return setFormError('Perbaiki baris ini dulu, tulis nama lalu email dan jangan ada email kembar: ' + bad.slice(0, 3).join(' / ') + (bad.length > 3 ? ` dan ${bad.length - 3} baris lain` : ''));
    if (!rows.length) return setFormError('Isi daftar karyawannya dulu.');
    if (password.length < 6) return setFormError('Kata sandi minimal 6 karakter.');
    setLoading(true);
    const failed: string[] = [];
    let reason = '';
    for (const [i, row] of rows.entries()) {
      setProgress(`Mendaftarkan ${i + 1} dari ${rows.length}`);
      const res = await AttendanceService.createEmployeeAccount({
        email: row.email,
        password,
        fullName: row.name,
        department: department.trim() || 'None',
        role: 'employee',
        companyId: currentAdmin.companyId ?? null,
        createdBy: currentAdmin.id,
      });
      if (!res.success) {
        failed.push(row.name + ', ' + row.email);
        reason = res.message;
      }
    }
    setLoading(false);
    setProgress('');
    setList(failed.join('\n')); // yang gagal tetap di kotak supaya bisa dicoba lagi
    onChanged();
    if (failed.length) {
      fail();
      setFormError(`${rows.length - failed.length} karyawan terdaftar, ${failed.length} gagal dan masih ada di daftar. ${reason}`);
      return;
    }
    succeed();
    setPassword('');
    setDepartment('');
    setShowAdd(false);
    setFeedbackModal({ title: 'Berhasil', message: `${rows.length} karyawan terdaftar dengan kata sandi yang sama.`, variant: 'primary' });
  };

  const handleBulkSave = async () => {
    setEditError(null);
    const quota = bulkQuota.trim();
    if (quota && (!/^\d{1,3}$/.test(quota) || Number(quota) > 365)) return setEditError('Jatah cuti harus angka 0 sampai 365 hari.');
    setEditSaving(true);
    try {
      await AttendanceService.updateEmployees(shown.map((u) => u.id), {
        leaveQuota: quota ? Number(quota) : undefined,
        workMinutes: bulkWork === 'keep' ? undefined : bulkWork ? Number(bulkWork) : null,
      });
      succeed();
      setBulkOpen(false);
      setFeedbackModal({ title: 'Berhasil', message: `Data ${shown.length} karyawan diubah.`, variant: 'primary' });
      onChanged();
    } catch (e: any) {
      fail();
      setEditError('Gagal menyimpan. ' + (e?.message || e));
    } finally {
      setEditSaving(false);
    }
  };

  useEffect(() => {
    AttendanceService.getShifts(currentAdmin.companyId || undefined)
      .then(setShifts)
      .catch(() => setShifts([]));
  }, [currentAdmin.companyId]);

  const openEdit = (item: UserProfile) => {
    select();
    setEditing(item);
    setEditName(item.fullName);
    setEditDept(item.department || '');
    setEditPassword('');
    setEditQuota(String(item.leaveQuota ?? DEFAULT_LEAVE_QUOTA));
    setEditWork(item.workMinutes ? String(item.workMinutes) : '');
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    setEditError(null);
    if (!editName.trim()) {
      setEditError('Nama tidak boleh kosong.');
      return;
    }
    if (editPassword && editPassword.length < 6) {
      setEditError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    const quota = Number(editQuota.trim());
    if (!/^\d{1,3}$/.test(editQuota.trim()) || quota > 365) {
      setEditError('Jatah cuti harus angka 0 sampai 365 hari.');
      return;
    }
    setEditSaving(true);
    const { success, message } = await AttendanceService.updateEmployeeAccount({
      id: editing.id,
      fullName: editName.trim(),
      department: editDept.trim() || 'None',
      password: editPassword.trim() || undefined,
      leaveQuota: quota,
    });
    if (success) {
      try {
        // shift hanya milik satu divisi; pindah divisi melepas jadwal lama
        const moved = (editing.department || 'None') !== (editDept.trim() || 'None');
        if (moved && (editing.shiftId || editing.shiftSchedule)) await AttendanceService.setUserShiftSchedule(editing.id, null);
        const wm = editWork ? Number(editWork) : null;
        if ((editing.workMinutes ?? null) !== wm) await AttendanceService.updateEmployees([editing.id], { workMinutes: wm });
      } catch (e: any) {
        setEditSaving(false);
        fail();
        setEditError('Data akun tersimpan, tetapi shift atau lama kerja gagal disimpan: ' + (e?.message || e));
        onChanged();
        return;
      }
    }
    setEditSaving(false);
    if (!success) {
      fail();
      setEditError(message);
      return;
    }
    succeed();
    setEditing(null);
    setEditPassword('');
    setFeedbackModal({
      title: 'Berhasil',
      message,
      variant: 'primary',
    });
    onChanged();
  };

  const handleResetDevice = (item: UserProfile) => {
    select();
    setUserToResetDevice(item);
  };

  const confirmResetDevice = async () => {
    if (!userToResetDevice) return;
    const target = userToResetDevice;
    setUserToResetDevice(null);
    setResettingId(target.id);
    const { success, message } = await AttendanceService.resetEmployeeDevice(target.id);
    setResettingId(null);
    if (success) {
      succeed();
      onChanged();
    } else {
      fail();
    }
    setFeedbackModal({
      title: success ? 'Berhasil' : 'Gagal',
      message,
      variant: success ? 'primary' : 'danger',
    });
  };

  const handleDelete = (item: UserProfile) => {
    select();
    setUserToDelete(item);
  };

  const confirmDelete = async () => {
    if (!userToDelete) return;
    const target = userToDelete;
    setUserToDelete(null);
    setDeletingId(target.id);
    const { success, message } = await AttendanceService.deleteEmployeeAccount(target.id);
    setDeletingId(null);
    if (success) {
      succeed();
      onChanged();
    } else {
      fail();
    }
    setFeedbackModal({
      title: success ? 'Berhasil' : 'Gagal',
      message,
      variant: success ? 'primary' : 'danger',
    });
  };

  const employees = users.filter((u) => u.role === 'employee');
  const q = query.trim().toLowerCase();
  const shown = employees.filter(
    (u) => (!dept || deptName(u.department) === dept) && (!q || [u.fullName, u.email, u.department].some((v) => (v || '').toLowerCase().includes(q)))
  );

  const shiftInfo = (u: UserProfile) => {
    const week = weekPattern(u, shifts);
    const used = shifts.filter((s) => week.includes(s.id));
    const parts = used.length
      ? [used.map((s) => s.name).join(', '), 'libur ' + ([1, 2, 3, 4, 5, 6, 0].filter((d) => week[d] === OFF).map((d) => DAY_LABELS[d]).join(', ') || '-')]
      : ['Jam kantor'];
    if (u.workMinutes) parts.push(u.workMinutes / 60 + ' jam sehari');
    return parts.join(', ');
  };

  const addFormOpen = showAdd || employees.length === 0;

  return (
    <View>
      <Card
        title={employees.length ? `${employees.length} karyawan` : 'Belum ada karyawan'}
        subtitle={employees.length ? undefined : 'Daftarkan karyawan pertama di bawah ini.'}
        action={addFormOpen ? undefined : <Button title="Tambah karyawan" icon="plus" fullWidth={false} onPress={() => setShowAdd(true)} />}
      >
        {addFormOpen && (
          <View style={styles.addForm}>
            <Choices
              label="Cara mendaftarkan"
              options={[{ value: 'one', label: 'Satu orang' }, { value: 'many', label: 'Banyak sekaligus' }]}
              value={many ? 'many' : 'one'}
              onChange={(v) => { setMany(v === 'many'); setFormError(null); }}
            />
            {many && (
              <View>
                <Text style={styles.label}>Daftar karyawan, satu baris satu orang</Text>
                <TextInput
                  style={[styles.input, styles.listInput]}
                  multiline
                  editable={!loading}
                  value={list}
                  onChangeText={setList}
                  autoCapitalize="none"
                  placeholder={'Budi Pratama, budi@perusahaan.co.id\nSiti Rahma, siti@perusahaan.co.id'}
                  placeholderTextColor={colors.muted}
                  accessibilityLabel="Daftar karyawan"
                />
                <Text style={styles.hint}>Bisa langsung tempel dua kolom dari Excel: nama, lalu email. Departemen dan kata sandi di bawah berlaku untuk semuanya.</Text>
              </View>
            )}
            <View style={styles.fields}>
              {!many && <View style={styles.field}>
                <Text style={styles.label}>Nama lengkap</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Contoh: Budi Pratama"
                  placeholderTextColor={colors.muted}
                  value={fullName}
                  onChangeText={setFullName}
                  accessibilityLabel="Nama lengkap"
                />
              </View>}
              <View style={styles.field}>
                <Text style={styles.label}>Departemen</Text>
                <DepartmentDropdown
                  value={department}
                  onChange={setDepartment}
                  departments={departments}
                companyId={currentAdmin.companyId || undefined}
                  onDepartmentsChange={setDepartments}
                  placeholder="Pilih departemen"
                />
              </View>
              {!many && <View style={styles.field}>
                <Text style={styles.label}>Email</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Contoh: budi@perusahaan.co.id"
                  placeholderTextColor={colors.muted}
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  accessibilityLabel="Email"
                />
              </View>}
              <View style={styles.field}>
                <Text style={styles.label}>Kata sandi</Text>
                <PasswordInput placeholder="Minimal 6 karakter" value={password} onChangeText={setPassword} accessibilityLabel="Kata sandi" />
              </View>
            </View>
            <Text style={styles.hint}>Akun otomatis terkunci ke HP atau browser pertama yang dipakai karyawan untuk masuk.</Text>
            {progress ? <Text style={styles.hint} accessibilityLiveRegion="polite">{progress}. Jangan tutup halaman ini.</Text> : null}
            {formError && <Text style={styles.error}>{formError}</Text>}
            <View style={styles.btnRow}>
              <Button title={many ? 'Daftarkan semua' : 'Daftarkan karyawan'} fullWidth={false} loading={loading} onPress={many ? handleCreateMany : handleCreateAccount} />
              {employees.length > 0 && (
                <Button
                  title="Batal"
                  variant="outline"
                  fullWidth={false}
                  onPress={() => {
                    setShowAdd(false);
                    setFormError(null);
                  }}
                />
              )}
            </View>
          </View>
        )}

        {employees.length > 0 && (
          <View style={styles.tools}>
          <View style={[styles.searchBox, styles.toolSearch]} {...fieldBox}>
            <Feather name="search" size={18} color={colors.muted} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Cari nama, email, atau departemen"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Cari karyawan"
            />
            {query ? (
              <TouchableOpacity onPress={() => setQuery('')} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={t('Hapus pencarian')}>
                <Feather name="x" size={18} color={colors.muted} />
              </TouchableOpacity>
            ) : null}
          </View>
            <DepartmentFilter people={employees} value={dept} onChange={setDept} />
            {shown.length > 1 && (
              <Button
                title={`Ubah ${shown.length} sekaligus`}
                variant="outline"
                fullWidth={false}
                onPress={() => {
                  setBulkQuota('');
                  setBulkWork('keep');
                  setEditError(null);
                  setBulkOpen(true);
                }}
              />
            )}
          </View>
        )}
        {employees.length > 0 && shown.length === 0 && (
          <Text style={styles.empty}>Tidak ada karyawan yang cocok{query ? ` dengan "${query}"` : ''}{dept ? ` di ${dept}` : ''}.</Text>
        )}
        {shown.map((item) => {
          const isOpen = openId === item.id;
          const device = item.deviceModel || item.deviceId;
          const details = [
            ['Email', item.email],
            ['Kata sandi', revealed[item.id]],
            ['Terkunci di', device || 'Belum ada perangkat'],
            ['Nomor HP', item.phoneNumber],
            ['Tanggal lahir', item.birthDate],
            ['Kontak darurat', item.emergencyContact],
          ].filter(([, v]) => v);
          return (
            <View key={item.id} style={styles.user}>
              <View style={styles.row}>
                <TouchableOpacity
                  style={styles.rowMain}
                  activeOpacity={0.7}
                  onPress={() => {
                    select();
                    setOpenId(isOpen ? null : item.id);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  accessibilityLabel={t('Lihat rincian ' + item.fullName)}
                >
                  <View style={styles.nameRow}>
                    <Text style={styles.userName}>{item.fullName}</Text>
                    <Feather name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
                  </View>
                  <Text style={styles.muted}>
                    {!item.department || item.department === 'None' ? 'Tanpa departemen' : item.department}
                  </Text>
                  <Text style={styles.muted}>{shiftInfo(item)}</Text>
                </TouchableOpacity>
                <View style={styles.links}>
                  <IconButton
                    icon="calendar"
                    label={'Riwayat absen ' + item.fullName}
                    onPress={() => {
                      select();
                      onSelectEmployee?.(item);
                    }}
                  />
                  <IconButton
                    icon={revealed[item.id] != null ? 'eye-off' : 'eye'}
                    label={(revealed[item.id] != null ? 'Sembunyikan' : 'Lihat') + ' kata sandi ' + item.fullName}
                    onPress={() => togglePassword(item.id)}
                  />
                  <IconButton
                    icon={device || item.faceEnrolled ? 'lock' : 'unlock'}
                    label={
                      device
                        ? `Terkunci di ${device}. Buka kunci ${item.fullName}`
                        : item.faceEnrolled
                          ? `Reset data wajah ${item.fullName}`
                          : `${item.fullName} belum terkunci ke perangkat`
                    }
                    disabled={!(device || item.faceEnrolled) || resettingId === item.id}
                    onPress={() => handleResetDevice(item)}
                  />
                  <IconButton icon="edit-2" label={'Edit ' + item.fullName} onPress={() => openEdit(item)} />
                  <IconButton icon="trash-2" danger label={'Hapus ' + item.fullName} disabled={deletingId === item.id} onPress={() => handleDelete(item)} />
                </View>
              </View>
              {isOpen && (
                <View style={styles.details}>
                  {details.map(([k, v]) => (
                    <View key={k} style={styles.detailRow}>
                      <Text style={styles.detailKey}>{k}</Text>
                      <Text style={styles.detailValue}>{v}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          );
        })}
      </Card>

      <Modal visible={bulkOpen} onClose={() => setBulkOpen(false)} title={`Ubah ${shown.length} karyawan`}>
        <View style={styles.modalFields}>
          <Text style={styles.muted}>
            Berlaku untuk {shown.length} karyawan yang sedang tampil{dept ? ` di ${dept}` : ''}. Isian yang dikosongkan tidak berubah.
          </Text>
          <View>
            <Text style={styles.label}>Jatah cuti per tahun (hari)</Text>
            <TextInput
              style={styles.input}
              value={bulkQuota}
              onChangeText={(t) => setBulkQuota(t.replace(/\D/g, ''))}
              keyboardType="number-pad"
              maxLength={3}
              placeholder="Tidak diubah"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Jatah cuti per tahun untuk semua"
            />
          </View>
          <View>
            <Text style={styles.label}>Lama kerja sehari</Text>
            <SelectDropdown options={[{ value: 'keep', label: 'Tidak diubah' }, ...WORK_OPTIONS]} value={bulkWork} onChange={setBulkWork} accessibilityLabel="Lama kerja sehari untuk semua" />
          </View>
          <Text style={styles.hint}>{process.env.EXPO_PUBLIC_SANDBOX ? 'Pindah departemen ada di menu Departemen, jadwal di menu Shift.' : 'Pindah departemen ada di menu Departemen, gaji di menu Gaji, jadwal di menu Shift. Semuanya juga bisa sekaligus.'}</Text>
          {editError && <Text style={styles.error}>{editError}</Text>}
          <Button title={`Simpan untuk ${shown.length} karyawan`} loading={editSaving} disabled={!bulkQuota && bulkWork === 'keep'} onPress={handleBulkSave} />
        </View>
      </Modal>

      <Modal visible={!!editing} onClose={() => setEditing(null)} title="Edit karyawan">
        <View style={styles.modalFields}>
          <View>
            <Text style={styles.label}>Nama lengkap</Text>
            <TextInput
              style={styles.input}
              value={editName}
              onChangeText={setEditName}
              placeholder="Nama lengkap"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Nama lengkap"
            />
          </View>
          <View style={styles.above}>
            <Text style={styles.label}>Departemen</Text>
            <DepartmentDropdown
              value={editDept}
              onChange={setEditDept}
              departments={departments}
              companyId={currentAdmin.companyId || undefined}
              onDepartmentsChange={setDepartments}
              placeholder="Pilih departemen"
            />
            <Text style={styles.hint}>
              {'Jadwal sekarang: ' + (editing ? shiftInfo(editing) : '') + '. Jika pindah departemen, jadwal kembali ke jam kantor. Jadwal diatur di menu shift.'}
            </Text>
          </View>
          <View>
            <Text style={styles.label}>Lama kerja sehari</Text>
            <SelectDropdown
              options={WORK_OPTIONS}
              value={editWork}
              onChange={setEditWork}
              accessibilityLabel="Lama kerja sehari"
            />
            {editWork ? (
              <Text style={styles.hint}>
                {'Jam pulang dihitung ' + Number(editWork) / 60 + ' jam setelah jam masuk. Jam masuk dan batas telat tetap.'}
              </Text>
            ) : null}
          </View>
          <View>
            <Text style={styles.label}>Jatah cuti per tahun (hari)</Text>
            <TextInput
              style={styles.input}
              value={editQuota}
              onChangeText={(t) => setEditQuota(t.replace(/[^0-9-]/g, ''))}
              keyboardType="number-pad"
              maxLength={3}
              placeholder={String(DEFAULT_LEAVE_QUOTA)}
              placeholderTextColor={colors.muted}
              accessibilityLabel="Jatah cuti per tahun"
            />
            <Text style={styles.hint}>Izin mengurangi jatah cuti, sakit tidak. Izin setengah hari dihitung 0,5 hari.</Text>
          </View>
          <View>
            <Text style={styles.label}>Kata sandi baru</Text>
            <PasswordInput placeholder="Kosongkan jika tidak diganti" value={editPassword} onChangeText={setEditPassword} accessibilityLabel="Kata sandi baru" />
            <Text style={styles.hint}>Minimal 6 karakter.</Text>
          </View>
          {editError && <Text style={styles.error}>{editError}</Text>}
          <Button title="Simpan perubahan" loading={editSaving} onPress={handleSaveEdit} />
        </View>
      </Modal>

      {/* Dialog Konfirmasi Hapus Akun Karyawan */}
      <ConfirmDialog
        visible={!!userToDelete}
        onClose={() => setUserToDelete(null)}
        onConfirm={confirmDelete}
        title="Hapus akun karyawan?"
        message={`Akun ${userToDelete?.fullName} (${userToDelete?.email}) dan seluruh riwayat presensinya akan dihapus permanen.`}
        confirmText="Ya, hapus"
        cancelText="Batal"
        icon="trash-2"
        variant="danger"
      />

      {/* Dialog Konfirmasi Buka Kunci Perangkat */}
      <ConfirmDialog
        visible={!!userToResetDevice}
        onClose={() => setUserToResetDevice(null)}
        onConfirm={confirmResetDevice}
        title="Buka kunci perangkat?"
        message={`Sekarang akun ${userToResetDevice?.fullName} hanya bisa dipakai di ${userToResetDevice?.deviceModel || 'satu perangkat'}. Setelah dibuka, akun terkunci lagi ke HP atau browser berikutnya yang dipakai masuk.${userToResetDevice?.faceEnrolled ? ' Data wajah juga dihapus, karyawan perlu mendaftarkan wajah lagi.' : ''}`}
        confirmText="Buka kunci"
        cancelText="Batal"
        icon="unlock"
        variant="primary"
      />

      {/* Dialog Notifikasi Berhasil / Gagal */}
      <ConfirmDialog
        visible={!!feedbackModal}
        onClose={() => setFeedbackModal(null)}
        onConfirm={() => setFeedbackModal(null)}
        title={feedbackModal?.title || ''}
        message={feedbackModal?.message || ''}
        confirmText="Tutup"
        singleButton={true}
        icon={feedbackModal?.variant === 'primary' ? 'check-circle' : 'alert-circle'}
        variant={feedbackModal?.variant || 'primary'}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  muted: { fontSize: fontSize.sm, color: colors.muted },
  empty: { fontSize: fontSize.sm, color: colors.muted, paddingVertical: spacing.lg },
  error: { fontSize: fontSize.sm, color: colors.dangerInk, lineHeight: 22 },
  hint: { fontSize: fontSize.sm, color: colors.muted, marginTop: spacing.xs, lineHeight: 20 },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: spacing.xs },
  input: {
    minHeight: touch.inputMinHeight, borderWidth: 1, borderColor: colors.muted, borderRadius: radius.md,
    paddingHorizontal: spacing.md, fontSize: fontSize.sm, color: colors.ink, backgroundColor: colors.surface,
  },
  addForm: { gap: spacing.sm, marginBottom: spacing.xxl, zIndex: 10 },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: 380, minWidth: 0 },
  modalFields: { gap: spacing.lg },
  above: { zIndex: 10 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  tools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: spacing.sm, marginBottom: spacing.sm, zIndex: 5 },
  toolSearch: { flexGrow: 1, flexShrink: 1, flexBasis: 260, marginBottom: 0 },
  listInput: { minHeight: 150, paddingVertical: spacing.md, lineHeight: 24, textAlignVertical: 'top' },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.inputMinHeight, borderWidth: 1, borderColor: colors.muted,
    borderRadius: radius.md, paddingLeft: spacing.md, marginBottom: spacing.sm, backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 48, fontSize: fontSize.sm, color: colors.ink },
  user: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg },
  rowMain: { flexGrow: 1, flexShrink: 1, flexBasis: 260, minWidth: 0, minHeight: 44, justifyContent: 'center', gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  userName: { flexShrink: 1, fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.xs, marginHorizontal: -spacing.xs },
  details: { paddingVertical: spacing.sm, gap: spacing.xs },
  detailRow: { flexDirection: 'row', gap: spacing.md },
  detailKey: { width: 116, fontSize: fontSize.sm, color: colors.muted },
  detailValue: { flex: 1, minWidth: 0, fontSize: fontSize.sm, color: colors.ink },
});
