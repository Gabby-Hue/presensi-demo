// Foto orang; tanpa foto tampil huruf pertama namanya di lingkaran netral.
import React from 'react';
import { Image, View } from 'react-native';
import { Text } from './Text';
import { resolveMediaUrl } from '../../lib/api';
import { getInitials } from '../../utils/dates';
import { colors } from '../../theme';

export const Avatar: React.FC<{ name?: string; url?: string | null; size?: number }> = ({ name, url, size = 40 }) => {
  const shape = { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surfaceMuted };
  if (url) return <Image source={{ uri: resolveMediaUrl(url) || url }} style={shape} />;
  return (
    <View style={[shape, { alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={{ fontSize: Math.max(13, Math.round(size * 0.42)), fontWeight: '600', color: colors.ink }}>{getInitials(name)[0]}</Text>
    </View>
  );
};
