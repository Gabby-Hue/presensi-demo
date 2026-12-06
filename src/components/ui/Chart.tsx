// Bentuk grafik tanpa pustaka tambahan: lingkaran, batang bertumpuk, batang mendatar.
import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from './Text';
import { colors, fontSize, radius, spacing } from '../../theme';
import { select } from '../../services/feedbackService';
import { t } from '../../i18n';

export interface Part {
  key: string;
  label: string;
  value: number;
  color: string;
}

/** Pilihan sebaris; membungkus ke baris baru kalau layar sempit. */
export function Choices<T extends string | number>({ label, options, value, onChange }: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string; icon?: React.ReactNode }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={t(label)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <TouchableOpacity
            key={o.value}
            onPress={() => {
              select();
              onChange(o.value);
            }}
            style={[styles.choice, on && styles.choiceOn]}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
          >
            {o.icon}
            <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// Setengah lingkaran diputar di balik jendela setengah kanan, jadi satu irisan paling besar 180 derajat.
const Slice: React.FC<{ size: number; from: number; sweep: number; color: string }> = ({ size, from, sweep, color }) => (
  <View style={[styles.fill, { transform: [{ rotate: `${from}deg` }] }]}>
    <View style={{ position: 'absolute', left: size / 2, width: size / 2, height: size, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', left: -size / 2, width: size, height: size, transform: [{ rotate: `${sweep}deg` }] }}>
        <View style={{ width: size / 2, height: size, borderTopLeftRadius: size / 2, borderBottomLeftRadius: size / 2, backgroundColor: color }} />
      </View>
    </View>
  </View>
);

export const Donut: React.FC<{ parts: Part[]; unit: string; size?: number }> = ({ parts, unit, size = 220 }) => {
  const total = parts.reduce((n, p) => n + p.value, 0);
  if (!total) return <Text style={styles.empty}>Belum ada data untuk pilihan ini.</Text>;
  let at = 0;
  const slices = parts
    .filter((p) => p.value > 0)
    .map((p) => {
      const from = at;
      const sweep = (p.value / total) * 360;
      at += sweep;
      return { ...p, from, sweep };
    });
  const hole = size * 0.6;
  return (
    <View style={styles.donutRow}>
      <View style={{ width: size, height: size }} accessible accessibilityRole="image" accessibilityLabel={t(parts.map((p) => `${p.label} ${p.value}`).join(', '))}>
        {slices.map((s) => (
          <React.Fragment key={s.key}>
            <Slice size={size} from={s.from} sweep={Math.min(180, s.sweep)} color={s.color} />
            {s.sweep > 180 && <Slice size={size} from={s.from + 179.5} sweep={s.sweep - 179.5} color={s.color} />}
          </React.Fragment>
        ))}
        {slices.length > 1 &&
          slices.map((s) => (
            <View key={s.key} style={[styles.fill, { alignItems: 'center', transform: [{ rotate: `${s.from}deg` }] }]}>
              <View style={{ width: 2, height: size / 2, backgroundColor: colors.surface }} />
            </View>
          ))}
        <View style={[styles.fill, styles.center]}>
          <View style={[styles.center, { width: hole, height: hole, borderRadius: hole / 2, backgroundColor: colors.surface }]}>
            <Text style={styles.total}>{total.toLocaleString('id-ID')}</Text>
            <Text style={styles.unit}>{unit}</Text>
          </View>
        </View>
      </View>
      <View style={styles.table}>
        {parts.map((p) => (
          <View key={p.key} style={styles.tableRow}>
            <View style={[styles.swatch, { backgroundColor: p.color }]} />
            <Text style={styles.tableLabel}>{p.label}</Text>
            <Text style={styles.tableValue}>{p.value.toLocaleString('id-ID')}</Text>
            <Text style={styles.tableShare}>{Math.round((p.value / total) * 100)}%</Text>
          </View>
        ))}
      </View>
    </View>
  );
};

const PLOT = 220;

export interface Column {
  key: string;
  /** Tulisan di bawah batang; kosong = dilewati. */
  tick: string;
  /** Nama lengkap untuk keterangan. */
  name: string;
  parts: Part[];
}

export const StackedColumns: React.FC<{ columns: Column[]; hint: string }> = ({ columns, hint }) => {
  const [picked, setPicked] = useState<string | null>(null);
  const sum = (c: Column) => c.parts.reduce((n, p) => n + p.value, 0);
  const max = Math.max(1, ...columns.map(sum));
  const text = (c: Column) => `${c.name}: ${c.parts.map((p) => `${p.value} ${p.label.toLowerCase()}`).join(', ')}.`;
  const current = columns.find((c) => c.key === picked);
  return (
    <View>
      <View style={styles.legend}>
        {columns[0]?.parts.map((p) => (
          <View key={p.key} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: p.color }]} />
            <Text style={styles.legendText}>{p.label}</Text>
          </View>
        ))}
      </View>
      <View style={styles.plot}>
        {columns.map((c) => (
          <TouchableOpacity
            key={c.key}
            activeOpacity={0.7}
            style={styles.col}
            onPress={() => setPicked(picked === c.key ? null : c.key)}
            accessibilityRole="button"
            accessibilityLabel={t(text(c))}
          >
            <View
              style={[
                styles.stack,
                { height: (sum(c) / max) * PLOT },
                columns.length <= 14 && { maxWidth: 56 },
                !!current && current.key !== c.key && { opacity: 0.35 },
              ]}
            >
              {[...c.parts].reverse().map((p) => (p.value ? <View key={p.key} style={{ flex: p.value, backgroundColor: p.color }} /> : null))}
            </View>
            <Text style={styles.tick}>{c.tick}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.hint} accessibilityLiveRegion="polite">{current ? text(current) : hint}</Text>
    </View>
  );
};

export const RankBars: React.FC<{ rows: Array<{ key: string; label: string; value: number; text: string }>; max?: number }> = ({ rows, max }) => {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <View>
      {rows.map((r) => (
        <View key={r.key} style={styles.rank}>
          <View style={styles.rankHead}>
            <Text style={styles.rankLabel} numberOfLines={1}>{r.label}</Text>
            <Text style={styles.rankValue}>{r.text}</Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.trackFill, { width: `${Math.min(100, (r.value / top) * 100)}%` }]} />
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  choices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  choice: { minHeight: 44, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  choiceOn: { backgroundColor: colors.primarySoft },
  choiceText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.muted },
  choiceTextOn: { color: colors.primaryDark, fontWeight: '600' },

  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: 4, marginBottom: spacing.lg },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendText: { fontSize: fontSize.sm, color: colors.ink },
  swatch: { width: 12, height: 12, borderRadius: 3 },

  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  center: { alignItems: 'center', justifyContent: 'center' },
  donutRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 56, rowGap: spacing.xl, paddingVertical: spacing.lg },
  total: { fontSize: fontSize.xxl, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  unit: { fontSize: fontSize.sm, color: colors.muted, textAlign: 'center' },
  table: { flexGrow: 1, flexBasis: 260, maxWidth: 440 },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, borderBottomWidth: 1, borderBottomColor: colors.border },
  tableLabel: { flex: 1, minWidth: 0, fontSize: fontSize.sm, color: colors.ink },
  tableValue: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  tableShare: { width: 48, textAlign: 'right', fontSize: fontSize.sm, color: colors.muted, fontVariant: ['tabular-nums'] },

  plot: { flexDirection: 'row', height: PLOT + 24, gap: 2 },
  col: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  stack: { width: '100%', maxWidth: 24, minHeight: 1, gap: 1, borderTopLeftRadius: 4, borderTopRightRadius: 4, overflow: 'hidden', backgroundColor: colors.surface },
  // Lebih lebar dari batang supaya angka tidak terpotong di HP
  tick: { minWidth: 28, height: 20, marginTop: 4, textAlign: 'center', fontSize: fontSize.xs, color: colors.muted, fontVariant: ['tabular-nums'] },
  hint: { minHeight: 44, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, marginTop: spacing.xs },
  empty: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, paddingVertical: spacing.lg },

  rank: { paddingVertical: spacing.sm, gap: 6 },
  rankHead: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  rankLabel: { flex: 1, minWidth: 0, fontSize: fontSize.sm, fontWeight: '500', color: colors.ink },
  rankValue: { fontSize: fontSize.sm, color: colors.ink, fontVariant: ['tabular-nums'] },
  track: { height: 12, borderRadius: 4, backgroundColor: colors.surfaceSoft, overflow: 'hidden' },
  trackFill: { height: '100%', borderRadius: 4, backgroundColor: colors.primary },
});
