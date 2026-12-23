// Navigasi karyawan, Profil selalu lingkaran di tengah. HP: bar bawah. Laptop: bar atas.
import { brandOf } from '../../utils/brand';
import React from 'react';
import { Image, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { Avatar } from './Avatar';
import { Text } from './Text';
import { select } from '../../services/feedbackService';
import { colors, fontSize, spacing } from '../../theme';
import { t } from '../../i18n';

export type UserTabKey = 'presensi' | 'kegiatan' | 'profil' | 'kalender' | 'izin';

const TABS: Array<{ key: UserTabKey; label: string; icon: keyof typeof Feather.glyphMap }> = [
  { key: 'presensi', label: 'Presensi', icon: 'home' },
  { key: 'kegiatan', label: 'Kegiatan', icon: 'list' },
  { key: 'profil', label: 'Profil', icon: 'user' },
  { key: 'kalender', label: 'Kalender', icon: 'calendar' },
  { key: 'izin', label: 'Pengajuan', icon: 'file-text' },
];

interface BottomNavBarProps {
  activeTab: UserTabKey;
  onTabChange: (tab: UserTabKey) => void;
  userName: string;
  userAvatarUrl?: string | null;
  brand?: { companyLogoUrl?: string; companyName?: string };
  isProfileOpen?: boolean;
  onProfilePress?: () => void;
  /** Bar atas untuk layar lebar. */
  wide?: boolean;
  /** Isi sebelah kanan bar atas. */
  children?: React.ReactNode;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  activeTab,
  onTabChange,
  userName,
  userAvatarUrl,
  brand: brandUser,
  isProfileOpen = false,
  onProfilePress,
  wide,
  children,
}) => {
  const insets = useSafeAreaInsets();
  const brand = brandOf(brandUser);

  const handlePress = (key: UserTabKey) => {
    void select();
    if (key === 'profil' && onProfilePress) onProfilePress();
    else if (key !== activeTab || isProfileOpen) onTabChange(key);
  };

  const tabs = TABS.map((tab) => {
    const isProfile = tab.key === 'profil';
    const active = isProfile ? isProfileOpen || activeTab === 'profil' : tab.key === activeTab && !isProfileOpen;
    const color = active ? colors.primary : colors.muted;
    return (
      <TouchableOpacity
        key={tab.key}
        activeOpacity={0.7}
        onPress={() => handlePress(tab.key)}
        style={wide ? [styles.topTab, isProfile && styles.topProfile, active && !isProfile && styles.topTabOn] : styles.tab}
        accessibilityRole="tab"
        accessibilityLabel={t(tab.label)}
        accessibilityState={{ selected: active }}
      >
        {isProfile ? (
          <View style={[styles.ring, !wide && styles.ringRaised, active && { borderColor: colors.primary }]}>
            <Avatar name={userName} url={userAvatarUrl} size={wide ? 44 : 50} />
          </View>
        ) : (
          <Feather name={tab.icon} size={wide ? 18 : 22} color={color} />
        )}
        {!(wide && isProfile) && (
          <Text style={[styles.label, wide && { fontSize: fontSize.sm }, { color }, active && styles.labelActive]} numberOfLines={1}>
            {tab.label}
          </Text>
        )}
      </TouchableOpacity>
    );
  });

  if (wide) {
    return (
      <View style={styles.top}>
        <View style={styles.topInner}>
          <View style={styles.side}>
            <Image source={brand.source} style={styles.logo} resizeMode="contain" />
            <Text style={styles.brand} numberOfLines={1}>{brand.name}</Text>
          </View>
          <View style={styles.topTabs} accessibilityRole="tablist">{tabs}</View>
          <View style={[styles.side, { justifyContent: 'flex-end' }]}>{children}</View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 6) }]} accessibilityRole="tablist">
      {tabs}
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  tab: { flex: 1, maxWidth: 130, height: 62, alignItems: 'center', justifyContent: 'flex-end', gap: 4, paddingBottom: 8 },
  ring: { padding: 2, borderRadius: 999, borderWidth: 2, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  ringRaised: { marginTop: -28 },
  label: { fontSize: fontSize.xs, fontWeight: '500' },
  labelActive: { fontWeight: '700' },

  top: { zIndex: 5, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border, paddingHorizontal: 32 },
  topInner: { width: '100%', maxWidth: 1116, alignSelf: 'center', height: 72, flexDirection: 'row', alignItems: 'center' },
  side: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  logo: { width: 32, height: 32 },
  brand: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  topTabs: { flexDirection: 'row', alignItems: 'center', height: 72 },
  // Lebar sama di kiri dan kanan, jadi lingkaran Profil tepat di tengah layar
  topTab: {
    width: 122,
    height: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderTopWidth: 3,
    borderTopColor: 'transparent',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  topTabOn: { borderBottomColor: colors.primary },
  topProfile: { width: 84 },
});
