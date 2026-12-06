// Isi gaji tetap banyak karyawan sekaligus: samakan semua, lalu ubah yang berbeda.
import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { UserProfile } from '../../types/attendance';
import { BPJS, BPJS_KEYS, DEFAULT_BPJS, Salary, calcBpjs, rupiah } from '../../utils/payroll';
import { deptName } from '../../utils/staff';
import { Button } from '../ui/Button';
import { PercentInput } from '../ui/PercentInput';
import { Text, TextInput } from '../ui/Text';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { t } from '../../i18n';

interface Props {
  staff: UserProfile[];
  salaries: Record<string, Salary>;
  busy: boolean;
  error: string | null;
  onSave: (changed: Record<string, Salary>) => void;
  onCancel: () => void;
}

const bpjsText = (s: Salary) => calcBpjs(s).map((l) => l.label).join();
const EMPTY: Salary = { base: 0, allowance: 0 };

const Money: React.FC<{ label: string; value: number; onChange: (n: number) => void }> = ({ label, value, onChange }) => (
  <TextInput
    style={styles.input}
    keyboardType="number-pad"
    maxLength={18}
    accessibilityLabel={label}
    placeholder="0"
    placeholderTextColor={colors.muted}
    value={value ? rupiah(value) : ''}
    onChangeText={(t) => onChange(Number(t.replace(/\D/g, '')) || 0)}
  />
);

export const BulkSalary: React.FC<Props> = ({ staff, salaries, busy, error, onSave, onCancel }) => {
  const [same, setSame] = useState(EMPTY); // yang kosong tidak mengubah data karyawan
  const [edits, setEdits] = useState<Record<string, Salary>>({});
  const saved = (id: string) => salaries[id] || EMPTY;
  const now = (id: string) => edits[id] || saved(id);
  const unfilled = staff.filter((u) => !now(u.id).base);
  const fill = (list: UserProfile[]) => setEdits({ ...edits, ...Object.fromEntries(list.map((u) => [u.id, { ...now(u.id), ...(same.base && { base: same.base }), ...(same.allowance && { allowance: same.allowance }), ...(same.bpjs && { bpjs: same.bpjs }) }])) });
  const changed = Object.fromEntries(
    Object.entries(edits).filter(([id, s]) => s.base !== saved(id).base || s.allowance !== saved(id).allowance || bpjsText(s) !== bpjsText(saved(id)))
  );
  const count = Object.keys(changed).length;
  const hidden = Object.keys(changed).filter((id) => !staff.some((u) => u.id === id)).length;

  return (
    <View>
      <Text style={styles.title}>Samakan gaji {staff.length} karyawan</Text>
      <View style={styles.pair}>
        <View style={styles.cell}>
          <Text style={styles.label}>Gaji pokok</Text>
          <Money label="Gaji pokok untuk semua" value={same.base} onChange={(base) => setSame({ ...same, base })} />
        </View>
        <View style={styles.cell}>
          <Text style={styles.label}>Tunjangan tetap</Text>
          <Money label="Tunjangan untuk semua" value={same.allowance} onChange={(allowance) => setSame({ ...same, allowance })} />
        </View>
      </View>
      <TouchableOpacity style={styles.check} onPress={() => setSame(same.bpjs ? { base: same.base, allowance: same.allowance } : { ...same, bpjs: DEFAULT_BPJS })}
        accessibilityRole="checkbox" accessibilityState={{ checked: !!same.bpjs }} accessibilityLabel={t('Potong BPJS juga')}>
        <View style={[styles.box, !!same.bpjs && styles.boxOn]}>{same.bpjs && <Feather name="check" size={16} color={colors.surface} />}</View>
        <Text style={[styles.label, { marginBottom: 0 }]}>Potong BPJS juga</Text>
      </TouchableOpacity>
      {same.bpjs && BPJS_KEYS.map((k) => (
        <View key={k} style={styles.rate}>
          <Text style={[styles.sub, { flex: 1 }]}>{BPJS[k].name}</Text>
          <PercentInput label={'Persen ' + BPJS[k].name + ' untuk semua'} value={same.bpjs![k]!} onChange={(n) => setSame({ ...same, bpjs: { ...same.bpjs, [k]: n } })} />
        </View>
      ))}
      <Text style={styles.sub}>Isian yang dikosongkan tidak mengubah gaji karyawan.</Text>
      <View style={styles.actions}>
        {unfilled.length > 0 && unfilled.length < staff.length && (
          <Button title={`Isi ${unfilled.length} yang masih kosong`} variant="outline" fullWidth={false} disabled={!same.base} onPress={() => fill(unfilled)} />
        )}
        <Button title={`Isi ke ${staff.length} karyawan`} variant="outline" fullWidth={false} disabled={(!same.base && !same.allowance && !same.bpjs) || !staff.length} onPress={() => fill(staff)} />
      </View>

      <Text style={styles.title}>Periksa, ubah yang berbeda</Text>
      {staff.map((u) => (
        <View key={u.id} style={styles.row}>
          <View style={styles.who}>
            <Text style={styles.name} numberOfLines={1}>{u.fullName}</Text>
            <Text style={styles.sub}>{deptName(u.department)}{bpjsText(now(u.id)) ? ', dipotong BPJS' : ''}{changed[u.id] ? ', belum disimpan' : ''}</Text>
          </View>
          <View style={[styles.pair, styles.rowInputs]}>
            <View style={styles.cell}>
              <Money label={'Gaji pokok ' + u.fullName} value={now(u.id).base} onChange={(base) => setEdits({ ...edits, [u.id]: { ...now(u.id), base } })} />
            </View>
            <View style={styles.cell}>
              <Money label={'Tunjangan ' + u.fullName} value={now(u.id).allowance} onChange={(allowance) => setEdits({ ...edits, [u.id]: { ...now(u.id), allowance } })} />
            </View>
          </View>
        </View>
      ))}
      {hidden > 0 && <Text style={styles.sub}>Termasuk {hidden} karyawan dari departemen lain yang sudah Anda ubah.</Text>}
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      <View style={styles.actions}>
        <Button title={count ? `Simpan gaji ${count} karyawan` : 'Simpan gaji'} fullWidth={false} loading={busy} disabled={busy || !count} onPress={() => onSave(changed)} />
        <Button title="Batal" variant="outline" fullWidth={false} disabled={busy} onPress={onCancel} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  title: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink, marginTop: spacing.xl, marginBottom: spacing.sm },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: 6 },
  sub: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22 },
  error: { fontSize: fontSize.sm, color: colors.dangerInk, lineHeight: 22, marginTop: spacing.sm },
  name: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  pair: { flexDirection: 'row', gap: spacing.sm, maxWidth: 480 },
  cell: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.lg, rowGap: spacing.xs, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  who: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 },
  rowInputs: { flexGrow: 1, flexShrink: 1, flexBasis: 280, minWidth: 0 },
  check: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, marginTop: spacing.sm, alignSelf: 'flex-start' },
  rate: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, maxWidth: 480, paddingLeft: 34, marginBottom: spacing.xs },
  box: { width: 24, height: 24, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  input: {
    width: '100%', minWidth: 0, minHeight: touch.inputMinHeight, borderWidth: 1, borderColor: colors.muted, borderRadius: radius.md, paddingHorizontal: 14,
    fontSize: fontSize.sm, color: colors.ink, backgroundColor: colors.surface, fontVariant: ['tabular-nums'],
  },
});
