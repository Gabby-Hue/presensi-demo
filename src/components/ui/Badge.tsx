// Status sebagai kata berwarna. Sengaja tanpa kotak, lihat DESIGN.md.
import React from 'react';
import { StyleSheet } from 'react-native';
import { Text } from './Text';
import { colors, fontSize } from '../../theme';

interface BadgeProps {
  type: 'luring' | 'daring' | 'izin_sakit' | 'hadir' | 'izin' | 'sakit' | 'belum_absen' | 'menunggu' | 'ditolak' | 'lembur' | 'telat';
  label?: string;
  size?: 'sm' | 'md';
}

const STATUS: Record<BadgeProps['type'], { color: string; label: string }> = {
  luring: { color: colors.successInk, label: 'Di kantor' },
  hadir: { color: colors.successInk, label: 'Di kantor' },
  daring: { color: colors.primaryDark, label: 'Di luar' },
  lembur: { color: colors.warningInk, label: 'Lembur' },
  telat: { color: colors.warningInk, label: 'Izin telat' },
  izin_sakit: { color: colors.dangerInk, label: 'Izin' },
  izin: { color: colors.dangerInk, label: 'Izin' },
  sakit: { color: colors.dangerInk, label: 'Sakit' },
  menunggu: { color: colors.warningInk, label: 'Menunggu' },
  ditolak: { color: colors.muted, label: 'Ditolak' },
  belum_absen: { color: colors.muted, label: 'Belum absen' },
};

export const Badge: React.FC<BadgeProps> = ({ type, label, size = 'md' }) => (
  <Text style={[styles.text, size === 'md' && styles.md, { color: STATUS[type].color }]}>{label || STATUS[type].label}</Text>
);

const styles = StyleSheet.create({
  text: { fontSize: fontSize.xs, fontWeight: '600' },
  md: { fontSize: fontSize.sm },
});
