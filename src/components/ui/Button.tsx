// Tombol utama aplikasi.

import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  TouchableOpacityProps,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { Text } from './Text';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius, touch } from '../../theme';
import { tap } from '../../services/feedbackService';

interface ButtonProps extends TouchableOpacityProps {
  title: string;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger';
  icon?: keyof typeof Feather.glyphMap;
  loading?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  textColor?: string;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  variant = 'primary',
  icon,
  loading = false,
  fullWidth = true,
  disabled,
  style,
  textColor,
  ...props
}) => {
  const palette = {
    primary: { bg: colors.primary, text: colors.surface, border: colors.primary },
    secondary: { bg: colors.surfaceSoft, text: colors.ink, border: colors.border },
    outline: { bg: colors.surface, text: colors.ink, border: colors.borderStrong },
    danger: { bg: colors.danger, text: colors.surface, border: colors.danger },
  }[variant];

  const effectiveTextColor = textColor || (disabled ? colors.muted : palette.text);
  const iconColor = textColor || (disabled ? colors.muted : palette.text);

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      disabled={disabled || loading}
      style={[
        styles.button,
        {
          backgroundColor: disabled ? colors.surfaceSoft : palette.bg,
          borderColor: disabled ? colors.border : palette.border,
        },
        fullWidth && styles.fullWidth,
        style,
      ]}
      {...props}
      onPress={(e) => {
        tap();
        props.onPress?.(e);
      }}
    >
      {loading ? (
        <ActivityIndicator color={textColor || palette.text} size="small" />
      ) : (
        <>
          {icon && <Feather name={icon} size={18} color={iconColor} style={styles.icon} />}
          <Text style={[styles.text, { color: effectiveTextColor }]}>{title}</Text>
        </>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    borderWidth: 1,
    minHeight: touch.buttonMinHeight,
  },
  fullWidth: {
    width: '100%',
  },
  icon: {
    marginRight: 8,
  },
  text: {
    fontSize: fontSize.md,
    fontWeight: '600',
  },
});
