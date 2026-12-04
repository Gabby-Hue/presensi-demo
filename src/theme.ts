// Token tampilan PresensiPro. Aturan pemakaiannya ada di DESIGN.md.

import { Platform } from 'react-native';

export const colors = {
  // Neutral Canvas & Surfaces (Shadcn Slate)
  background: '#F8FAFC', // Slate-50: Bersih, sejuk, tenang
  surface: '#FFFFFF', // Solid pure white
  surfaceSoft: '#F1F5F9', // Slate-100: Kontras lembut
  surfaceMuted: '#E2E8F0', // Slate-200: Garis pemisah halus

  // Typography & Inks
  ink: '#0F172A', // Slate-900: Teks tajam natural berbobot
  muted: '#64748B', // Slate-500: Label & teks sekunder
  faint: '#94A3B8', // Slate-400: Placeholder / batas pasif

  // Structural Hairline Borders (Crisp & Subtle)
  border: '#E2E8F0', // Slate-200: Garis batas standar shadcn
  borderMuted: '#F1F5F9', // Slate-100: Garis pemisah internal
  borderStrong: '#CBD5E1', // Slate-300: Garis tombol / input aktif
  borderDark: '#0284C7',

  // Sesi Absensi & Aksen Utama — Biru Cerah Segar & Oranye Hangat Hidup
  primary: '#0066FF', // Vibrant Royal Blue: Cerah, Modern & Tajam (Tidak Pudar)
  primaryDark: '#0052CC', // Deep Bright Blue
  primarySoft: '#EBF3FF', // Soft Clean Sky Blue
  primaryBorder: '#99C2FF', // Clear Bright Blue Border

  secondary: '#FF6B00', // Vibrant Sunset Tangerine: Hangat, Segar & Hidup (Bukan kusam/cokelat)
  secondaryDark: '#E05A00', // Vibrant Deep Orange
  secondarySoft: '#FFF0E5', // Soft Warm Peach
  secondaryBorder: '#FFBD8A', // Clear Orange Border

  // Semantik Sesi Absensi
  masuk: '#16A34A', // Fresh Emerald Green
  masukSoft: '#DCFCE7', // Mint Highlight
  masukBorder: '#86EFAC',

  pulang: '#FF6B00', // Vibrant Sunset Orange
  pulangSoft: '#FFF0E5',
  pulangBorder: '#FFBD8A',

  izin: '#DC2626', // Red-600
  izinSoft: '#FEE2E2', // Red-100
  izinBorder: '#FECACA', // Red-200

  // Status Alerts
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
  dangerInk: '#991B1B',
  success: '#16A34A',
  successSoft: '#DCFCE7',
  successInk: '#15803D',
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  warningInk: '#B45309',
} as const;

// Dirancang Braille Institute agar huruf mirip (I l 1, O 0) mudah dibedakan.
// Web: @font-face di public/index.html. Android/iOS: plugin expo-font di app.json (butuh build baru).
export const fontFamily = 'Atkinson Hyperlegible Next';

// Warna kelompok (PT, departemen) di grafik, dipakai berurutan. Sudah diuji untuk buta warna; jangan ditukar urutannya.
export const chartColors = ['#0066FF', '#D97706', '#7C3AED', '#0D9488', '#DC2626'] as const;

// Pilihan warna shift: latar kotak hari dengan teks ink. Kuncinya di utils/shifts.ts. Merah muda dipakai untuk libur.
export const shiftColors = {
  biru: '#99C2FF',
  kuning: '#FDE047',
  oranye: '#FFB27A',
  hijau: '#86EFAC',
  ungu: '#D8B4FE',
  toska: '#5ED5D5',
  cokelat: '#C9A985',
  abu: '#A3B1C4',
} as const;

export const fontSize = {
  xs: 13, // batas terkecil
  sm: 15,
  md: 17,
  lg: 20,
  xl: 24,
  xxl: 28,
  display: 64, // jam di beranda
} as const;

export const spacing = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 22,
  xxl: 28,
} as const;

export const radius = {
  xs: 4,
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  full: 9999,
} as const;

export const touch = {
  buttonMinHeight: 52,
  inputMinHeight: 52,
} as const;

// Permukaan datar; bayangan hanya untuk yang melayang di atas halaman (dialog, sheet).
export const neoShadow = {
  sm: {},
  md: {},
  lg: Platform.select({
    ios: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 12,
    },
    android: { elevation: 4 },
    web: { boxShadow: '0 4px 16px rgba(15, 23, 42, 0.08)' },
    default: {},
  }),
  none: Platform.select({
    ios: {
      shadowColor: 'transparent',
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0,
      shadowRadius: 0,
    },
    android: { elevation: 0 },
    web: { boxShadow: 'none' },
    default: {},
  }),
} as const;

export const session = {
  masuk: { main: colors.masuk, soft: colors.masukSoft, border: colors.masukBorder },
  pulang: { main: colors.pulang, soft: colors.pulangSoft, border: colors.pulangBorder },
  izin: { main: colors.izin, soft: colors.izinSoft, border: colors.izinBorder },
} as const;
