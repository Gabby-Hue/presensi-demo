import React from 'react';
import { Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius } from '../../theme';
import { select } from '../../services/feedbackService';
import { todayWIB } from '../../utils/dates';
import { monthLabel } from '../../utils/payroll';
import { Period, PeriodMode, addMonths, isDate, isPeriodValid, periodAt, shortDate, weeksOf } from '../../utils/period';

const MODES: { key: PeriodMode; label: string }[] = [
  { key: 'day', label: 'Harian' },
  { key: 'week', label: 'Mingguan' },
  { key: 'month', label: 'Bulanan' },
  { key: 'range', label: 'Pilih tanggal' },
  { key: 'all', label: 'Semua' },
];

const DateField: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <View style={{ flex: 1, minWidth: 130 }}>
    <Text style={styles.label}>{label}</Text>
    {Platform.OS === 'web' ? (
      // Pemilih tanggal bawaan browser
      React.createElement('input', {
        type: 'date', value, 'aria-label': label,
        onChange: (e: any) => onChange(e.target.value),
        style: { ...StyleSheet.flatten(styles.input), borderStyle: 'solid', padding: 10, fontFamily: 'system-ui, sans-serif', width: '100%', boxSizing: 'border-box' },
      })
    ) : (
      <TextInput style={styles.input} value={value} onChangeText={onChange} placeholder="TTTT-BB-HH" maxLength={10}
        placeholderTextColor={colors.faint} keyboardType="numbers-and-punctuation" accessibilityLabel={label} />
    )}
  </View>
);

/** Pemilih periode laporan: hari, minggu ke berapa, bulan, atau dari tanggal sampai tanggal. */
export const PeriodPicker: React.FC<{ value: Period; onChange: (p: Period) => void }> = ({ value, onChange }) => {
  const today = todayWIB();
  const anchor = value.mode !== 'all' && isDate(value.start) ? value.start : today;
  const ym = anchor.slice(0, 7);

  const moveMonth = (n: number) => {
    select();
    const next = addMonths(ym, n);
    onChange(periodAt(value.mode, next === today.slice(0, 7) ? today : next + '-01'));
  };

  return (
    <View style={{ gap: 10 }}>
      <View style={styles.wrap}>
        {MODES.map((m) => {
          const on = m.key === value.mode;
          return (
            <TouchableOpacity key={m.key} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}
              onPress={() => { select(); onChange(m.key === 'range' && isPeriodValid(value) && value.mode !== 'all' ? { ...value, mode: 'range' } : periodAt(m.key, anchor)); }}>
              <Text style={[styles.chipText, on && { color: '#FFFFFF' }]}>{m.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {(value.mode === 'week' || value.mode === 'month') && (
        <View style={styles.nav}>
          <TouchableOpacity style={styles.navBtn} onPress={() => moveMonth(-1)} accessibilityRole="button" accessibilityLabel="Bulan sebelumnya">
            <Feather name="chevron-left" size={18} color={colors.ink} />
          </TouchableOpacity>
          <Text style={styles.month}>{monthLabel(ym)}</Text>
          <TouchableOpacity style={styles.navBtn} onPress={() => moveMonth(1)} accessibilityRole="button" accessibilityLabel="Bulan berikutnya">
            <Feather name="chevron-right" size={18} color={colors.ink} />
          </TouchableOpacity>
        </View>
      )}

      {value.mode === 'week' && (
        <View style={styles.wrap}>
          {weeksOf(ym).map((w, i) => {
            const on = w.start === value.start;
            return (
              <TouchableOpacity key={w.start} style={[styles.week, on && styles.chipOn]} onPress={() => { select(); onChange({ mode: 'week', ...w }); }}
                accessibilityRole="button" accessibilityState={{ selected: on }}>
                <Text style={[styles.chipText, on && { color: '#FFFFFF' }]}>Minggu ke-{i + 1}</Text>
                <Text style={[styles.weekDate, on && { color: '#FFFFFF' }]}>{w.start === w.end ? '' : Number(w.start.slice(8)) + ' - '}{shortDate(w.end).slice(0, -5)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {value.mode === 'day' && <DateField label="Tanggal" value={value.start} onChange={(v) => onChange({ mode: 'day', start: v, end: v })} />}

      {value.mode === 'range' && (
        <View style={styles.wrap}>
          <DateField label="Dari tanggal" value={value.start} onChange={(start) => onChange({ ...value, start })} />
          <DateField label="Sampai tanggal" value={value.end} onChange={(end) => onChange({ ...value, end })} />
        </View>
      )}
      {!isPeriodValid(value) && (
        <Text style={styles.error}>{isDate(value.start) && isDate(value.end) ? 'Tanggal awal harus sebelum tanggal akhir.' : 'Isi tanggalnya dulu.'}</Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingVertical: 9, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: fontSize.xs, fontWeight: '700', color: colors.ink },
  week: { flexGrow: 1, flexBasis: '30%', paddingVertical: 8, paddingHorizontal: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  weekDate: { fontSize: fontSize.xs, color: colors.muted, marginTop: 1 },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  month: { fontSize: fontSize.sm, fontWeight: '800', color: colors.ink },
  label: { fontSize: fontSize.xs, fontWeight: '700', color: colors.muted, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 10, fontSize: fontSize.sm, color: colors.ink, backgroundColor: '#FFFFFF' },
  error: { fontSize: fontSize.xs, fontWeight: '600', color: colors.danger },
});
