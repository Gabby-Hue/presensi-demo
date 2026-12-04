// Saringan departemen untuk daftar karyawan. Tidak tampil kalau hanya ada satu departemen.
import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { SelectDropdown } from './SelectDropdown';
import { deptName } from '../../utils/staff';

interface Props {
  people: Array<{ department?: string | null }>;
  /** Nama departemen seperti dari deptName(); kosong = semua. */
  value: string;
  onChange: (value: string) => void;
  style?: StyleProp<ViewStyle>;
}

export const DepartmentFilter: React.FC<Props> = ({ people, value, onChange, style }) => {
  const counts = new Map<string, number>();
  people.forEach((p) => counts.set(deptName(p.department), (counts.get(deptName(p.department)) || 0) + 1));
  if (value && !counts.has(value)) counts.set(value, 0);
  if (counts.size < 2) return null;
  return (
    <SelectDropdown
      style={[{ width: 280, maxWidth: '100%' }, style]}
      options={[
        { value: '', label: `Semua departemen (${people.length})` },
        ...[...counts].sort(([a], [b]) => a.localeCompare(b)).map(([d, n]) => ({ value: d, label: `${d} (${n})` })),
      ]}
      value={value}
      onChange={onChange}
      accessibilityLabel={'Saring departemen: ' + (value || 'semua')}
    />
  );
};
