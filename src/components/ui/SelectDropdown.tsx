import React, { useRef, useState } from 'react';
import { ScrollView, StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Text } from './Text';
import { Popover } from './Popover';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius, touch } from '../../theme';
import { select } from '../../services/feedbackService';
import { t } from '../../i18n';

export interface SelectOption {
  value: string;
  label: string;
}

interface Props {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Tidak digambar lagi; dipertahankan agar pemanggil lama tetap jalan. */
  icon?: keyof typeof Feather.glyphMap;
  emptyText?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  /** Tindakan tetap di bawah daftar, misalnya menambah pilihan baru. */
  action?: { label: string; onPress: () => void };
}

/** Kolom yang membuka panel: dipakai dropdown dan pemilih periode. */
export const FieldTrigger: React.FC<{
  text: string;
  open: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  empty?: boolean;
  icon?: keyof typeof Feather.glyphMap;
}> = ({ text, open, onPress, accessibilityLabel, empty, icon }) => (
  <TouchableOpacity
    activeOpacity={0.8}
    onPress={onPress}
    style={[styles.trigger, open && styles.triggerOpen]}
    accessibilityRole="button"
    accessibilityLabel={t(accessibilityLabel)}
    accessibilityState={{ expanded: open }}
  >
    <Text style={[styles.triggerText, empty && styles.placeholder]} numberOfLines={1}>{text}</Text>
    <Feather name={icon || (open ? 'chevron-up' : 'chevron-down')} size={18} color={open ? colors.primary : colors.muted} />
  </TouchableOpacity>
);

/** Dropdown pilihan. Daftarnya melayang, jadi isi halaman tidak bergeser. */
export const SelectDropdown: React.FC<Props> = ({
  options,
  value,
  onChange,
  placeholder = 'Pilih...',
  emptyText = 'Tidak ada pilihan.',
  accessibilityLabel,
  style,
  action,
}) => {
  const anchor = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);

  return (
    <View ref={anchor} collapsable={false} style={style}>
      <FieldTrigger
        text={current ? current.label : placeholder}
        empty={!current}
        open={open}
        accessibilityLabel={accessibilityLabel || placeholder}
        onPress={() => {
          select();
          setOpen(true);
        }}
      />
      {open && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} minWidth={200}>
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {options.length === 0 ? (
              <Text style={styles.empty}>{emptyText}</Text>
            ) : (
              options.map((o, i) => {
                const selected = o.value === value;
                return (
                  <TouchableOpacity
                    key={o.value}
                    activeOpacity={0.7}
                    onPress={() => {
                      select();
                      onChange(o.value);
                      setOpen(false);
                    }}
                    style={[styles.item, i > 0 && styles.rule, selected && styles.itemSelected]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.itemText, selected && styles.itemTextSelected]}>{o.label}</Text>
                    {selected && <Feather name="check" size={16} color={colors.primary} />}
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
          {action && (
            <TouchableOpacity
              style={[styles.item, styles.action]}
              onPress={() => {
                setOpen(false);
                action.onPress();
              }}
              accessibilityRole="button"
            >
              <Text style={styles.itemTextSelected}>{action.label}</Text>
            </TouchableOpacity>
          )}
        </Popover>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  trigger: {
    minHeight: touch.inputMinHeight,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  triggerOpen: { borderColor: colors.primary },
  triggerText: { flex: 1, fontSize: fontSize.sm, color: colors.ink },
  placeholder: { color: colors.muted },
  list: { maxHeight: 336, flexGrow: 0, flexShrink: 1 },
  item: { minHeight: 48, paddingVertical: 10, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rule: { borderTopWidth: 1, borderTopColor: colors.surfaceSoft },
  itemSelected: { backgroundColor: colors.primarySoft },
  itemText: { flex: 1, fontSize: fontSize.md, color: colors.ink },
  itemTextSelected: { fontSize: fontSize.md, color: colors.primaryDark, fontWeight: '600' },
  action: { borderTopWidth: 1, borderTopColor: colors.borderStrong },
  empty: { padding: 14, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
});
