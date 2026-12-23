// Logo, nomor admin, dan kode link login satu PT. Dipakai superadmin dan admin PT.
import React, { useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Text, TextInput } from '../ui/Text';
import { Button } from '../ui/Button';
import { Company } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { StorageService } from '../../services/storageService';
import { succeed, fail } from '../../services/feedbackService';
import { colors, fontSize, radius, spacing, touch } from '../../theme';

const slugify = (s: string) => s.toLowerCase().replace(/^pt\.?\s+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

export const loginLink = (slug: string) =>
  `${Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : ''}/?pt=${slug}`;

export const CompanyProfileForm: React.FC<{ company: Company; onSaved: () => void }> = ({ company, onSaved }) => {
  const [slug, setSlug] = useState(company.slug || slugify(company.name));
  const [phone, setPhone] = useState(company.adminPhone || '');
  const [logo, setLogo] = useState(company.logoUrl);
  const [newLogo, setNewLogo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const pickLogo = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (!res.canceled && res.assets?.[0]) {
      setNewLogo(res.assets[0].uri);
      setLogo(res.assets[0].uri);
    }
  };

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const logoUrl = newLogo ? await StorageService.uploadCompanyLogo(company.id, newLogo) : undefined;
      const res = await AttendanceService.updateCompanyProfile(company.id, { slug, adminPhone: phone, logoUrl });
      setMsg({ text: res.message, ok: res.success });
      if (res.success) {
        setNewLogo(null);
        succeed();
        onSaved();
      } else fail();
    } catch (e: any) {
      fail();
      setMsg({ text: e?.message || 'Gagal menyimpan.', ok: false });
    }
    setSaving(false);
  };

  return (
    <View>
      <Text style={styles.label}>Logo</Text>
      <View style={styles.logoRow}>
        <View style={styles.logoBox}>
          {logo ? <Image source={{ uri: logo }} style={styles.logo} resizeMode="contain" /> : <Text style={styles.muted}>Belum ada</Text>}
        </View>
        <Button title={logo ? 'Ganti logo' : 'Pilih logo'} variant="outline" fullWidth={false} onPress={pickLogo} />
      </View>

      <Text style={styles.label}>Nomor admin (untuk lupa kata sandi)</Text>
      <TextInput style={styles.input} value={phone} onChangeText={setPhone} placeholder="Contoh: 081234567890" keyboardType="phone-pad" accessibilityLabel="Nomor admin" />

      <Text style={styles.label}>Kode link login</Text>
      <TextInput style={styles.input} value={slug} onChangeText={setSlug} autoCapitalize="none" placeholder="contoh: maju-jaya" accessibilityLabel="Kode link login" />
      {!!slug && <Text style={styles.muted} selectable>Bagikan ke karyawan: {loginLink(slug.toLowerCase())}</Text>}

      {msg && <Text style={[styles.muted, { color: msg.ok ? colors.success : colors.danger }]}>{msg.text}</Text>}
      <Button title="Simpan profil PT" loading={saving} onPress={save} style={{ marginTop: spacing.lg }} />
    </View>
  );
};

const styles = StyleSheet.create({
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginTop: spacing.md, marginBottom: 6 },
  muted: { fontSize: fontSize.sm, color: colors.muted, marginTop: 6 },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  logoBox: { width: 64, height: 64, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  logo: { width: 56, height: 56 },
  input: {
    minHeight: touch.inputMinHeight,
    fontSize: fontSize.md,
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
  },
});
