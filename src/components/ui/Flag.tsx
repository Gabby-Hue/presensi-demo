// Bendera kecil untuk pilihan bahasa. Digambar sendiri karena emoji bendera tidak tampil di Windows.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors } from '../../theme';
import type { Lang } from '../../i18n';

const W = 24;
const H = 16;
const RED = '#C8102E';
const BLUE = '#012169';
const WHITE = '#FFFFFF';

/** Garis lurus di tengah bendera, diputar untuk garis silang. */
const bar = (color: string, thick: number, deg: number) => (
  <View style={{ position: 'absolute', left: W / 2 - 16, top: (H - thick) / 2, width: 32, height: thick, backgroundColor: color, transform: [{ rotate: `${deg}deg` }] }} />
);

export const Flag: React.FC<{ lang: Lang }> = ({ lang }) => (
  <View style={styles.box} importantForAccessibility="no-hide-descendants" aria-hidden>
    {lang === 'id' ? (
      <View style={styles.red} />
    ) : (
      <View style={styles.blue}>
        {bar(WHITE, 3.5, 33.7)}
        {bar(WHITE, 3.5, -33.7)}
        {bar(RED, 1.2, 33.7)}
        {bar(RED, 1.2, -33.7)}
        {bar(WHITE, 5.5, 0)}
        {bar(WHITE, 5.5, 90)}
        {bar(RED, 3, 0)}
        {bar(RED, 3, 90)}
      </View>
    )}
    <View style={styles.edge} />
  </View>
);

const styles = StyleSheet.create({
  box: { width: W, height: H, borderRadius: 2, overflow: 'hidden', backgroundColor: WHITE },
  red: { height: H / 2, backgroundColor: '#CE1126' },
  blue: { width: W, height: H, backgroundColor: BLUE },
  // Tepi tipis supaya bagian putih bendera terlihat di latar putih
  edge: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 2, opacity: 0.7 },
});
