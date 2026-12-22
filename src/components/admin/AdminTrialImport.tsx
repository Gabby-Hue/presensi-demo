// Superadmin: pindahkan PT dari project trial ke production lewat file ekspor panel sales.
import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { PasswordInput } from '../ui/PasswordInput';
import { BillingService } from '../../services/billingService';
import { fail, succeed } from '../../services/feedbackService';
import { colors, fontSize, radius, spacing, touch } from '../../theme';

export const AdminTrialImport: React.FC<{ onImported: () => void }> = ({ onImported }) => {
  const [file, setFile] = useState<{ name: string; data: any } | null>(null);
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (Platform.OS !== 'web') return null;

  const pick = () => {
    // shortcut: pilih file lewat input DOM, jadi impor hanya di web; pakai expo-document-picker bila perlu di HP
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (data?.format !== 'presensipro-trial-1') throw new Error();
        setFile({ name: data.company?.name || f.name, data });
        setMsg(null);
      } catch {
        setFile(null);
        setMsg({ ok: false, text: 'File ini bukan data trial PresensiPro.' });
      }
    };
    input.click();
  };

  const run = async () => {
    if (!file) return;
    setSaving(true);
    setMsg(null);
    try {
      await BillingService.importTrial(file.data, email.trim(), pass);
      succeed();
      setMsg({ ok: true, text: `${file.name} diimpor dengan ${file.data.users?.length ?? 0} akun. Buat tagihan pertama dari tombol paket PT.` });
      setFile(null);
      setEmail('');
      setPass('');
      onImported();
    } catch (e: any) {
      fail();
      setMsg({ ok: false, text: e?.message || 'Gagal impor.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Impor klien dari trial" subtitle="File dari panel trial (tombol Unduh data). Paket dan add-on ikut dari trial, data contoh tidak dibawa.">
      <View style={styles.fields}>
        <View style={styles.field}>
          <Text style={styles.label}>File trial</Text>
          <Button title={file ? file.name : 'Pilih file .json'} icon="upload" variant="outline" onPress={pick} />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Email admin klien</Text>
          <TextInput style={styles.input} placeholder="Contoh: hrd@perusahaan.co.id" placeholderTextColor={colors.muted} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" accessibilityLabel="Email admin klien" />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Kata sandi awal admin</Text>
          <PasswordInput placeholder="Minimal 8 karakter" value={pass} onChangeText={setPass} accessibilityLabel="Kata sandi awal admin" />
        </View>
      </View>
      {msg && <Text style={msg.ok ? styles.ok : styles.error}>{msg.text}</Text>}
      <Button title="Impor" fullWidth={false} loading={saving} disabled={!file || !email.trim() || pass.length < 8} onPress={run} />
    </Card>
  );
};

const styles = StyleSheet.create({
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.sm },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: 260, minWidth: 0 },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: spacing.xs },
  input: {
    minHeight: touch.inputMinHeight, borderWidth: 1, borderColor: colors.muted, borderRadius: radius.md,
    paddingHorizontal: spacing.md, fontSize: fontSize.sm, color: colors.ink, backgroundColor: colors.surface,
  },
  error: { fontSize: fontSize.sm, color: colors.dangerInk, marginBottom: spacing.sm },
  ok: { fontSize: fontSize.sm, color: colors.successInk, marginBottom: spacing.sm },
});
