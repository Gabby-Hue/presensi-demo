import React, { useState } from 'react';
import {
  Image,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Text, TextInput, fieldBox } from '../ui/Text';
import { AttendanceRecord, UserProfile } from '../../types/attendance';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DepartmentFilter } from '../ui/DepartmentFilter';
import { deptName } from '../../utils/staff';
import { requestInfo } from './LeaveDetailModal';
import { LeaveText } from './useLeaveBalance';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { select } from '../../services/feedbackService';
import { t } from '../../i18n';

interface AdminApprovalQueueProps {
  requests: AttendanceRecord[];
  users: UserProfile[];
  leaveText: LeaveText;
  onSelect: (record: AttendanceRecord) => void;
  onApproveMany: (ids: string[]) => Promise<void>;
  processing: boolean;
}

export const AdminApprovalQueue: React.FC<AdminApprovalQueueProps> = ({ requests, users, leaveText, onSelect, onApproveMany, processing }) => {
  const [dept, setDept] = useState('');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const people = requests.map((r) => ({ department: users.find((u) => u.id === r.userId)?.department }));
  const shown = requests.filter(
    (r, i) => (!dept || deptName(people[i].department) === dept) && r.userName.toLowerCase().includes(query.trim().toLowerCase())
  );
  // Hanya yang terlihat: pengajuan yang tersaring tidak ikut disetujui
  const chosen = shown.filter((r) => picked.includes(r.id));
  const allChosen = shown.length > 0 && chosen.length === shown.length;
  const box = (on: boolean) => (
    <View style={[styles.checkbox, on && styles.checkboxOn]}>{on && <Feather name="check" size={16} color={colors.surface} />}</View>
  );
  return (
    <Card
      title="Izin dan lembur"
      subtitle={requests.length ? `${shown.length} pengajuan` : undefined}
      action={requests.length ? <DepartmentFilter people={people} value={dept} onChange={setDept} /> : undefined}
    >
      {requests.length === 0 ? (
        <Text style={styles.empty}>Tidak ada pengajuan yang menunggu. Semua sudah diproses.</Text>
      ) : (
        <>
        <View style={styles.search} {...fieldBox}>
          <Feather name="search" size={18} color={colors.faint} />
          <TextInput style={styles.searchInput} value={query} onChangeText={setQuery} placeholder="Cari nama" accessibilityLabel="Cari nama" />
        </View>
        {shown.length > 1 && (
          <View style={styles.tools}>
            <TouchableOpacity style={styles.pickAll} onPress={() => { select(); setPicked(allChosen ? [] : shown.map((r) => r.id)); }}
              accessibilityRole="checkbox" accessibilityState={{ checked: allChosen }}>
              {box(allChosen)}
              <Text style={styles.sentence}>{chosen.length ? `${chosen.length} dipilih` : 'Pilih semua'}</Text>
            </TouchableOpacity>
            {chosen.length > 0 && <Button title={`Setujui ${chosen.length} pengajuan`} fullWidth={false} loading={processing} onPress={() => setConfirm(true)} />}
          </View>
        )}
        {shown.length === 0 && <Text style={styles.empty}>{query.trim() ? 'Tidak ada pengajuan yang cocok.' : 'Tidak ada pengajuan dari departemen ini.'}</Text>}
        {shown.map((item) => {
          const info = requestInfo(item);
          const on = chosen.includes(item);
          const left = info.kind === 'izin' && leaveText(item.userId, Number((item.startDate || item.date).slice(0, 4)));
          return (
            <View key={item.id} style={styles.line}>
            {shown.length > 1 && (
              <TouchableOpacity style={styles.pick} onPress={() => { select(); setPicked(on ? picked.filter((id) => id !== item.id) : [...picked, item.id]); }}
                accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={t(`Pilih pengajuan ${info.kind} ${item.userName}`)}>
                {box(on)}
              </TouchableOpacity>
            )}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                select();
                onSelect(item);
              }}
              style={styles.row}
              accessibilityRole="button"
              accessibilityLabel={t(`Periksa pengajuan ${info.kind} ${item.userName}, ${info.dates}`)}
            >
              <View style={styles.body}>
                <Text style={styles.sentence}>
                  <Text style={styles.name}>{item.userName}</Text> mengajukan {info.kind} untuk {info.dates}
                  {info.detail ? `, ${info.detail}` : ''}.
                </Text>
                {info.reason ? <Text style={styles.reason} numberOfLines={2}>Alasan: {info.reason}</Text> : null}
                {left ? <Text style={styles.reason}>Sisa cuti {left}</Text> : null}
                {item.documentUrl ? <Text style={styles.reason}>Ada dokumen pendukung.</Text> : null}
              </View>
              {item.photoUrl ? <Image source={{ uri: item.photoUrl }} style={styles.thumb} /> : null}
              <Text style={styles.action}>Periksa</Text>
            </TouchableOpacity>
            </View>
          );
        })}
        </>
      )}
      <ConfirmDialog
        visible={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          await onApproveMany(chosen.map((r) => r.id));
          setPicked([]);
        }}
        title={`Setujui ${chosen.length} pengajuan?`}
        message={chosen.slice(0, 8).map((r) => `${r.userName}, ${requestInfo(r).kind}`).join('; ') + (chosen.length > 8 ? `; dan ${chosen.length - 8} lainnya` : '') + '. Karyawan langsung diberi tahu.'}
        confirmText="Setujui"
        cancelText="Kembali"
        icon="check"
        variant="primary"
      />
    </Card>
  );
};

const styles = StyleSheet.create({
  empty: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.inputMinHeight, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 44, fontSize: fontSize.sm, color: colors.ink },
  tools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 52, marginBottom: spacing.sm },
  pickAll: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  line: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border },
  pick: { width: 44, height: 44, justifyContent: 'center' },
  checkbox: { width: 24, height: 24, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  row: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  body: { flex: 1, minWidth: 0, gap: 2 },
  sentence: { fontSize: fontSize.sm, color: colors.ink, lineHeight: 23 },
  name: { fontWeight: '600' },
  reason: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22 },
  thumb: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.surfaceSoft },
  action: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
});
