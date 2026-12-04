// Satu-satunya wadah isi. Jangan menaruh Card atau kotak bertepi lain di dalamnya.
import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Text } from './Text';
import { colors, fontSize, radius, spacing } from '../../theme';

interface CardProps {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  /** Tidak digambar lagi; dipertahankan agar pemanggil lama tetap jalan. */
  icon?: keyof typeof Feather.glyphMap;
  style?: ViewStyle;
}

export const Card: React.FC<CardProps> = ({ children, title, subtitle, action, style }) => (
  <View style={[styles.card, style]}>
    {(title || action) && (
      <View style={styles.header}>
        <View style={styles.titleWrap}>
          {title && <Text style={styles.title} accessibilityRole="header">{title}</Text>}
          {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
        </View>
        {action && <View style={styles.actionWrap}>{action}</View>}
      </View>
    )}
    {children}
  </View>
);

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  titleWrap: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 },
  actionWrap: { flexShrink: 1, minWidth: 0, maxWidth: '100%' },
  title: { fontSize: fontSize.lg, fontWeight: '600', color: colors.ink },
  subtitle: { fontSize: fontSize.sm, color: colors.muted, marginTop: 4, lineHeight: 22, maxWidth: 620 },
});
