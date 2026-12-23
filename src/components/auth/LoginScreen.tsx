// Halaman masuk: jam yang sama dengan beranda, lalu dua isian.
import React, { useEffect, useState } from 'react';
import { Image, Linking, Platform, ScrollView, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { Text, TextInput } from '../ui/Text';
import { PasswordInput } from '../ui/PasswordInput';
import { AttendanceService } from '../../services/attendanceService';
import { UserProfile } from '../../types/attendance';
import { Button } from '../ui/Button';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { LANGS, setLang, useLang } from '../../i18n';
import { Choices } from '../ui/Chart';
import { Flag } from '../ui/Flag';
import { zoneName } from '../../utils/rail';
import { isSupabaseConfigured } from '../../lib/supabase';

interface LoginScreenProps {
  onLoginSuccess: (user?: UserProfile) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [now, setNow] = useState(new Date());
  const zone = zoneName();
  const lang = useLang();
  const isWide = useWindowDimensions().width >= 900;

  // Link khusus PT (?pt=kode): logo dan nomor admin PT itu. Diingat supaya tetap tampil setelah keluar.
  const [brand, setBrand] = useState<{ name: string; logoUrl?: string; adminPhone?: string } | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const slug = new URLSearchParams(window.location.search).get('pt') || window.localStorage.getItem('pt');
    if (!slug) return;
    AttendanceService.getCompanyBranding(slug).then((b) => {
      setBrand(b);
      if (b) window.localStorage.setItem('pt', slug);
    });
  }, []);
  const wa = brand?.adminPhone?.replace(/\D/g, '').replace(/^0/, '62');

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(timer);
  }, []);

  const handleLogin = async () => {
    setErrorMessage(null);

    if (!email.trim() || !password.trim()) {
      setErrorMessage('Isi email dan kata sandi dulu, lalu tekan Masuk.');
      return;
    }

    setLoading(true);
    const { user, error } = await AttendanceService.signInWithEmail(email, password);
    setLoading(false);

    if (user) {
      onLoginSuccess(user);
      return;
    }

    setErrorMessage(error || 'Gagal masuk. Periksa kembali email dan kata sandi.');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <ScrollView
        style={styles.page}
        contentContainerStyle={[styles.content, isWide && styles.contentWide]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.today, isWide && styles.todayWide]}>
          <View style={styles.brand}>
            <View style={styles.logoPlate}>
              <Image source={brand?.logoUrl ? { uri: brand.logoUrl } : require('../../../assets/logo-cakra.png')} style={styles.logo} resizeMode="contain" />
            </View>
            <Text style={styles.brandName}>{brand?.name || 'PresensiPro'}</Text>
          </View>
          <View>
            <Text style={[styles.clock, isWide && styles.clockWide]}>
              {String(now.getHours()).padStart(2, '0')}:{String(now.getMinutes()).padStart(2, '0')}
            </Text>
            <Text style={styles.date}>
              {now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{zone ? `, ${zone}` : ''}
            </Text>
          </View>
        </View>

        <View style={[styles.formSide, isWide && styles.formSideWide]}>
          <View style={styles.form}>
            <Text style={styles.title} accessibilityRole="header">Masuk untuk absen</Text>
            <Text style={styles.hint}>Pakai email dan kata sandi dari kantor.</Text>

            {!isSupabaseConfigured && (
              <Text style={[styles.notice, { backgroundColor: colors.warningSoft, color: colors.ink }]}>
                Koneksi Supabase belum diatur. Isi EXPO_PUBLIC_SUPABASE_URL dan EXPO_PUBLIC_SUPABASE_ANON_KEY di Environment Variables Vercel.
              </Text>
            )}

            {errorMessage && (
              <Text style={styles.notice} accessibilityRole="alert" accessibilityLiveRegion="polite">
                {errorMessage}
              </Text>
            )}

            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              accessibilityLabel="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              autoComplete="email"
              returnKeyType="next"
              onSubmitEditing={handleLogin}
            />

            <Text style={styles.label}>Kata sandi</Text>
            <PasswordInput
              style={{ fontSize: fontSize.md }}
              accessibilityLabel="Kata sandi"
              value={password}
              onChangeText={setPassword}
              autoComplete="password"
              returnKeyType="done"
              onSubmitEditing={handleLogin}
            />

            <Button title={lang === 'en' ? 'Log in' : 'Masuk'} loading={loading} onPress={handleLogin} style={styles.submit} />

            {wa ? (
              <Text style={styles.help}>
                Lupa kata sandi atau belum punya akun? Hubungi admin kantor di{' '}
                <Text style={styles.link} accessibilityRole="link" onPress={() => Linking.openURL('https://wa.me/' + wa)}>
                  {brand?.adminPhone}
                </Text>
                .
              </Text>
            ) : (
              <Text style={styles.help}>Lupa kata sandi atau belum punya akun? Hubungi admin kantor Anda.</Text>
            )}
            <View style={styles.lang}>
              <Choices label="Bahasa" options={LANGS.map((l) => ({ ...l, icon: <Flag lang={l.value} /> }))} value={lang} onChange={setLang} />
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primary },
  page: { flex: 1, backgroundColor: colors.surface },
  content: { flexGrow: 1 },
  contentWide: { flexDirection: 'row' },
  today: { backgroundColor: colors.primary, padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.xxl },
  todayWide: { flex: 5, padding: 56, justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoPlate: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  logo: { width: 32, height: 32 },
  brandName: { fontSize: fontSize.lg, fontWeight: '600', color: colors.surface },
  clock: { fontSize: fontSize.display, lineHeight: 72, fontWeight: '700', color: colors.surface, fontVariant: ['tabular-nums'] },
  clockWide: { fontSize: 168, lineHeight: 176, marginLeft: -8 },
  date: { fontSize: fontSize.lg, color: colors.surface },
  formSide: { padding: spacing.xl, paddingTop: spacing.xxl },
  formSideWide: { flex: 4, justifyContent: 'center', padding: 56 },
  form: { width: '100%', maxWidth: 400, alignSelf: 'center' },
  title: { fontSize: fontSize.xxl, fontWeight: '600', color: colors.ink },
  hint: { fontSize: fontSize.md, color: colors.muted, marginTop: 6, marginBottom: spacing.sm },
  notice: {
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.dangerInk,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.sm,
    overflow: 'hidden',
  },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginTop: spacing.lg, marginBottom: 8 },
  input: {
    minHeight: touch.inputMinHeight,
    fontSize: fontSize.md,
    color: colors.ink,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
  },
  submit: { marginTop: spacing.xl },
  lang: { marginTop: spacing.xl, flexDirection: 'row', justifyContent: 'center' },
  link: { color: colors.primary, fontWeight: '600', textDecorationLine: 'underline' },
  help: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, marginTop: spacing.lg },
});
