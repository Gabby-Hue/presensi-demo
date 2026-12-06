import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { SelectDropdown } from './SelectDropdown';
import { Text, TextInput, fieldBox } from './Text';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius, touch } from '../../theme';
import { select, succeed, fail } from '../../services/feedbackService';
import { deptName } from '../../utils/staff';
import { AttendanceService } from '../../services/attendanceService';
import { t } from '../../i18n';

interface DepartmentDropdownProps {
  value: string;
  onChange: (value: string) => void;
  departments?: string[];
  companyId?: string;
  onDepartmentsChange?: (departments: string[]) => void;
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
}

export const DepartmentDropdown: React.FC<DepartmentDropdownProps> = ({
  value,
  onChange,
  departments: propDepartments,
  companyId,
  onDepartmentsChange,
  placeholder = 'Pilih departemen',
  style,
}) => {
  const [localDepartments, setLocalDepartments] = useState<string[]>(
    propDepartments && propDepartments.length > 0 ? propDepartments : []
  );
  const [isAdding, setIsAdding] = useState(false);
  const [newDeptName, setNewDeptName] = useState('');
  const [addingLoading, setAddingLoading] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Sinkronisasi data departemen dari backend jika prop tidak diberikan
  useEffect(() => {
    if (propDepartments && propDepartments.length > 0) {
      setLocalDepartments(propDepartments);
    } else {
      AttendanceService.getDepartments(companyId).then((list) => {
        if (list && list.length > 0) {
          setLocalDepartments(list);
          onDepartmentsChange?.(list);
        }
      });
    }
  }, [propDepartments]);

  const handleStartAdd = () => {
    select();
    setIsAdding(true);
    setAddError(null);
    setNewDeptName('');
  };

  const handleCancelAdd = () => {
    select();
    setIsAdding(false);
    setAddError(null);
    setNewDeptName('');
  };

  const handleSaveDepartment = async () => {
    const trimmed = newDeptName.trim();
    if (!trimmed) {
      setAddError('Nama departemen tidak boleh kosong.');
      fail();
      return;
    }

    // Cek duplikasi lokal
    const exists = localDepartments.some(
      (d) => d.toLowerCase() === trimmed.toLowerCase()
    );
    if (exists) {
      setAddError('Departemen ini sudah ada.');
      fail();
      return;
    }

    setAddingLoading(true);
    setAddError(null);

    const res = await AttendanceService.addDepartment(trimmed, companyId);
    setAddingLoading(false);

    if (!res.success) {
      fail();
      setAddError(res.message);
      return;
    }

    succeed();
    const updatedList = res.departments.length > 0
      ? res.departments
      : Array.from(new Set([...localDepartments, trimmed])).sort();

    setLocalDepartments(updatedList);
    onDepartmentsChange?.(updatedList);
    onChange(trimmed); // Otomatis pilih departemen baru
    setNewDeptName('');
    setIsAdding(false);
  };

  if (!isAdding) {
    return (
      <SelectDropdown
        style={style}
        options={['None', ...localDepartments.filter((d) => d !== 'None')].map((d) => ({ value: d, label: deptName(d) }))}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        accessibilityLabel={'Departemen: ' + (value ? deptName(value) : 'belum dipilih')}
        action={{ label: 'Tambah departemen', onPress: handleStartAdd }}
      />
    );
  }

  // Menambah: kolom yang sama berubah jadi isian, jadi tata letaknya tidak bergeser
  return (
    <View style={style}>
      <View style={styles.box} {...fieldBox}>
        <TextInput
          style={styles.input}
          placeholder="Nama departemen baru"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Nama departemen baru"
          value={newDeptName}
          onChangeText={(t) => {
            setNewDeptName(t);
            if (addError) setAddError(null);
          }}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={handleSaveDepartment}
        />
        <TouchableOpacity onPress={handleSaveDepartment} style={styles.btn} disabled={addingLoading} accessibilityRole="button" accessibilityLabel={t('Simpan departemen')}>
          {addingLoading ? <ActivityIndicator size="small" color={colors.primary} /> : <Text style={styles.save}>Simpan</Text>}
        </TouchableOpacity>
        <TouchableOpacity onPress={handleCancelAdd} style={styles.btn} disabled={addingLoading} accessibilityRole="button" accessibilityLabel={t('Batal menambah departemen')}>
          <Feather name="x" size={18} color={colors.muted} />
        </TouchableOpacity>
      </View>
      {addError && <Text style={styles.error} accessibilityRole="alert">{addError}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  box: { minHeight: touch.inputMinHeight, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.muted, borderRadius: radius.md },
  input: { flex: 1, minWidth: 0, alignSelf: 'stretch', paddingHorizontal: 14, fontSize: fontSize.sm, color: colors.ink, borderRadius: radius.md },
  btn: { paddingHorizontal: 8, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  save: { fontSize: fontSize.sm, fontWeight: '600', color: colors.primaryDark },
  error: { fontSize: fontSize.sm, color: colors.dangerInk, marginTop: 6 },
});
