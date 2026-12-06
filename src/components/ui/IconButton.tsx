// Tindakan ikon di baris daftar. Labelnya dibacakan pembaca layar dan muncul saat kursor diam di atasnya.
import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, radius } from '../../theme';
import { t } from '../../i18n';

interface Props {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  onPress?: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export const IconButton: React.FC<Props> = ({ icon, label, onPress, danger, disabled }) => (
  <TouchableOpacity
    ref={(el: View | null) => {
      (el as unknown as HTMLElement | null)?.setAttribute?.('title', label);
    }}
    style={styles.btn}
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    accessibilityLabel={t(label)}
  >
    <Feather name={icon} size={20} color={disabled ? colors.faint : danger ? colors.dangerInk : colors.primaryDark} />
  </TouchableOpacity>
);

const styles = StyleSheet.create({ btn: { borderRadius: radius.md, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' } });
