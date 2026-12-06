// Satu kolom untuk memilih periode: pilihan cepat, atau ketuk tanggal awal lalu tanggal akhir di kalender.
import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Text } from './Text';
import { Button } from './Button';
import { Popover } from './Popover';
import { FieldTrigger } from './SelectDropdown';
import { colors, fontSize, radius, spacing } from '../../theme';
import { select } from '../../services/feedbackService';
import { todayWIB } from '../../utils/dates';
import { monthLabel } from '../../utils/payroll';
import { Period, addMonths, inPeriod, monthPeriod, periodLabel, periodPresets, samePeriod, shortDate, weekdayOf } from '../../utils/period';
import { t } from '../../i18n';

const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] // urutan sama dengan kalender presensi;

export const PeriodPicker: React.FC<{ value: Period; onChange: (p: Period) => void }> = ({ value, onChange }) => {
  const today = todayWIB();
  const anchor = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [ym, setYm] = useState(today.slice(0, 7));
  const [first, setFirst] = useState<string | null>(null); // tanggal awal sudah diketuk, menunggu tanggal akhir

  // Panel tetap terbuka supaya pilihannya terlihat; yang menutup hanya Selesai atau ketukan di luar
  const pick = (p: Period) => {
    select();
    setFirst(null);
    onChange(p);
  };
  const tapDay = (d: string) => {
    if (first) return pick(d < first ? { start: d, end: first } : { start: first, end: d });
    select();
    setFirst(d);
    onChange({ start: d, end: d });
  };
  const moveMonth = (n: number) => {
    select();
    setYm(addMonths(ym, n));
  };

  const month = monthPeriod(ym);
  const days = Array.from({ length: Number(month.end.slice(8)) }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);

  return (
    <View ref={anchor} collapsable={false}>
      <FieldTrigger
        text={periodLabel(value)}
        icon="calendar"
        open={open}
        accessibilityLabel={'Periode: ' + periodLabel(value)}
        onPress={() => {
          select();
          setFirst(null);
          setYm((value.all ? today : value.start).slice(0, 7));
          setOpen(true);
        }}
      />
      {open && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} minWidth={340} maxWidth={400}>
          <ScrollView contentContainerStyle={styles.panel}>
            <View style={styles.presets}>
              {periodPresets(today).map(({ label, period }) => {
                const on = !first && samePeriod(period, value);
                return (
                  <TouchableOpacity
                    key={label}
                    style={[styles.preset, on && styles.presetOn]}
                    onPress={() => {
                      pick(period);
                      setYm(period.start.slice(0, 7));
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.presetText, on && styles.presetTextOn]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.nav}>
              <TouchableOpacity style={styles.navBtn} onPress={() => moveMonth(-1)} accessibilityRole="button" accessibilityLabel={t('Bulan sebelumnya')}>
                <Feather name="chevron-left" size={18} color={colors.ink} />
              </TouchableOpacity>
              <Text style={styles.month} accessibilityLiveRegion="polite">{monthLabel(ym)}</Text>
              <TouchableOpacity style={styles.navBtn} onPress={() => moveMonth(1)} accessibilityRole="button" accessibilityLabel={t('Bulan berikutnya')}>
                <Feather name="chevron-right" size={18} color={colors.ink} />
              </TouchableOpacity>
            </View>

            <View style={styles.grid}>
              {DAYS.map((d) => <Text key={d} style={styles.weekday}>{d}</Text>)}
              {Array.from({ length: (weekdayOf(month.start) + 1) % 7 }, (_, i) => <View key={i} style={styles.cell} />)}
              {days.map((d) => {
                const inside = !value.all && inPeriod(value, d);
                const edge = inside && (d === value.start || d === value.end);
                return (
                  <TouchableOpacity
                    key={d}
                    onPress={() => tapDay(d)}
                    accessibilityRole="button"
                    accessibilityLabel={t(shortDate(d))}
                    accessibilityState={{ selected: inside }}
                    style={[
                      styles.cell,
                      inside && styles.inside,
                      edge && styles.edge,
                      inside && d === value.start && styles.roundLeft,
                      inside && d === value.end && styles.roundRight,
                    ]}
                  >
                    <Text style={[styles.day, d === today && styles.today, edge && { color: colors.surface }]}>{Number(d.slice(8))}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity style={styles.whole} onPress={() => pick(month)} accessibilityRole="button">
              <Text style={styles.link}>Pilih {monthLabel(ym)} penuh</Text>
            </TouchableOpacity>

            <View style={styles.footer}>
              <Text style={styles.hint} accessibilityLiveRegion="polite">
                {first ? 'Pilih tanggal akhir, atau Selesai untuk satu hari saja.' : periodLabel(value) + '. Ketuk tanggal untuk mengganti.'}
              </Text>
              <Button title="Selesai" fullWidth={false} onPress={() => setOpen(false)} />
            </View>
          </ScrollView>
        </Popover>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { padding: spacing.md },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  preset: { flexGrow: 1, flexBasis: '30%', minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong },
  presetOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  presetText: { fontSize: fontSize.xs, fontWeight: '500', color: colors.ink },
  presetTextOn: { color: colors.primaryDark, fontWeight: '600' },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md, marginBottom: spacing.xs },
  navBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md },
  month: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 2 },
  weekday: { width: '14.2857%', textAlign: 'center', fontSize: fontSize.xs, color: colors.muted, paddingVertical: 4 },
  cell: { width: '14.2857%', height: 44, alignItems: 'center', justifyContent: 'center' },
  inside: { backgroundColor: colors.primarySoft },
  edge: { backgroundColor: colors.primary },
  roundLeft: { borderTopLeftRadius: radius.md, borderBottomLeftRadius: radius.md },
  roundRight: { borderTopRightRadius: radius.md, borderBottomRightRadius: radius.md },
  day: { fontSize: fontSize.sm, color: colors.ink, fontVariant: ['tabular-nums'] },
  today: { fontWeight: '700', color: colors.primaryDark, textDecorationLine: 'underline' },
  whole: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  link: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  footer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  hint: { flex: 1, fontSize: fontSize.xs, lineHeight: 18, color: colors.muted },
});
