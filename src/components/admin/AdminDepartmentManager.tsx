import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput, fieldBox } from '../ui/Text';
import { IconButton } from '../ui/IconButton';
import { DepartmentItem, UserProfile } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { SelectDropdown } from '../ui/SelectDropdown';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { select, succeed, fail } from '../../services/feedbackService';
import { t } from '../../i18n';

interface AdminDepartmentManagerProps {
  currentAdmin: UserProfile;
  users: UserProfile[];
  onChanged: () => void;
}

export const AdminDepartmentManager: React.FC<AdminDepartmentManagerProps> = ({
  currentAdmin,
  users,
  onChanged,
}) => {
  const isSuper = currentAdmin.role === 'superadmin';
  // Superadmin memilih PT yang dilihat; admin cabang selalu PT-nya sendiri
  const [ptId, setPtId] = useState<string>(currentAdmin.companyId || '');
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [targetPt, setTargetPt] = useState<string>('');
  const [targetDepts, setTargetDepts] = useState<DepartmentItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [newDeptName, setNewDeptName] = useState('');
  const [adding, setAdding] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  // Edit (Rename) Modal State
  const [editingDept, setEditingDept] = useState<DepartmentItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);

  // Reassign Modal State
  const [reassignSource, setReassignSource] = useState<DepartmentItem | null>(null);
  const [reassignTarget, setReassignTarget] = useState<string>('');
  // Karyawan yang dicentang untuk dipindah + kata kunci pencarian
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  // Pencarian & departemen yang dibuka untuk melihat anggotanya
  const [deptQuery, setDeptQuery] = useState('');
  const [openDeptId, setOpenDeptId] = useState<string | null>(null);
  const [staffQuery, setStaffQuery] = useState('');
  const [reassigning, setReassigning] = useState(false);

  // Delete State
  const [deletingDept, setDeletingDept] = useState<DepartmentItem | null>(null);
  const [deleteMode, setDeleteMode] = useState<'unassign' | 'reassign'>('unassign');
  const [deleteFallbackDept, setDeleteFallbackDept] = useState<string>('');
  const [deleting, setDeleting] = useState(false);

  // Feedback Notification Modal
  const [feedbackDialog, setFeedbackDialog] = useState<{
    title: string;
    message: string;
    variant: 'primary' | 'danger';
  } | null>(null);

  const fetchDepartments = async () => {
    setLoading(true);
    const list = await AttendanceService.getDepartmentItems(ptId || undefined);
    setDepartments(list);
    setLoading(false);
  };

  useEffect(() => {
    fetchDepartments();
  }, [ptId, users]);

  useEffect(() => {
    if (isSuper) AttendanceService.getCompanies().then(setCompanies);
  }, [isSuper]);

  // Daftar departemen PT tujuan (hanya saat pindah ke PT lain)
  useEffect(() => {
    if (!reassignSource || !targetPt || targetPt === ptId) return setTargetDepts([]);
    AttendanceService.getDepartmentItems(targetPt).then((list) => {
      setTargetDepts(list);
      setReassignTarget(list[0]?.name || '');
    });
  }, [targetPt, reassignSource]);

  // users superadmin berisi semua PT, jadi saring ke PT yang sedang dilihat
  const inPt = (u: UserProfile) => !isSuper || u.companyId === ptId;

  const handleAddDepartment = async () => {
    const trimmed = newDeptName.trim();
    if (!trimmed) {
      setFeedbackDialog({
        title: 'Nama masih kosong',
        message: 'Ketik nama departemen baru terlebih dahulu.',
        variant: 'danger',
      });
      return;
    }
    setAdding(true);
    const res = await AttendanceService.addDepartment(trimmed, ptId || undefined);
    setAdding(false);
    if (!res.success) {
      fail();
      setFeedbackDialog({
        title: 'Gagal menambah',
        message: res.message,
        variant: 'danger',
      });
      return;
    }
    succeed();
    setNewDeptName('');
    setShowAdd(false);
    setFeedbackDialog({
      title: 'Berhasil',
      message: res.message,
      variant: 'primary',
    });
    await fetchDepartments();
    onChanged();
  };

  const openRename = (dept: DepartmentItem) => {
    select();
    setEditingDept(dept);
    setRenameValue(dept.name);
  };

  const handleSaveRename = async () => {
    if (!editingDept) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setFeedbackDialog({
        title: 'Nama masih kosong',
        message: 'Nama departemen tidak boleh kosong.',
        variant: 'danger',
      });
      return;
    }
    if (trimmed.toLowerCase() === editingDept.name.toLowerCase()) {
      setEditingDept(null);
      return;
    }
    setRenaming(true);
    const res = await AttendanceService.updateDepartment(editingDept.id, trimmed);
    setRenaming(false);
    if (!res.success) {
      fail();
      setFeedbackDialog({
        title: 'Gagal mengubah nama',
        message: res.message,
        variant: 'danger',
      });
      return;
    }
    succeed();
    setEditingDept(null);
    setFeedbackDialog({
      title: 'Berhasil',
      message: res.message,
      variant: 'primary',
    });
    await fetchDepartments();
    onChanged();
  };

  const sourceEmployees = useMemo(() => {
    if (!reassignSource) return [];
    return users.filter(
      (u) =>
        u.role === 'employee' &&
        inPt(u) &&
        u.department?.trim().toLowerCase() === reassignSource.name.trim().toLowerCase()
    );
  }, [reassignSource, users]);

  const openReassign = (dept: DepartmentItem) => {
    select();
    setReassignSource(dept);
    setTargetPt(ptId);
    const targets = departments.filter((d) => d.id !== dept.id);
    setReassignTarget(targets[0]?.name || '');

    const sourceStaff = users.filter(
      (u) =>
        u.role === 'employee' &&
        inPt(u) &&
        u.department?.trim().toLowerCase() === dept.name.trim().toLowerCase()
    );
    // 1 karyawan: langsung tercentang. Lebih dari 1: admin memilih sendiri.
    setPickedIds(sourceStaff.length === 1 ? [String(sourceStaff[0].id)] : []);
    setStaffQuery('');
  };

  const handleConfirmReassign = async () => {
    if (!reassignSource || !reassignTarget) return;

    const picked = sourceEmployees.filter((u) => pickedIds.includes(String(u.id)));
    if (picked.length === 0) {
      setFeedbackDialog({
        title: 'Karyawan belum dipilih',
        message: 'Centang minimal satu karyawan yang ingin dipindahkan.',
        variant: 'danger',
      });
      return;
    }

    const crossPt = isSuper && !!targetPt && targetPt !== ptId;
    if (crossPt || picked.length < sourceEmployees.length) {
      setReassigning(true);
      const failed: string[] = [];
      for (const staff of picked) {
        const res = crossPt
          ? await AttendanceService.moveEmployeeToCompany(String(staff.id), targetPt, reassignTarget)
          : await AttendanceService.updateEmployeeAccount({
              id: String(staff.id),
              fullName: staff.fullName,
              department: reassignTarget,
            });
        if (!res.success) failed.push(staff.fullName);
      }
      setReassigning(false);
      const moved = picked.length - failed.length;
      if (failed.length) fail();
      else succeed();
      setReassignSource(null);
      setFeedbackDialog({
        title: failed.length ? 'Sebagian gagal dipindahkan' : 'Karyawan sudah dipindahkan',
        message:
          (moved
            ? moved + ' karyawan dipindahkan ke departemen "' + reassignTarget + '"' +
              (crossPt ? ' di ' + (companies.find((c) => c.id === targetPt)?.name || 'PT lain') + '. Shift mereka dilepas, atur lagi di PT baru.' : '.')
            : '') +
          (failed.length ? ' Gagal: ' + failed.join(', ') + '.' : ''),
        variant: failed.length ? 'danger' : 'primary',
      });
      await fetchDepartments();
      onChanged();
      return;
    }

    setReassigning(true);
    const res = await AttendanceService.reassignDepartment(
      reassignSource.name,
      reassignTarget,
      ptId || undefined
    );
    setReassigning(false);
    if (!res.success) {
      fail();
      setFeedbackDialog({
        title: 'Gagal memindahkan',
        message: res.message,
        variant: 'danger',
      });
      return;
    }
    succeed();
    setReassignSource(null);
    setFeedbackDialog({
      title: 'Karyawan sudah dipindahkan',
      message: res.message,
      variant: 'primary',
    });
    await fetchDepartments();
    onChanged();
  };

  const openDelete = (dept: DepartmentItem) => {
    select();
    setDeletingDept(dept);
    const availableTargets = departments.filter((d) => d.id !== dept.id);
    setDeleteFallbackDept(availableTargets[0]?.name || '');
    setDeleteMode('unassign');
  };

  const handleConfirmDelete = async () => {
    const target = deletingDept;
    if (!target) return;
    setDeleting(true);
    const res = await AttendanceService.deleteDepartment(target.id, {
      action: target.employeeCount > 0 ? deleteMode : 'unassign',
      reassignTo: deleteMode === 'reassign' && target.employeeCount > 0 ? deleteFallbackDept : undefined,
    });
    setDeleting(false);
    setDeletingDept(null);
    if (!res.success) {
      fail();
      setFeedbackDialog({
        title: 'Gagal menghapus',
        message: res.message,
        variant: 'danger',
      });
      return;
    }
    succeed();
    setFeedbackDialog({
      title: 'Departemen dihapus',
      message: res.message,
      variant: 'primary',
    });
    await fetchDepartments();
    onChanged();
  };

  const otherDepartmentsForReassign = !reassignSource
    ? []
    : isSuper && targetPt && targetPt !== ptId
      ? targetDepts
      : departments.filter((d) => d.id !== reassignSource.id);

  const otherDepartmentsForDelete = deletingDept
    ? departments.filter((d) => d.id !== deletingDept.id)
    : [];

  const addFormOpen = showAdd || (!loading && departments.length === 0);

  return (
    <View>
      {isSuper && companies.length > 0 && (
        <View style={styles.ptPick}>
          <Text style={styles.label}>PT</Text>
          <SelectDropdown
            options={companies.map((c) => ({ value: c.id, label: c.name }))}
            value={ptId}
            onChange={(v) => {
              setPtId(v);
              setOpenDeptId(null);
            }}
            icon="briefcase"
            placeholder="Pilih PT"
            accessibilityLabel="PT yang dilihat"
          />
        </View>
      )}
      <Card
        title={loading ? 'Memuat...' : departments.length === 0 ? 'Belum ada departemen' : `${departments.length} departemen`}
        action={addFormOpen ? undefined : <Button title="Tambah departemen" icon="plus" fullWidth={false} onPress={() => setShowAdd(true)} />}
      >
        {addFormOpen && (
          <View style={styles.addForm}>
            <Text style={styles.label}>Nama departemen baru</Text>
            <View style={styles.addRow}>
              <TextInput
                style={[styles.input, styles.addInput]}
                value={newDeptName}
                onChangeText={setNewDeptName}
                placeholder="Contoh: Pemasaran"
                placeholderTextColor={colors.muted}
                onSubmitEditing={handleAddDepartment}
                accessibilityLabel="Nama departemen baru"
                autoFocus={showAdd}
              />
              <Button title="Simpan" fullWidth={false} loading={adding} onPress={handleAddDepartment} />
              {departments.length > 0 && <Button title="Batal" variant="outline" fullWidth={false} onPress={() => setShowAdd(false)} />}
            </View>
          </View>
        )}

        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.muted}>Memuat departemen...</Text>
          </View>
        ) : departments.length === 0 ? null : (
          <>
          <View style={styles.searchBox} {...fieldBox}>
            <Feather name="search" size={18} color={colors.muted} />
            <TextInput
              style={styles.searchInput}
              value={deptQuery}
              onChangeText={setDeptQuery}
              placeholder="Cari departemen atau karyawan"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Cari departemen atau karyawan"
            />
            {deptQuery ? (
              <TouchableOpacity onPress={() => setDeptQuery('')} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={t('Hapus pencarian')}>
                <Feather name="x" size={18} color={colors.muted} />
              </TouchableOpacity>
            ) : null}
          </View>
          {(() => {
            const q = deptQuery.trim().toLowerCase();
            const membersOf = (name: string) =>
              users.filter((u) => u.role === 'employee' && inPt(u) && (u.department || '').trim().toLowerCase() === name.trim().toLowerCase());
            const list = q
              ? departments.filter(
                  (d) => d.name.toLowerCase().includes(q) || membersOf(d.name).some((u) => u.fullName.toLowerCase().includes(q))
                )
              : departments;
            if (list.length === 0) return <Text style={styles.empty}>Tidak ada yang cocok dengan "{deptQuery}".</Text>;
            return list.map((dept) => {
              const hasEmployees = dept.employeeCount > 0;
              // saat mencari nama karyawan, buka departemennya otomatis
              const matchByMember = !!q && !dept.name.toLowerCase().includes(q);
              const isOpen = openDeptId === dept.id || matchByMember;
              const members = membersOf(dept.name);
              return (
                <View key={dept.id} style={styles.dept}>
                  <View style={styles.row}>
                    <TouchableOpacity
                      style={styles.rowMain}
                      activeOpacity={0.7}
                      onPress={() => {
                        select();
                        setOpenDeptId(isOpen ? null : dept.id);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: isOpen }}
                      accessibilityLabel={t('Lihat anggota ' + dept.name)}
                    >
                      <View style={styles.nameRow}>
                        <Text style={styles.deptName}>{dept.name}</Text>
                        <Feather name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
                      </View>
                      <Text style={styles.muted}>{hasEmployees ? `${dept.employeeCount} karyawan` : 'Belum ada karyawan'}</Text>
                    </TouchableOpacity>

                    <View style={styles.links}>
                      {hasEmployees && (
                        <TouchableOpacity style={styles.link} onPress={() => openReassign(dept)} accessibilityRole="button" accessibilityLabel={t('Pindahkan karyawan ' + dept.name)}>
                          <Text style={styles.linkText}>Pindahkan karyawan</Text>
                        </TouchableOpacity>
                      )}
                      <IconButton icon="edit-2" label={'Edit nama ' + dept.name} onPress={() => openRename(dept)} />
                      <IconButton icon="trash-2" danger label={'Hapus ' + dept.name} onPress={() => openDelete(dept)} />
                    </View>
                  </View>
                  {isOpen && (
                    <View style={styles.memberList}>
                      {members.length === 0 ? (
                        <Text style={styles.muted}>Belum ada karyawan di departemen ini.</Text>
                      ) : (
                        members
                          .slice()
                          .sort((a, b) => a.fullName.localeCompare(b.fullName))
                          .map((u) => {
                            const hit = !!q && u.fullName.toLowerCase().includes(q);
                            return (
                              <View key={u.id} style={styles.memberRow}>
                                <Text style={[styles.memberName, hit && styles.memberHit]}>{u.fullName}</Text>
                                <Text style={styles.muted}>{u.email}</Text>
                              </View>
                            );
                          })
                      )}
                    </View>
                  )}
                </View>
              );
            });
          })()}
          </>
        )}
      </Card>

      {/* MODAL UBAH NAMA */}
      <Modal visible={!!editingDept} onClose={() => setEditingDept(null)} title={`Ubah nama ${editingDept?.name || ''}`}>
        <Text style={styles.label}>Nama baru</Text>
        <TextInput
          style={styles.input}
          value={renameValue}
          onChangeText={setRenameValue}
          placeholder="Nama departemen"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Nama baru departemen"
          autoFocus
        />
        <Text style={styles.hint}>Data karyawan di departemen ini ikut memakai nama baru.</Text>
        <View style={styles.btnRow}>
          <Button title="Batal" variant="outline" fullWidth={false} onPress={() => setEditingDept(null)} style={styles.btnFlex} />
          <Button title="Simpan nama" fullWidth={false} loading={renaming} onPress={handleSaveRename} style={styles.btnFlex} />
        </View>
      </Modal>

      {/* MODAL PINDAHKAN KARYAWAN */}
      <Modal visible={!!reassignSource} onClose={() => setReassignSource(null)} title={`Pindahkan karyawan ${reassignSource?.name || ''}`}>
        {/* 1. Pilih karyawan (centang, bisa beberapa) */}
        <View style={styles.pickHeader}>
          <Text style={styles.pickTitle}>
            {pickedIds.length} dari {sourceEmployees.length} karyawan dipilih
          </Text>
          {sourceEmployees.length > 1 && (
            <TouchableOpacity
              style={styles.link}
              accessibilityRole="button"
              onPress={() => {
                select();
                setPickedIds(pickedIds.length === sourceEmployees.length ? [] : sourceEmployees.map((u) => String(u.id)));
              }}
            >
              <Text style={styles.linkText}>
                {pickedIds.length === sourceEmployees.length ? 'Batal pilih semua' : 'Pilih semua'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
        {sourceEmployees.length === 0 ? (
          <Text style={styles.muted}>Tidak ada karyawan di departemen ini.</Text>
        ) : (
          <>
            {sourceEmployees.length > 5 && (
              <View style={styles.searchBox} {...fieldBox}>
                <Feather name="search" size={18} color={colors.muted} />
                <TextInput
                  style={styles.searchInput}
                  value={staffQuery}
                  onChangeText={setStaffQuery}
                  placeholder="Cari nama karyawan"
                  placeholderTextColor={colors.muted}
                  accessibilityLabel="Cari nama karyawan"
                />
              </View>
            )}
            <ScrollView nestedScrollEnabled style={styles.pickList} keyboardShouldPersistTaps="handled">
              {sourceEmployees
                .filter((emp) => emp.fullName.toLowerCase().includes(staffQuery.trim().toLowerCase()))
                .map((emp) => {
                  const id = String(emp.id);
                  const on = pickedIds.includes(id);
                  return (
                    <TouchableOpacity
                      key={id}
                      activeOpacity={0.7}
                      onPress={() => {
                        select();
                        setPickedIds((p) => (on ? p.filter((x) => x !== id) : [...p, id]));
                      }}
                      style={styles.pickRow}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                    >
                      <View style={[styles.checkbox, on && styles.checkboxOn]}>
                        {on && <Feather name="check" size={16} color={colors.surface} />}
                      </View>
                      <Text style={styles.pickName}>{emp.fullName}</Text>
                    </TouchableOpacity>
                  );
                })}
            </ScrollView>
          </>
        )}

        {/* 2. Tujuan */}
        {isSuper && companies.length > 1 && (
          <>
            <Text style={[styles.label, styles.labelNext]}>PT tujuan</Text>
            <SelectDropdown
              options={companies.map((c) => ({ value: c.id, label: c.id === ptId ? c.name + ' (sekarang)' : c.name }))}
              value={targetPt}
              onChange={(v) => {
                setTargetPt(v);
                if (v === ptId) setReassignTarget(departments.filter((d) => d.id !== reassignSource?.id)[0]?.name || '');
              }}
              icon="home"
              placeholder="Pilih PT tujuan"
              accessibilityLabel="PT tujuan"
            />
          </>
        )}
        <Text style={[styles.label, styles.labelNext]}>{isSuper && targetPt !== ptId ? 'Departemen di PT tujuan' : 'Pindahkan ke'}</Text>
        {otherDepartmentsForReassign.length === 0 ? (
          <Text style={styles.muted}>Belum ada departemen lain. Tambahkan departemen tujuan dulu.</Text>
        ) : (
          <SelectDropdown
            options={otherDepartmentsForReassign.map((t) => ({ value: t.name, label: t.name }))}
            value={reassignTarget}
            onChange={setReassignTarget}
            icon="briefcase"
            placeholder="Pilih departemen tujuan"
            accessibilityLabel="Departemen tujuan"
          />
        )}

        <View style={styles.btnRow}>
          <Button title="Batal" variant="outline" fullWidth={false} onPress={() => setReassignSource(null)} style={styles.btnFlex} />
          <Button
            title={pickedIds.length ? `Pindahkan ${pickedIds.length} karyawan` : 'Pindahkan'}
            fullWidth={false}
            loading={reassigning}
            disabled={
              !reassignTarget ||
              otherDepartmentsForReassign.length === 0 ||
              pickedIds.length === 0
            }
            onPress={handleConfirmReassign}
            style={styles.btnFlex}
          />
        </View>
      </Modal>

      {/* MODAL HAPUS DEPARTEMEN YANG MASIH BERISI KARYAWAN: LEPAS ATAU PINDAHKAN */}
      {deletingDept && deletingDept.employeeCount > 0 && (
        <Modal visible={true} onClose={() => setDeletingDept(null)} title={`Hapus departemen ${deletingDept.name}?`}>
          <Text style={styles.body}>
            Masih ada {deletingDept.employeeCount} karyawan di departemen ini. Akun mereka tidak ikut terhapus. Mau ditempatkan di mana?
          </Text>

          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => {
              select();
              setDeleteMode('unassign');
            }}
            style={styles.option}
            accessibilityRole="radio"
            accessibilityState={{ checked: deleteMode === 'unassign' }}
          >
            <View style={[styles.radio, deleteMode === 'unassign' && styles.radioOn]}>
              {deleteMode === 'unassign' && <View style={styles.radioInner} />}
            </View>
            <View style={styles.optionText}>
              <Text style={styles.optionTitle}>Tanpa departemen</Text>
              <Text style={styles.muted}>Departemennya bisa diatur lagi kapan saja.</Text>
            </View>
          </TouchableOpacity>

          {otherDepartmentsForDelete.length > 0 && (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                select();
                setDeleteMode('reassign');
              }}
              style={styles.option}
              accessibilityRole="radio"
              accessibilityState={{ checked: deleteMode === 'reassign' }}
            >
              <View style={[styles.radio, deleteMode === 'reassign' && styles.radioOn]}>
                {deleteMode === 'reassign' && <View style={styles.radioInner} />}
              </View>
              <Text style={[styles.optionText, styles.optionTitle]}>Pindah ke departemen lain</Text>
            </TouchableOpacity>
          )}
          {deleteMode === 'reassign' && otherDepartmentsForDelete.length > 0 && (
            <SelectDropdown
              options={otherDepartmentsForDelete.map((t) => ({ value: t.name, label: t.name }))}
              value={deleteFallbackDept}
              onChange={setDeleteFallbackDept}
              icon="briefcase"
              placeholder="Pilih departemen tujuan"
              accessibilityLabel="Departemen tujuan"
            />
          )}

          <View style={styles.btnRow}>
            <Button title="Batal" variant="outline" fullWidth={false} onPress={() => setDeletingDept(null)} style={styles.btnFlex} />
            <Button
              title={deleteMode === 'reassign' ? 'Pindahkan lalu hapus' : 'Hapus departemen'}
              variant="danger"
              fullWidth={false}
              loading={deleting}
              disabled={deleteMode === 'reassign' && (!deleteFallbackDept || otherDepartmentsForDelete.length === 0)}
              onPress={handleConfirmDelete}
              style={styles.btnFlex}
            />
          </View>
        </Modal>
      )}

      {/* KONFIRMASI HAPUS DEPARTEMEN KOSONG */}
      {deletingDept && deletingDept.employeeCount === 0 && (
        <ConfirmDialog
          visible={true}
          onClose={() => setDeletingDept(null)}
          onConfirm={handleConfirmDelete}
          title="Hapus departemen?"
          message={`Departemen ${deletingDept.name} tidak berisi karyawan dan akan dihapus.`}
          confirmText={deleting ? 'Menghapus...' : 'Ya, hapus'}
          cancelText="Batal"
          icon="trash-2"
          variant="danger"
        />
      )}

      {/* HASIL TINDAKAN */}
      <ConfirmDialog
        visible={!!feedbackDialog}
        onClose={() => setFeedbackDialog(null)}
        onConfirm={() => setFeedbackDialog(null)}
        title={feedbackDialog?.title || ''}
        message={feedbackDialog?.message || ''}
        confirmText="Tutup"
        singleButton={true}
        icon={feedbackDialog?.variant === 'primary' ? 'check-circle' : 'alert-circle'}
        variant={feedbackDialog?.variant || 'primary'}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  muted: { fontSize: fontSize.sm, color: colors.muted },
  empty: { fontSize: fontSize.sm, color: colors.muted, paddingVertical: spacing.lg },
  body: { fontSize: fontSize.sm, color: colors.ink, lineHeight: 22, marginBottom: spacing.md },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: spacing.xs },
  labelNext: { marginTop: spacing.lg },
  hint: { fontSize: fontSize.sm, color: colors.muted, marginTop: spacing.xs, lineHeight: 20 },
  input: {
    minHeight: touch.inputMinHeight, borderWidth: 1, borderColor: colors.muted, borderRadius: radius.md,
    paddingHorizontal: spacing.md, fontSize: fontSize.sm, color: colors.ink, backgroundColor: colors.surface,
  },
  ptPick: { marginBottom: spacing.md },
  addForm: { marginBottom: spacing.xxl },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  addInput: { flexGrow: 1, flexShrink: 1, flexBasis: 240, minWidth: 0 },
  loadingBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.inputMinHeight, borderWidth: 1, borderColor: colors.muted,
    borderRadius: radius.md, paddingLeft: spacing.md, marginBottom: spacing.sm, backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 48, fontSize: fontSize.sm, color: colors.ink },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dept: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg },
  rowMain: { flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0, minHeight: 44, justifyContent: 'center', gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  deptName: { flexShrink: 1, fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xs, marginHorizontal: -spacing.xs },
  link: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  linkText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  memberList: { paddingVertical: spacing.xs },
  memberRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.lg, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  memberName: { fontSize: fontSize.sm, color: colors.ink },
  memberHit: { fontWeight: '600', color: colors.primaryDark },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg },
  btnFlex: { flexGrow: 1 },
  pickHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.md },
  pickTitle: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink },
  pickList: { maxHeight: 260 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, borderTopWidth: 1, borderTopColor: colors.border },
  checkbox: {
    width: 22, height: 22, borderRadius: radius.xs, borderWidth: 1.5, borderColor: colors.muted,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface,
  },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  pickName: { flex: 1, fontSize: fontSize.sm, color: colors.ink },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  optionText: { flex: 1, gap: 2 },
  optionTitle: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink },
  radio: { width: 22, height: 22, borderRadius: radius.full, borderWidth: 2, borderColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  radioInner: { width: 10, height: 10, borderRadius: radius.full, backgroundColor: colors.primary },
});
