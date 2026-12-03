import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius } from '../../theme';
import { select, succeed, fail } from '../../services/feedbackService';
import { PushState, enablePush, getPushState } from '../../services/notificationService';

const DISMISS_KEY = 'push-prompt-dismissed';

/** Ajakan mengaktifkan notifikasi di perangkat ini. Hilang setelah aktif atau ditutup (tetap bisa lewat ikon lonceng). */
export const PushPrompt: React.FC<{ userId: string }> = ({ userId }) => {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const s = await getPushState();
      // Izin sudah ada: daftarkan ulang diam-diam, jaga-jaga datanya hilang atau milik akun sebelumnya.
      if (s === 'on') await enablePush(userId);
      else if (alive && !(await AsyncStorage.getItem(DISMISS_KEY))) setState(s);
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [userId]);

  if (state !== 'off' && state !== 'ios-needs-install') return null;

  const dismiss = () => {
    select();
    setState(null);
    AsyncStorage.setItem(DISMISS_KEY, '1').catch(() => {});
  };
  const enable = async () => {
    select();
    setBusy(true);
    setError(false);
    try {
      setState(await enablePush(userId, true));
      succeed();
    } catch {
      fail();
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.box}>
      <Feather name="bell" size={18} color={colors.primary} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 8 }}>
        <Text style={styles.title}>Aktifkan notifikasi</Text>
        <Text style={styles.text}>
          {state === 'off'
            ? 'Dapatkan pengingat absen dan kabar pengajuan walau aplikasi ditutup.'
            : 'Di iPhone: buka menu Bagikan, pilih "Tambah ke Layar Utama", lalu buka PresensiPro dari sana.'}
        </Text>
        {error && <Text style={[styles.text, { color: colors.danger }]}>Gagal mengaktifkan. Periksa koneksi lalu coba lagi.</Text>}
        {state === 'off' && (
          <TouchableOpacity style={[styles.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={enable} accessibilityRole="button">
            <Text style={styles.btnText}>{busy ? 'Memproses...' : 'Aktifkan'}</Text>
          </TouchableOpacity>
        )}
      </View>
      <TouchableOpacity onPress={dismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel="Tutup ajakan notifikasi">
        <Feather name="x" size={18} color={colors.muted} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  box: { flexDirection: 'row', gap: 10, padding: 14, marginBottom: 14, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.primaryBorder, backgroundColor: colors.primarySoft },
  title: { fontSize: fontSize.sm, fontWeight: '800', color: colors.ink },
  text: { fontSize: fontSize.xs, color: colors.ink, lineHeight: 18 },
  btn: { alignSelf: 'flex-start', backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 18 },
  btnText: { color: '#FFFFFF', fontSize: fontSize.sm, fontWeight: '700' },
});
