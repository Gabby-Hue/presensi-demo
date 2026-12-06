// Garis hari kerja: jam masuk sampai jam pulang, dengan cap presensi di atasnya.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { colors, fontSize } from '../../theme';
import { railPos } from '../../utils/rail';
import { t } from '../../i18n';

interface Props {
  start: string; // HH:mm
  end: string;
  /** Jam sekarang; garis terisi sampai sini selama belum pulang. */
  now?: string;
  clockIn?: string;
  clockOut?: string;
  /** Di atas blok biru. */
  onPrimary?: boolean;
  /** Tanpa tulisan jam di bawah garis (dipakai di baris daftar). */
  compact?: boolean;
}

const pct = (n: number) => `${Math.round(n * 1000) / 10}%` as `${number}%`;

export const DayRail: React.FC<Props> = ({ start, end, now, clockIn, clockOut, onPrimary, compact }) => {
  const track = onPrimary ? colors.primaryDark : colors.surfaceMuted;
  const fill = onPrimary ? colors.surface : colors.primary;
  const ground = onPrimary ? colors.primary : colors.surface;
  const from = clockIn ? railPos(clockIn, start, end) : null;
  const until = clockOut ? railPos(clockOut, start, end) : now ? railPos(now, start, end) : null;
  const label = onPrimary ? colors.surface : colors.muted;

  return (
    <View
      accessible
      accessibilityLabel={t(`Jam kerja ${start} sampai ${end}. ${clockIn ? `Masuk ${clockIn}.` : 'Belum masuk.'} ${clockOut ? `Pulang ${clockOut}.` : ''}`)}
    >
      <View style={styles.lane}>
        <View style={[styles.track, { backgroundColor: track }]} />
        {from !== null && until !== null && until > from && (
          <View style={[styles.track, { left: pct(from), right: pct(1 - until), backgroundColor: fill }]} />
        )}
        {from !== null && (
          <View style={[styles.stamp, { left: pct(from), backgroundColor: colors.masuk, borderColor: ground }]} />
        )}
        {clockOut && until !== null && (
          <View style={[styles.stamp, { left: pct(until), backgroundColor: colors.pulang, borderColor: ground }]} />
        )}
        {!clockOut && now && until !== null && !compact && (
          <View style={[styles.now, { left: pct(until), backgroundColor: fill }]} />
        )}
      </View>
      {!compact && (
        <View style={styles.labels}>
          <Text style={[styles.label, { color: label }]}>{start}</Text>
          <Text style={[styles.label, { color: label }]}>{end}</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  lane: { height: 24, justifyContent: 'center', marginHorizontal: 9 },
  track: { position: 'absolute', left: 0, right: 0, height: 6, borderRadius: 3 },
  stamp: { position: 'absolute', width: 18, height: 18, borderRadius: 9, borderWidth: 3, marginLeft: -9 },
  now: { position: 'absolute', width: 3, height: 22, borderRadius: 2, marginLeft: -1.5 },
  labels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  label: { fontSize: fontSize.sm, fontVariant: ['tabular-nums'] },
});
