import React, { useState } from 'react';
import {
  Image,
  Linking,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from '../ui/Text';
import { AttendanceRecord } from '../../types/attendance';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Modal } from '../ui/Modal';
import { colors, fontSize, radius, spacing } from '../../theme';
import { t } from '../../i18n';

interface AttendanceHistoryProps {
  history: AttendanceRecord[];
}

export const AttendanceHistory: React.FC<AttendanceHistoryProps> = ({ history }) => {
  const [selectedItem, setSelectedItem] = useState<AttendanceRecord | null>(null);

  return (
    <Card title="Riwayat presensi">
      {history.length === 0 ? (
        <Text style={styles.empty}>Belum ada riwayat presensi.</Text>
      ) : (
        history.map((record, i) => (
          <TouchableOpacity
            key={record.id}
            activeOpacity={0.7}
            onPress={() => setSelectedItem(record)}
            style={[styles.row, i > 0 && styles.rule]}
            accessibilityRole="button"
          >
            {record.photoUrl ? <Image source={{ uri: record.photoUrl }} style={styles.thumb} /> : null}
            <View style={styles.body}>
              <View style={styles.head}>
                <Text style={styles.date}>{record.date}</Text>
                <Badge type={record.reason && record.reason.includes('[TELAT') ? 'telat' : record.type} />
              </View>
              <Text style={styles.meta}>
                {[
                  (record.sessionType === 'pulang'
                    ? 'Jam pulang '
                    : record.sessionType === 'masuk'
                    ? 'Jam masuk '
                    : record.reason && record.reason.includes('[LEMBUR]')
                    ? 'Jam lembur '
                    : record.reason && record.reason.includes('[TELAT')
                    ? 'Izin telat '
                    : 'Pukul ') +
                    (() => {
                      const s = String(record.clockInTime || '').trim().replace(' ', 'T');
                      const d = new Date(s);
                      return isNaN(d.getTime()) ? '--:--' : d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
                    })() + ' WIB',
                  record.distanceMeters ? `${record.distanceMeters} m` : null,
                  record.officeName,
                ].filter(Boolean).join(', ')}
              </Text>
              {record.reason && <Text style={styles.meta} numberOfLines={1}>{record.reason}</Text>}
            </View>
          </TouchableOpacity>
        ))
      )}

      <Modal visible={!!selectedItem} onClose={() => setSelectedItem(null)} title="Detail presensi">
        {selectedItem && (
          <View>
            <View style={styles.head}>
              <Text style={styles.date}>{selectedItem.date}</Text>
              <Badge type={selectedItem.type} />
            </View>
            {([
              ['Waktu', (() => {
                const s = String(selectedItem.clockInTime || '').trim().replace(' ', 'T');
                const d = new Date(s);
                return isNaN(d.getTime()) ? '--:--' : d.toLocaleTimeString('id-ID');
              })() + ' WIB'],
              ['Kantor', selectedItem.officeName],
              ['Jarak', selectedItem.distanceMeters ? `${selectedItem.distanceMeters} meter dari kantor` : null],
              ['Catatan', selectedItem.reason],
            ] as const).map(([label, value], i) => value ? (
              <View key={label} style={[styles.fact, i > 0 && styles.rule]}>
                <Text style={styles.factLabel}>{label}</Text>
                <Text style={styles.factValue}>{value}</Text>
              </View>
            ) : null)}
            {selectedItem.latitude != null && selectedItem.longitude != null ? (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => Linking.openURL(`https://www.google.com/maps?q=${selectedItem.latitude},${selectedItem.longitude}`).catch(() => {})}
                style={styles.mapLink}
                accessibilityRole="button"
              >
                <Text style={styles.mapLinkText}>Lihat lokasi di peta</Text>
              </TouchableOpacity>
            ) : null}
            {selectedItem.photoUrl && (
              <Image source={{ uri: selectedItem.photoUrl }} style={styles.fullPhoto} accessibilityLabel={t('Foto presensi')} />
            )}
          </View>
        )}
      </Modal>
    </Card>
  );
};

const styles = StyleSheet.create({
  empty: { fontSize: fontSize.sm, color: colors.muted },
  row: { flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.md },
  rule: { borderTopWidth: 1, borderTopColor: colors.border },
  thumb: { width: 52, height: 52, borderRadius: radius.sm, backgroundColor: colors.surfaceSoft },
  body: { flex: 1, minWidth: 0 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  date: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  meta: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  fact: { flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.sm },
  factLabel: { width: 80, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  factValue: { flex: 1, fontSize: fontSize.sm, lineHeight: 22, color: colors.ink },
  mapLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  mapLinkText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  fullPhoto: { width: '100%', height: 260, borderRadius: radius.md, marginTop: spacing.sm },
});
