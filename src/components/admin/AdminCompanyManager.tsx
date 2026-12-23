import React, { useEffect, useState } from 'react';
import {
  Image,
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
import { Choices } from '../ui/Chart';
import { CompanyProfileForm } from './CompanyProfileForm';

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
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'new' | 'old' | 'name' | 'users' | 'expiry'>('new');
  // Kelola Akun: PT yang sedang dibuka, null = daftar PT.
  const [accountPt, setAccountPt] = useState<Company | null>(null);
  const [manageTab, setManageTab] = useState<'profil' | 'paket'>('paket');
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
        {(() => {
          const own = companies.find((c) => c.id === currentAdmin.companyId);
          return own ? <CompanyProfileForm key={own.id} company={own} onSaved={reload} /> : null;
        })()}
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
    const created = name.trim();
    setName('');
    setShowAddCompany(false);
    setOkMsg(res.message);
    await reload();
    // Langsung minta logo dan nomor admin PT baru.
    const fresh = (await AttendanceService.getCompanies()).find((c) => c.name === created);
    if (fresh) openPlan(fresh, 'profil');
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
    const targetCompany = accountPt?.id || aCompany;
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

  const openPlan = (c: Company, tab: 'profil' | 'paket' = 'paket') => {
    select();
    setManageTab(tab);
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
  const ptRow = (c: Company, onOpen: (c: Company) => void) => {
            const staff = staffOf(c.id);
            const adm = admins.filter((u) => (u.companyId ?? '') === c.id).length;
            const plan = planOf(c.planCode);
            const quota = (plan?.maxUsers ?? 0) + c.extraUsers;
            const over = !!plan && (staff > quota || c.officeCount > plan.maxOffices);
            return (
              <TouchableOpacity
                key={c.id}
                style={styles.row}
                onPress={() => onOpen(c)}
                accessibilityRole="button"
                accessibilityLabel={t('Kelola ' + c.name)}
              >
                <View style={styles.thumb}>
                  {c.logoUrl ? (
                    <Image source={{ uri: c.logoUrl }} style={styles.thumbImg} resizeMode="contain" />
                  ) : (
                    <Text style={styles.thumbText}>{c.name.replace(/^pt\.?\s+/i, '').charAt(0).toUpperCase()}</Text>
                  )}
                </View>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{c.name}</Text>
                  <Text style={over ? styles.error : styles.muted} numberOfLines={1}>
                    {[plan ? 'Paket ' + plan.name : null, `${staff}/${quota} user`, plan ? `${c.officeCount}/${plan.maxOffices} kantor` : null, `${adm} admin`]
                      .filter(Boolean)
                      .join('  ·  ')}
                  </Text>
                </View>
                {(() => {
                  const st = activeStatus(billing[c.id]?.activeUntil ?? null);
                  if (st.tone === 'none') return null;
                  const tone = st.tone === 'bad' ? styles.chipBad : st.tone === 'warn' ? styles.chipWarn : styles.chipOk;
                  return <Text style={[styles.chip, tone]} numberOfLines={1}>{st.tone === 'ok' ? 'Aktif' : st.tone === 'warn' ? 'Segera habis' : 'Terkunci'}</Text>;
                })()}
                <Feather name="chevron-right" size={20} color={colors.faint} />
              </TouchableOpacity>
            );
  };

  const needle = query.trim().toLowerCase();
  const expiry = (c: Company) => billing[c.id]?.activeUntil || '9999';
  const visible = companies
    .filter((c) => !needle || c.name.toLowerCase().includes(needle) || (c.slug || '').includes(needle))
    .sort((x, y) =>
      sort === 'name' ? x.name.localeCompare(y.name)
      : sort === 'users' ? staffOf(y.id) - staffOf(x.id)
      : sort === 'expiry' ? expiry(x).localeCompare(expiry(y))
      : sort === 'old' ? (x.createdAt || '').localeCompare(y.createdAt || '')
      : (y.createdAt || '').localeCompare(x.createdAt || ''));
  const toolbar = (
    <View style={styles.toolbar}>
      <View style={styles.search}>
        <Feather name="search" size={18} color={colors.faint} />
        <TextInput style={styles.searchInput} value={query} onChangeText={setQuery} placeholder="Cari nama PT" accessibilityLabel="Cari PT" />
      </View>
      <SelectDropdown
        options={[
          { value: 'new', label: 'Terbaru ditambahkan' },
          { value: 'old', label: 'Terlama ditambahkan' },
          { value: 'name', label: 'Nama A-Z' },
          { value: 'users', label: 'User terbanyak' },
          { value: 'expiry', label: 'Masa aktif paling dekat' },
        ]}
        value={sort}
        onChange={(v) => setSort(v as typeof sort)}
        icon="sliders"
        accessibilityLabel="Urutkan PT"
        style={styles.sortBox}
      />
    </View>
  );
  const noMatch = companies.length > 0 && visible.length === 0 && <Text style={styles.muted}>Tidak ada PT dengan nama itu.</Text>;
  const ptAdmins = accountPt ? admins.filter((u) => (u.companyId ?? '') === accountPt.id) : [];

  const adminFormOpen = showAddAdmin || ptAdmins.length === 0;
  const companyFormOpen = showAddCompany || companies.length === 0;


  return (
    <View>
      {showCompanies && (
      <Card
        title="Daftar PT"
        subtitle="Klik PT untuk mengatur paket, tagihan, logo, dan kontak."
        action={companyFormOpen ? undefined : <Button title="Tambah PT" icon="plus" fullWidth={false} onPress={() => setShowAddCompany(true)} />}
      >
        {companyFormOpen && (
          <View style={styles.addForm}>
            <Text style={styles.label}>Nama PT baru</Text>
            <View style={styles.addRow}>
              <TextInput
                style={[styles.input, styles.addInput]}
                placeholder="Contoh: PT Maju Bersama"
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
        {companies.length > 0 && toolbar}
        {noMatch}
        {companies.length === 0 ? (
          <Text style={styles.muted}>Belum ada PT.</Text>
        ) : (
          visible.map((c) => ptRow(c, openPlan))
        )}
      </Card>
      )}

      {showCompanies && <AdminTrialImport onImported={() => { reload(); onChanged(); }} />}

      {showAdmins && !accountPt && (
        <Card title="Pilih PT" subtitle="Buka PT untuk melihat dan menambah akun adminnya.">
          {companies.length === 0 ? <Text style={styles.muted}>Belum ada PT. Tambahkan dulu di Kelola PT dan Paket.</Text> : toolbar}
          {noMatch}
          {visible.map((c) => ptRow(c, (pt) => { select(); setAccountPt(pt); setACompany(pt.id); setShowAddAdmin(false); setAError(null); }))}
        </Card>
      )}

      {showAdmins && accountPt && (
      <>
      <TouchableOpacity style={styles.back} onPress={() => setAccountPt(null)} accessibilityRole="button">
        <Feather name="arrow-left" size={18} color={colors.primaryDark} />
        <Text style={styles.linkText}>Semua PT</Text>
      </TouchableOpacity>
      <Card
        title={'Admin ' + accountPt.name}
        subtitle="Admin hanya bisa membuka data PT ini."
        action={adminFormOpen ? undefined : <Button title="Tambah admin" icon="plus" fullWidth={false} onPress={() => setShowAddAdmin(true)} />}
      >
        {adminFormOpen && (
          <View style={styles.addForm}>
            <View style={styles.fields}>
              <View style={styles.field}>
                <Text style={styles.label}>Nama admin</Text>
                <TextInput style={styles.input} placeholder="Contoh: Budi Santoso" value={aName} onChangeText={setAName} accessibilityLabel="Nama admin" />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Email</Text>
                <TextInput style={styles.input} placeholder="Contoh: budi@perusahaan.co.id" value={aEmail} onChangeText={setAEmail} autoCapitalize="none" keyboardType="email-address" accessibilityLabel="Email" />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Kata sandi admin</Text>
                <PasswordInput placeholder="Minimal 6 karakter" value={aPass} onChangeText={setAPass} accessibilityLabel="Kata sandi admin" />
              </View>
            </View>
            {aError && <Text style={styles.error}>{aError}</Text>}
            <View style={styles.btnRow}>
              <Button title="Buat akun admin" fullWidth={false} loading={aSaving} onPress={handleCreateBranchAdmin} />
              {ptAdmins.length > 0 && (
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
        {ptAdmins.length === 0 && <Text style={styles.muted}>Belum ada admin di PT ini.</Text>}
        {ptAdmins.map((a) => (
          <View key={a.id} style={styles.row}>
            <View style={styles.rowMain}>
              <Text style={styles.rowTitle}>{a.fullName}</Text>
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
      </>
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
      <Modal visible={!!planTarget} onClose={() => setPlanTarget(null)} title={planTarget?.name || ''}>
        <View style={styles.tabs}>
          <Choices
            label="Bagian"
            options={[{ value: 'paket', label: 'Paket dan tagihan' }, { value: 'profil', label: 'Logo dan kontak' }]}
            value={manageTab}
            onChange={setManageTab}
          />
        </View>
        {manageTab === 'profil' && planTarget ? (
          <>
            <CompanyProfileForm key={planTarget.id} company={planTarget} onSaved={reload} />
            {companies.length > 1 && (
              <Button
                title="Hapus PT ini"
                variant="danger"
                icon="trash-2"
                style={{ marginTop: spacing.xxl }}
                onPress={() => { select(); setDeleteCompanyTarget(planTarget); setPlanTarget(null); }}
              />
            )}
          </>
        ) : (
        <>
        <View style={styles.planFields}>
          <View>
            <Text style={styles.label}>Paket</Text>
            <SelectDropdown options={planOptions} value={pCode} onChange={setPCode} placeholder="Pilih paket" accessibilityLabel="Paket" />
          </View>
          <View>
            <Text style={styles.label}>User tambahan di atas kuota paket</Text>
            <TextInput style={styles.input} value={pExtra} onChangeText={setPExtra} keyboardType="number-pad" placeholder="0" accessibilityLabel="User tambahan" />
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
        </>
        )}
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
    flexDirection: 'row', alignItems: 'center', columnGap: spacing.md,
    paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border,
  },
  thumb: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  thumbImg: { width: 38, height: 38 },
  thumbText: { fontSize: fontSize.md, fontWeight: '600', color: colors.muted },
  chip: { fontSize: fontSize.xs, fontWeight: '600', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  chipOk: { color: colors.successInk, backgroundColor: colors.successSoft },
  chipWarn: { color: colors.warningInk, backgroundColor: colors.warningSoft },
  chipBad: { color: colors.dangerInk, backgroundColor: colors.dangerSoft },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md, zIndex: 5 },
  search: {
    flexGrow: 1, flexBasis: 260, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.inputMinHeight,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 44, fontSize: fontSize.sm, color: colors.ink },
  sortBox: { flexBasis: 240, flexGrow: 0 },
  back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 44, alignSelf: 'flex-start', marginBottom: spacing.sm },
  tabs: { marginBottom: spacing.lg },
  rowMain: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0, gap: 2 },
  rowTitle: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xs, marginHorizontal: -spacing.xs },
  link: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  linkText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
