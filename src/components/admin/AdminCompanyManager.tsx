import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { IconButton } from '../ui/IconButton';
import { PasswordInput } from '../ui/PasswordInput';
import { AttendanceService } from '../../services/attendanceService';
import { Company, Plan, UserProfile } from '../../types/attendance';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { select, succeed, fail } from '../../services/feedbackService';
import { SelectDropdown } from '../ui/SelectDropdown';
import { t } from '../../i18n';
import { BillingCompany, BillingService, activeStatus, tanggal } from '../../services/billingService';
import { AdminTrialImport } from './AdminTrialImport';

interface AdminCompanyManagerProps {
  currentAdmin: UserProfile;
  users: UserProfile[];
  onChanged: () => void;
  /** Superadmin: tampilkan daftar PT atau daftar admin saja. */
  section?: 'companies' | 'admins';
}

export const AdminCompanyManager: React.FC<AdminCompanyManagerProps> = ({
  currentAdmin,
  users,
  onChanged,
  section,
}) => {
  const showCompanies = section !== 'admins';
  const showAdmins = section !== 'companies';
  const isSuper = currentAdmin.role === 'superadmin';
  const [companies, setCompanies] = useState<Company[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [name, setName] = useState('');
  const [newPlan, setNewPlan] = useState('starter');

  // Atur paket PT
  const [planTarget, setPlanTarget] = useState<Company | null>(null);
  const [pCode, setPCode] = useState('starter');
  const [pExtra, setPExtra] = useState('0');
  const [pPayroll, setPPayroll] = useState(false);
  const [pFace, setPFace] = useState(false);
  const [pSaving, setPSaving] = useState(false);
  const [pError, setPError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const [showAddCompany, setShowAddCompany] = useState(false);
  const [showAddAdmin, setShowAddAdmin] = useState(false);
  const closeResult = () => {
    setError(null);
    setOkMsg(null);
  };

  // Form admin cabang
  const [aName, setAName] = useState('');
  const [aEmail, setAEmail] = useState('');
  const [aPass, setAPass] = useState('');
  const [aCompany, setACompany] = useState('');
  const [aSaving, setASaving] = useState(false);
  const [aError, setAError] = useState<string | null>(null);

  // Reset password admin
  const [resetAdminTarget, setResetAdminTarget] = useState<UserProfile | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetSaving, setResetSaving] = useState(false);


  // Hapus PT dialog
  const [deleteCompanyTarget, setDeleteCompanyTarget] = useState<Company | null>(null);
  const [deleteCompanySaving, setDeleteCompanySaving] = useState(false);

  // Hapus admin dialog
  const [deleteAdminTarget, setDeleteAdminTarget] = useState<UserProfile | null>(null);
  const [deleteSaving, setDeleteSaving] = useState(false);

  const [billing, setBilling] = useState<Record<string, BillingCompany>>({});
  const [bBusy, setBBusy] = useState(false);
  const loadBilling = () =>
    BillingService.load()
      .then((d) => setBilling(Object.fromEntries(d.companies.map((c) => [c.id, c]))))
      .catch(() => {});

  const reload = async () => {
    loadBilling();
    const list = await AttendanceService.getCompanies();
    setCompanies(list);
    if (!aCompany && list.length > 0) setACompany(list[0].id);
  };

  useEffect(() => {
    reload();
    AttendanceService.getPlans().then(setPlans);
  }, []);

  useEffect(() => {
    if (currentAdmin.companyId) setACompany(currentAdmin.companyId);
  }, [currentAdmin.companyId]);

  if (!isSuper) {
    return (
      <Card title="PT Anda">
        <Text style={styles.muted}>Anda mengelola {currentAdmin.companyName || 'PT Anda sendiri'}.</Text>
      </Card>
    );
  }

  const handleCreateCompany = async () => {
    setError(null);
    setOkMsg(null);
    if (!name.trim()) {
      setError('Nama PT tidak boleh kosong.');
      return;
    }
    setSaving(true);
    const res = await AttendanceService.createCompany(name.trim(), newPlan);
    setSaving(false);
    if (!res.success) {
      fail();
      setError(res.message);
      return;
    }
    succeed();
    setName('');
    setShowAddCompany(false);
    setOkMsg(res.message);
    await reload();
    onChanged();
  };

  const handleCreateBranchAdmin = async () => {
    setAError(null);
    if (!aName.trim() || !aEmail.trim() || !aPass) {
      setAError('Lengkapi nama, email, dan kata sandi admin.');
      return;
    }
    if (aPass.length < 6) {
      setAError('Kata sandi minimal 6 karakter.');
      return;
    }
    const targetCompany = aCompany || companies[0]?.id || currentAdmin.companyId || '';
    if (!targetCompany) {
      setAError('Pilih PT dulu.');
      return;
    }
    select();
    setASaving(true);
    const res = await AttendanceService.createEmployeeAccount({
      email: aEmail,
      password: aPass,
      fullName: aName.trim(),
      department: 'Human Capital',
      role: 'admin',
      companyId: targetCompany,
      createdBy: currentAdmin.id,
    });
    setASaving(false);
    if (!res.success) {
      fail();
      setAError(res.message);
      return;
    }
    succeed();
    setAName('');
    setAEmail('');
    setAPass('');
    setShowAddAdmin(false);
    setOkMsg(res.message);
    onChanged();
  };

  const handleResetPassword = async () => {
    if (!resetAdminTarget || newPassword.length < 6) return;
    setResetSaving(true);
    const res = await AttendanceService.resetUserPassword(resetAdminTarget.id, newPassword);
    setResetSaving(false);
    if (res.success) {
      succeed();
      setOkMsg(`Kata sandi untuk ${resetAdminTarget.fullName} berhasil diperbarui.`);
      setResetAdminTarget(null);
      setNewPassword('');
    } else {
      fail();
      setError(res.message);
    }
  };

  const handleDeleteAdmin = async () => {
    if (!deleteAdminTarget) return;
    setDeleteSaving(true);
    const res = await AttendanceService.deleteEmployeeAccount(deleteAdminTarget.id);
    setDeleteSaving(false);
    if (res.success) {
      succeed();
      setOkMsg(`Admin ${deleteAdminTarget.fullName} berhasil dihapus.`);
      setDeleteAdminTarget(null);
      onChanged();
    } else {
      fail();
      setError(res.message);
    }
  };

  const handleDeleteCompany = async () => {
    if (!deleteCompanyTarget) return;
    setDeleteCompanySaving(true);
    const res = await AttendanceService.deleteCompany(deleteCompanyTarget.id);
    setDeleteCompanySaving(false);
    if (res.success) {
      succeed();
      setOkMsg(`PT ${deleteCompanyTarget.name} berhasil dihapus.`);
      setDeleteCompanyTarget(null);
      await reload();
      onChanged();
    } else {
      fail();
      setError(res.message);
      setDeleteCompanyTarget(null);
    }
  };

  const openPlan = (c: Company) => {
    select();
    setPlanTarget(c);
    setPCode(c.planCode);
    setPExtra(String(c.extraUsers));
    setPPayroll(c.addons.includes('payroll'));
    setPFace(c.addons.includes('face'));
    setPError(null);
  };

  const handleSavePlan = async () => {
    if (!planTarget) return;
    setPError(null);
    if (!/^\d+$/.test(pExtra.trim())) {
      setPError('User tambahan diisi angka, 0 kalau tidak ada.');
      return;
    }
    setPSaving(true);
    const res = await AttendanceService.updateCompanyPlan(planTarget.id, {
      planCode: pCode,
      extraUsers: parseInt(pExtra.trim(), 10),
      payroll: pPayroll,
      face: pFace,
    });
    setPSaving(false);
    if (!res.success) {
      fail();
      setPError(res.message);
      return;
    }
    succeed();
    setOkMsg(`Paket ${planTarget.name} berhasil disimpan.`);
    setPlanTarget(null);
    await reload();
    onChanged();
  };

  const billingAction = async (run: () => Promise<unknown>, ok: string) => {
    setBBusy(true);
    setPError(null);
    try {
      await run();
      succeed();
      setOkMsg(ok);
      await loadBilling();
    } catch (e: any) {
      fail();
      setPError(e?.message || 'Gagal.');
    } finally {
      setBBusy(false);
    }
  };
  const targetBilling = planTarget ? billing[planTarget.id] : undefined;
  const unpaidInvoice = targetBilling?.invoices.find((i) => i.status === 'unpaid');

  const planOf = (code: string) => plans.find((pl) => pl.code === code);
  const staffOf = (companyId: string) => users.filter((u) => (u.companyId ?? '') === companyId && u.role === 'employee').length;
  const rupiah = (n: number) => 'Rp' + n.toLocaleString('id-ID');
  const planOptions = plans.map((pl) => ({
    value: pl.code,
    label: `${pl.name}, ${pl.maxUsers} user, ${pl.maxOffices} kantor, ${rupiah(pl.pricePerUser)} per user`,
  }));
  const editPlan = planOf(pCode);
  const editStaff = planTarget ? staffOf(planTarget.id) : 0;
  const editQuota = (editPlan?.maxUsers ?? 0) + (/^\d+$/.test(pExtra.trim()) ? parseInt(pExtra.trim(), 10) : 0);

  const admins = users.filter((u) => u.role === 'admin');
  const companyFormOpen = showAddCompany || companies.length === 0;
  const adminFormOpen = showAddAdmin || (admins.length === 0 && companies.length > 0);

  return (
    <View>
      {showCompanies && (
      <Card
        title="Daftar PT"
        subtitle="Data karyawan, lokasi kantor, dan presensi tiap PT terpisah."
        action={companyFormOpen ? undefined : <Button title="Tambah PT" icon="plus" fullWidth={false} onPress={() => setShowAddCompany(true)} />}
      >
        {companyFormOpen && (
          <View style={styles.addForm}>
            <Text style={styles.label}>Nama PT baru</Text>
            <View style={styles.addRow}>
              <TextInput
                style={[styles.input, styles.addInput]}
                placeholder="Contoh: PT Maju Bersama"
                placeholderTextColor={colors.muted}
                value={name}
                onChangeText={setName}
                onSubmitEditing={handleCreateCompany}
                accessibilityLabel="Nama PT baru"
              />
              <SelectDropdown
                options={planOptions}
                value={newPlan}
                onChange={setNewPlan}
                placeholder="Pilih paket"
                accessibilityLabel="Paket PT baru"
                style={styles.addInput}
              />
              <Button title="Simpan" fullWidth={false} loading={saving} onPress={handleCreateCompany} />
              {companies.length > 0 && <Button title="Batal" variant="outline" fullWidth={false} onPress={() => setShowAddCompany(false)} />}
            </View>
          </View>
        )}
        {companies.length === 0 ? (
          <Text style={styles.muted}>Belum ada PT.</Text>
        ) : (
          companies.map((c) => {
            const staff = staffOf(c.id);
            const adm = admins.filter((u) => (u.companyId ?? '') === c.id).length;
            const plan = planOf(c.planCode);
            const quota = (plan?.maxUsers ?? 0) + c.extraUsers;
            const over = !!plan && (staff > quota || c.officeCount > plan.maxOffices);
            return (
              <View key={c.id} style={styles.row}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>{c.name}</Text>
                  {plan && (
                    <Text style={over ? styles.error : styles.muted}>
                      {`Paket ${plan.name}${c.addons.includes('payroll') ? ' + Gaji' : ''}: ${staff} dari ${quota} user, ${c.officeCount} dari ${plan.maxOffices} kantor`}
                    </Text>
                  )}
                  <Text style={styles.muted}>{adm} admin</Text>
                  {(() => {
                    const st = activeStatus(billing[c.id]?.activeUntil ?? null);
                    return <Text style={st.tone === 'bad' ? styles.error : st.tone === 'warn' ? styles.warn : styles.muted}>{st.text}</Text>;
                  })()}
                </View>
                <IconButton icon="edit-2" label={'Atur paket ' + c.name} onPress={() => openPlan(c)} />
                {companies.length > 1 && (
                  <IconButton icon="trash-2" danger label={'Hapus ' + c.name} onPress={() => { select(); setDeleteCompanyTarget(c); }} />
                )}
              </View>
            );
          })
        )}
      </Card>
      )}

      {showCompanies && <AdminTrialImport onImported={() => { reload(); onChanged(); }} />}

      {showAdmins && (
      <Card
        title="Admin PT"
        subtitle="Setiap admin hanya bisa membuka data PT yang dipegangnya."
        action={adminFormOpen ? undefined : <Button title="Tambah admin" icon="plus" fullWidth={false} onPress={() => setShowAddAdmin(true)} />}
      >
        {adminFormOpen && (
          <View style={styles.addForm}>
            <View style={styles.fields}>
              <View style={styles.field}>
                <Text style={styles.label}>Nama lengkap</Text>
                <TextInput style={styles.input} placeholder="Contoh: Budi Santoso" placeholderTextColor={colors.muted} value={aName} onChangeText={setAName} accessibilityLabel="Nama lengkap" />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>PT yang dipegang</Text>
                <SelectDropdown
                  options={companies.map((co) => ({ value: co.id, label: co.name }))}
                  value={aCompany || companies[0]?.id || ''}
                  onChange={setACompany}
                  icon="briefcase"
                  placeholder="Pilih PT"
                  emptyText="Belum ada PT. Tambahkan PT dulu."
                  accessibilityLabel="PT yang dipegang"
                />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Email</Text>
                <TextInput style={styles.input} placeholder="Contoh: budi@perusahaan.co.id" placeholderTextColor={colors.muted} value={aEmail} onChangeText={setAEmail} autoCapitalize="none" keyboardType="email-address" accessibilityLabel="Email" />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Kata sandi awal</Text>
                <PasswordInput placeholder="Minimal 6 karakter" value={aPass} onChangeText={setAPass} accessibilityLabel="Kata sandi awal" />
              </View>
            </View>
            {aError && <Text style={styles.error}>{aError}</Text>}
            <View style={styles.btnRow}>
              <Button title="Buat akun admin" fullWidth={false} loading={aSaving} onPress={handleCreateBranchAdmin} />
              {admins.length > 0 && (
                <Button
                  title="Batal"
                  variant="outline"
                  fullWidth={false}
                  onPress={() => {
                    setShowAddAdmin(false);
                    setAError(null);
                  }}
                />
              )}
            </View>
          </View>
        )}
        {admins.length === 0 && <Text style={styles.muted}>Belum ada admin.</Text>}
        {admins.map((a) => (
          <View key={a.id} style={styles.row}>
            <View style={styles.rowMain}>
              <Text style={styles.rowTitle}>{a.fullName}</Text>
              <Text style={styles.muted}>{a.companyName || 'Belum memegang PT'}</Text>
              <Text style={styles.muted}>{a.email}</Text>
            </View>
            <View style={styles.links}>
              <TouchableOpacity
                style={styles.link}
                onPress={() => {
                  select();
                  setResetAdminTarget(a);
                  setNewPassword('');
                }}
                accessibilityRole="button"
                accessibilityLabel={t('Ganti kata sandi ' + a.fullName)}
              >
                <Text style={styles.linkText}>Ganti kata sandi</Text>
              </TouchableOpacity>
              <IconButton icon="trash-2" danger label={'Hapus admin ' + a.fullName} onPress={() => { select(); setDeleteAdminTarget(a); }} />
            </View>
          </View>
        ))}
      </Card>
      )}

      {/* DIALOG RESET PASSWORD ADMIN */}
      <Modal visible={!!resetAdminTarget} onClose={() => setResetAdminTarget(null)} title="Ganti kata sandi admin">
        <Text style={styles.body}>Untuk {resetAdminTarget?.fullName}, {resetAdminTarget?.email}</Text>
        <Text style={styles.label}>Kata sandi baru</Text>
        <PasswordInput placeholder="Minimal 6 karakter" value={newPassword} onChangeText={setNewPassword} accessibilityLabel="Kata sandi baru" />
        <View style={[styles.btnRow, styles.modalBtns]}>
          <Button title="Batal" variant="outline" fullWidth={false} onPress={() => setResetAdminTarget(null)} style={styles.btnFlex} />
          <Button
            title="Simpan kata sandi"
            fullWidth={false}
            loading={resetSaving}
            onPress={handleResetPassword}
            disabled={newPassword.length < 6}
            style={styles.btnFlex}
          />
        </View>
      </Modal>

      {/* ATUR PAKET PT */}
      <Modal visible={!!planTarget} onClose={() => setPlanTarget(null)} title={'Paket ' + (planTarget?.name || '')}>
        <View style={styles.planFields}>
          <View>
            <Text style={styles.label}>Paket</Text>
            <SelectDropdown options={planOptions} value={pCode} onChange={setPCode} placeholder="Pilih paket" accessibilityLabel="Paket" />
          </View>
          <View>
            <Text style={styles.label}>User tambahan di atas kuota paket</Text>
            <TextInput style={styles.input} value={pExtra} onChangeText={setPExtra} keyboardType="number-pad" placeholder="0" placeholderTextColor={colors.muted} accessibilityLabel="User tambahan" />
          </View>
          <View>
            <Text style={styles.label}>Add-on gaji</Text>
            <SelectDropdown
              options={[{ value: 'off', label: 'Tidak aktif' }, { value: 'on', label: 'Aktif' }]}
              value={pPayroll ? 'on' : 'off'}
              onChange={(v) => setPPayroll(v === 'on')}
              accessibilityLabel="Add-on gaji"
            />
          </View>
          <View>
            <Text style={styles.label}>Absen wajah (menggantikan kunci perangkat)</Text>
            <SelectDropdown
              options={[{ value: 'off', label: 'Tidak aktif' }, { value: 'on', label: 'Aktif' }]}
              value={pFace ? 'on' : 'off'}
              onChange={(v) => setPFace(v === 'on')}
              accessibilityLabel="Absen wajah"
            />
          </View>
        </View>
        {editPlan && (
          <Text style={editStaff > editQuota || (planTarget?.officeCount ?? 0) > editPlan.maxOffices ? styles.error : styles.body}>
            {`Terpakai ${editStaff} dari ${editQuota} user dan ${planTarget?.officeCount ?? 0} dari ${editPlan.maxOffices} kantor. Tagihan ${editStaff} user x ${rupiah(editPlan.pricePerUser)} = ${rupiah(editStaff * editPlan.pricePerUser)} per bulan, belum termasuk add-on.`}
          </Text>
        )}
        <View style={styles.billBox}>
          <Text style={styles.label}>Masa aktif dan tagihan</Text>
          <Text style={styles.muted}>{activeStatus(targetBilling?.activeUntil ?? null).text}</Text>
          {unpaidInvoice ? (
            <>
              <Text style={styles.muted}>
                {`Belum dibayar: INV-${String(unpaidInvoice.id).padStart(4, '0')}, ${tanggal(unpaidInvoice.periodStart)} - ${tanggal(unpaidInvoice.periodEnd)}, ${rupiah(unpaidInvoice.amount)}`}
              </Text>
              <Button
                title="Tandai lunas"
                fullWidth={false}
                loading={bBusy}
                onPress={() => billingAction(() => BillingService.markPaid(unpaidInvoice.id), 'Tagihan lunas, masa aktif diperpanjang.')}
              />
            </>
          ) : (
            <Button
              title="Buat tagihan bulan berikutnya"
              variant="outline"
              fullWidth={false}
              loading={bBusy}
              onPress={() => planTarget && billingAction(() => BillingService.createInvoice(planTarget.id), 'Tagihan dibuat. Simpan perubahan paket dulu bila ada, sebelum membuat tagihan.')}
            />
          )}
        </View>
        {pError && <Text style={styles.error}>{pError}</Text>}
        <View style={[styles.btnRow, styles.modalBtns]}>
          <Button title="Batal" variant="outline" fullWidth={false} onPress={() => setPlanTarget(null)} style={styles.btnFlex} />
          <Button title="Simpan paket" fullWidth={false} loading={pSaving} onPress={handleSavePlan} style={styles.btnFlex} />
        </View>
      </Modal>

      {/* DIALOG KONFIRMASI HAPUS ADMIN */}
      {deleteAdminTarget && (
        <ConfirmDialog
          visible={true}
          title="Hapus admin?"
          message={`Akun admin ${deleteAdminTarget.fullName} (${deleteAdminTarget.email}) akan dihapus.`}
          confirmText={deleteSaving ? 'Menghapus...' : 'Ya, hapus'}
          cancelText="Batal"
          icon="trash-2"
          variant="danger"
          onConfirm={handleDeleteAdmin}
          onClose={() => setDeleteAdminTarget(null)}
        />
      )}

      {/* DIALOG KONFIRMASI HAPUS PT */}
      {deleteCompanyTarget && (
        <ConfirmDialog
          visible={true}
          title="Hapus PT?"
          message={`${deleteCompanyTarget.name} akan dihapus beserta semua titik kantor dan adminnya.`}
          confirmText={deleteCompanySaving ? 'Menghapus...' : 'Ya, hapus PT'}
          cancelText="Batal"
          icon="trash-2"
          variant="danger"
          onConfirm={handleDeleteCompany}
          onClose={() => setDeleteCompanyTarget(null)}
        />
      )}

      {/* HASIL TINDAKAN: dialog, supaya terlihat dari bagian mana pun di halaman */}
      <ConfirmDialog
        visible={!!(error || okMsg)}
        onClose={closeResult}
        onConfirm={closeResult}
        title={error ? 'Belum berhasil' : 'Berhasil'}
        message={error || okMsg || ''}
        confirmText="Tutup"
        singleButton={true}
        icon={error ? 'alert-circle' : 'check-circle'}
        variant={error ? 'danger' : 'primary'}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  muted: { fontSize: fontSize.sm, color: colors.muted },
  body: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22, marginBottom: spacing.lg },
  error: { fontSize: fontSize.sm, color: colors.dangerInk, lineHeight: 22 },
  warn: { fontSize: fontSize.sm, color: colors.warningInk },
  billBox: { gap: spacing.xs, paddingTop: spacing.md, marginBottom: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, alignItems: 'flex-start' },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: spacing.xs },
  input: {
    minHeight: touch.inputMinHeight, borderWidth: 1, borderColor: colors.muted, borderRadius: radius.md,
    paddingHorizontal: spacing.md, fontSize: fontSize.sm, color: colors.ink, backgroundColor: colors.surface,
  },
  addForm: { marginBottom: spacing.xxl, zIndex: 10 },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  addInput: { flexGrow: 1, flexShrink: 1, flexBasis: 240, minWidth: 0 },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.sm },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: 380, minWidth: 0 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  modalBtns: { marginTop: spacing.lg },
  planFields: { gap: spacing.md, marginBottom: spacing.md, zIndex: 10 },
  btnFlex: { flexGrow: 1 },
  row: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg,
    paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border,
  },
  rowMain: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0, gap: 2 },
  rowTitle: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xs, marginHorizontal: -spacing.xs },
  link: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  linkText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
