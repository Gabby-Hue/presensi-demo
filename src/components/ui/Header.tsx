// Bar atas admin di HP.
import React from 'react';
import { Image, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from './Text';
import { UserProfile } from '../../types/attendance';
import { colors, fontSize, spacing } from '../../theme';
import { Avatar } from './Avatar';
import { t } from '../../i18n';
import { brandOf } from '../../utils/brand';

interface HeaderProps {
  user: UserProfile;
  onPressProfile?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ user, onPressProfile }) => (
  <View style={styles.container}>
    <Image source={brandOf(user).source} style={styles.logo} resizeMode="contain" />
    <Text style={styles.appName} numberOfLines={1}>{brandOf(user).name}</Text>
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPressProfile}
      disabled={!onPressProfile}
      style={styles.userBtn}
      accessibilityRole="button"
      accessibilityLabel={t('Buka profil')}
    >
      <Avatar name={user.fullName} url={user.avatarUrl} size={36} />
    </TouchableOpacity>
  </View>
);

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  logo: { width: 32, height: 32, marginRight: spacing.xs },
  appName: { flex: 1, fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  userBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
