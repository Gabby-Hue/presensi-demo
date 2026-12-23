// Panduan langkah awal admin PT baru. Hilang sendiri setelah semua langkah selesai.
import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Text } from '../ui/Text';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { AttendanceService } from '../../services/attendanceService';
import { OfficeSettings, UserProfile } from '../../types/attendance';
import { select } from '../../services/feedbackService';
import { SetupKey, setupDone } from '../../utils/setup';
import { colors, fontSize, radius, spacing } from '../../theme';

type SetupTab = 'geofence' | 'departments' | 'employees';

const STEPS: Array<{ key: SetupKey; title: string; how: string[]; tab: SetupTab; button: string }> = [
  {
    key: 'office',
    title: 'Isi lokasi kantor',
    how: [
      'Cari alamat kantor atau ketuk titiknya di peta.',
      'Isi jarak absen. Karyawan hanya bisa absen di kantor dalam jarak itu.',
      'Isi jam masuk, batas telat, dan jam pulang, lalu simpan.',
    ],
    tab: 'geofence',
    button: 'Isi lokasi kantor',
  },
  {
    key: 'department',
    title: 'Buat departemen',
    how: ['HR, Engineering, dan Sales sudah disiapkan sebagai awal.', 'Ganti nama, hapus, atau tambah sesuai bagian di kantor Anda.'],
    tab: 'departments',
    button: 'Atur departemen',
  },
  {
    key: 'employee',
    title: 'Tambah karyawan',
    how: [
      'Isi nama, departemen, email, dan kata sandi. Banyak karyawan bisa ditambahkan sekaligus.',
      'Berikan email dan kata sandinya ke karyawan. Itu yang dipakai untuk masuk.',
      'Jatah cuti otomatis 12 hari setahun. Ubah di menu Karyawan.',
      'Untuk mencoba dulu, buat satu akun karyawan untuk Anda sendiri.',
    ],
    tab: 'employees',
    button: 'Tambah karyawan',
  },
  {
    key: 'attendance',
    title: 'Coba absen',
    how: [
      Platform.OS === 'web' && typeof window !== 'undefined' && !process.env.EXPO_PUBLIC_SANDBOX
        ? `Di HP, buka ${window.location.origin} lalu masuk dengan akun karyawan tadi.`
        : 'Di HP, masuk dengan akun karyawan tadi.',
      'Izinkan lokasi dan kamera, lalu ketuk Absen masuk.',
      'Absennya muncul di halaman Hari ini. Panduan ini hilang setelah absen pertama masuk.',
    ],
    tab: 'employees',
    button: 'Lihat akun karyawan',
  },
];

/** null: belum dimuat, gagal dimuat, atau bukan admin PT. */
export function useSetup(enabled: boolean, companyId: string | null | undefined, users: UserProfile[], offices: OfficeSettings[]) {
  const [facts, setFacts] = useState<{ department: boolean; attendance: boolean } | null>(null);
  const settled = !!facts?.department && facts.attendance;
  useEffect(() => {
    // `users` dimuat ulang berkala, jadi langkah tercentang tanpa menyegarkan halaman
    if (!enabled || !companyId || settled) return;
    let live = true;
    AttendanceService.getSetupFacts(companyId).then((f) => live && f && setFacts(f));
    return () => {
      live = false;
    };
  }, [enabled, companyId, users, settled]);
  return facts && enabled ? setupDone(facts, users, offices) : null;
}

export const SetupGuide: React.FC<{ done: Record<SetupKey, boolean>; onOpen: (tab: SetupTab) => void }> = ({ done, onOpen }) => {
  const [picked, setPicked] = useState<SetupKey | null>(null);
  const next = STEPS.find((s) => !done[s.key])?.key;
  const open = picked ?? next;
  return (
    <Card title="Langkah awal" subtitle={`${STEPS.filter((s) => done[s.key]).length} dari ${STEPS.length} langkah selesai. Ketuk langkahnya untuk melihat caranya.`}>
      {STEPS.map((s, i) => {
        const on = s.key === open;
        return (
          <View key={s.key} style={styles.step}>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                select();
                setPicked(s.key);
              }}
              style={styles.head}
              accessibilityRole="button"
              accessibilityState={{ expanded: on }}
            >
              <View style={[styles.mark, done[s.key] ? styles.markDone : s.key === next && styles.markNext]}>
                {done[s.key] ? (
                  <Feather name="check" size={16} color={colors.surface} />
                ) : (
                  <Text style={[styles.number, s.key === next && { color: colors.primaryDark }]}>{i + 1}</Text>
                )}
              </View>
              <Text style={styles.title}>{s.title}</Text>
              {done[s.key] && <Text style={styles.done}>Sudah</Text>}
            </TouchableOpacity>
            {on && (
              <View style={styles.body}>
                {s.how.map((line) => (
                  <Text key={line} style={styles.line}>{line}</Text>
                ))}
                <Button
                  title={s.button}
                  variant={s.key === next ? 'primary' : 'outline'}
                  fullWidth={false}
                  onPress={() => onOpen(s.tab)}
                  style={styles.button}
                />
              </View>
            )}
          </View>
        );
      })}
    </Card>
  );
};

const styles = StyleSheet.create({
  step: { borderTopWidth: 1, borderTopColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 },
  mark: { width: 28, height: 28, borderRadius: radius.full, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  markNext: { borderColor: colors.primary },
  markDone: { borderColor: colors.successInk, backgroundColor: colors.successInk },
  number: { fontSize: fontSize.xs, fontWeight: '700', color: colors.muted },
  title: { flex: 1, fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  done: { fontSize: fontSize.sm, fontWeight: '500', color: colors.successInk },
  body: { paddingLeft: 28 + spacing.md, paddingBottom: spacing.lg, gap: spacing.sm },
  line: { fontSize: fontSize.sm, lineHeight: 22, color: colors.ink },
  button: { alignSelf: 'flex-start', marginTop: spacing.xs },
});
