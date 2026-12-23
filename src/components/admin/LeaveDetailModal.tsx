import React, { useEffect, useState } from 'react';
import {
  Image,
  Linking,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { AttendanceRecord } from '../../types/attendance';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { colors, fontSize, radius, spacing } from '../../theme';
import { monthLabel } from '../../utils/payroll';
import { t } from '../../i18n';
import { LeaveText } from './useLeaveBalance';

/** '2026-12-10', '2026-12-11' -> '10 sampai 11 Desember 2026' */
export const readableDates = (start: string, end?: string) => {
  const day = (d: string) => Number(d.slice(8, 10)) + ' ';
  const a = day(start) + monthLabel(start.slice(0, 7));
  if (!end || end.slice(0, 10) === start.slice(0, 10)) return a;
  const b = day(end) + monthLabel(end.slice(0, 7));
  if (start.slice(0, 7) === end.slice(0, 7)) return day(start) + 'sampai ' + b;
  return (start.slice(0, 4) === end.slice(0, 4) ? a.slice(0, -5) : a) + ' sampai ' + b;
};

/** Alasan tersimpan diawali tanda seperti "[LEMBUR] 17:00 - 20:00 (3 Jam) | ...". Dipecah untuk tampilan saja. */
export const requestInfo = (r: AttendanceRecord) => {
  const raw = r.reason || '';
  const half = raw.match(/^\[(?:IZIN|SAKIT) - SETENGAH HARI \(([^)]+)\)\]/i)?.[1]?.toLowerCase();
  const arrival = raw.match(/\[TELAT\s+([^\]]+)\]/i)?.[1];
  const overtime = raw.match(/^\[LEMBUR\]\s*(\S+) - (\S+) \(([\d.]+) Jam\)\s*\|?/i);
  const kind = raw.includes('[LEMBUR]') ? 'lembur'
    : raw.includes('[TELAT') ? 'izin telat'
    : r.status === 'sakit' || raw.includes('[SAKIT') ? 'izin sakit' : 'izin';
  return {
    kind,
    dates: readableDates(r.startDate || r.date, r.endDate || r.date),
    detail: half ? 'setengah hari, sesi ' + half
      : arrival ? 'perkiraan datang ' + arrival + ' WIB'
      : overtime ? 'pukul ' + overtime[1] + ' sampai ' + overtime[2] + ', ' + overtime[3].replace('.', ',') + ' jam' : '',
    reason: (overtime ? raw.slice(overtime[0].length) : raw)
      .replace(/\[(?:LEMBUR|TELAT|IZIN|SAKIT)[^\]]*\]\s*/gi, '')
      .replace(/\(Terlambat: Masuk > ([\d:]+)\)/, '(terlambat, lewat dari $1 WIB)')
      .replace(/Terlambat \(> ([\d:]+) WIB\)/, 'Terlambat, lewat dari $1 WIB')
      .trim(),
  };
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <View style={styles.row}>
    <Text style={styles.rowLabel}>{label}</Text>
    <View style={styles.rowBody}>{children}</View>
  </View>
);

interface LeaveDetailModalProps {
  visible: boolean;
  onClose: () => void;
  record: AttendanceRecord | null;
  /** Diisi admin saat record masih pending — memunculkan tombol Setujui/Tolak + catatan. */
  onApprove?: (note?: string) => Promise<void>;
  onReject?: (note?: string) => Promise<void>;
  /** Aksi pencabutan izin yang sudah disetujui (admin revoke). */
  onCancelLeave?: (note?: string, full?: boolean) => Promise<void>;
  processing?: boolean;
  leaveText?: LeaveText;
}

export const LeaveDetailModal: React.FC<LeaveDetailModalProps> = ({
  visible,
  onClose,
  record,
  onApprove,
  onReject,
  onCancelLeave,
  processing = false,
  leaveText,
}) => {
  const [note, setNote] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  useEffect(() => setNote(''), [record?.id]);
  if (!record) return null;

  const isPending = record.approvalStatus === 'pending';
  const isApproved = record.approvalStatus === 'approved';
  const isRejected = record.approvalStatus === 'rejected';
  const isLeave = record.type === 'izin_sakit' || record.sessionType === 'izin_sakit';
  const info = requestInfo(record);
  const left = isLeave && info.kind === 'izin' && leaveText?.(record.userId, Number((record.startDate || record.date).slice(0, 4)));
  const cancelLabel = (isPending ? 'Hapus ' : 'Cabut ') + (record.reason?.includes('[LEMBUR]') ? 'lembur' : 'izin');
  const showPendingActions = isPending && (onApprove || onReject);
  const showApprovedActions = isApproved && isLeave && (onCancelLeave || onReject);
  const showRejectedActions = isRejected && isLeave && onApprove;
  const title = isLeave ? 'Pengajuan ' + info.kind : record.sessionType === 'pulang' ? 'Absen pulang' : 'Absen masuk';
  const status = isPending
    ? { text: 'Menunggu keputusan admin', color: colors.warningInk }
    : isRejected
      ? { text: 'Ditolak', color: colors.dangerInk }
      : { text: 'Disetujui', color: colors.successInk };
  const place = record.officeName || (record.type === 'luring' ? 'Kantor' : record.type === 'daring' ? 'Di luar kantor' : '');
  const hasCoords = record.latitude != null && record.longitude != null;

  const noteField = (label: string, placeholder: string) => (
    <>
      <Text style={styles.noteLabel}>{label}</Text>
      <TextInput
        style={styles.noteInput}
        value={note}
        onChangeText={setNote}
        placeholder={placeholder}
        accessibilityLabel={label}
        multiline
      />
    </>
  );
  const cancelButton = onCancelLeave && (
    <TouchableOpacity
      activeOpacity={0.7}
      disabled={processing}
      onPress={() => setConfirmCancel(true)}
      style={styles.cancelBtn}
      accessibilityRole="button"
    >
      <Text style={styles.cancelText}>{cancelLabel}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} onClose={onClose} title={title}>
      <Text style={styles.userName}>{record.userName}</Text>
      <Text style={styles.userEmail}>{record.userEmail}</Text>

      <View style={styles.rows}>
        <Row label="Tanggal">
          <Text style={styles.value}>{info.dates}</Text>
          {info.detail ? <Text style={styles.value}>{capital(info.detail)}</Text> : null}
        </Row>
        {left ? (
          <Row label="Sisa cuti">
            <Text style={styles.value}>{left}</Text>
            {!isRejected && <Text style={styles.value}>Izin ini sudah dikurangi</Text>}
          </Row>
        ) : null}
        <Row label={isLeave ? 'Dikirim pukul' : 'Jam absen'}>
          <Text style={styles.value}>
            {new Date(record.clockInTime).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </Text>
        </Row>
        {place || hasCoords ? (
          <Row label="Lokasi">
            {place ? <Text style={styles.value}>{place}</Text> : null}
            {hasCoords ? (
              <Text
                style={styles.link}
                accessibilityRole="link"
                onPress={() => Linking.openURL(`https://www.google.com/maps?q=${record.latitude},${record.longitude}`).catch(() => {})}
              >
                Buka di Google Maps
              </Text>
            ) : null}
          </Row>
        ) : null}
        {isLeave || info.reason ? (
          <Row label={isLeave ? 'Alasan' : 'Keterangan'}>
            <Text style={styles.value}>{info.reason || 'Tidak diisi'}</Text>
          </Row>
        ) : null}
        {isLeave || !isApproved ? (
          <Row label="Status">
            <Text style={[styles.value, { color: status.color, fontWeight: '600' }]}>{status.text}</Text>
            {!isPending && record.reviewNote ? <Text style={styles.value}>Catatan admin: {record.reviewNote}</Text> : null}
          </Row>
        ) : null}
      </View>

      {record.documentUrl && (
        <View style={styles.section}>
          <Text style={styles.noteLabel}>Dokumen pendukung</Text>
          {/\.(png|jpe?g|webp|gif)(\?|#|$)/i.test(record.documentUrl) ? (
            <Image source={{ uri: record.documentUrl }} style={styles.docImage} resizeMode="contain" accessibilityLabel={t('Dokumen pendukung')} />
          ) : (
            <Button
              title="Buka dokumen"
              variant="outline"
              onPress={() => Linking.openURL(record.documentUrl as string).catch(() => {})}
            />
          )}
        </View>
      )}

      {record.photoUrl && (
        <View style={styles.section}>
          <Text style={styles.noteLabel}>Foto</Text>
          <Image source={{ uri: record.photoUrl }} style={[styles.docImage, { height: 420 }]} resizeMode="contain" accessibilityLabel={t('Foto ' + record.userName)} />
        </View>
      )}

      {showPendingActions && (
        <View style={styles.section}>
          {noteField('Catatan keputusan (boleh kosong)', 'Contoh: surat dokter sudah dicek')}
          <View style={styles.actionRow}>
            {onReject && (
              <Button title={processing ? 'Memproses...' : 'Tolak'} variant="outline" disabled={processing} fullWidth={false} style={styles.actionBtn} onPress={() => onReject(note)} />
            )}
            {onApprove && (
              <Button title={processing ? 'Memproses...' : 'Setujui'} disabled={processing} fullWidth={false} style={styles.actionBtn} onPress={() => onApprove(note)} />
            )}
          </View>
          {cancelButton}
        </View>
      )}

      {showApprovedActions && (
        <View style={styles.section}>
          {noteField('Alasan mencabut atau menolak', 'Contoh: karyawan sudah masuk kerja lagi')}
          {onReject && (
            <Button title={processing ? 'Memproses...' : 'Ubah jadi ditolak'} variant="outline" disabled={processing} onPress={() => onReject(note || 'Izin dibatalkan oleh Admin')} />
          )}
          {cancelButton}
        </View>
      )}

      {showRejectedActions && (
        <View style={styles.section}>
          {noteField('Catatan keputusan (boleh kosong)', 'Contoh: surat dokter sudah menyusul')}
          <Button title={processing ? 'Memproses...' : 'Setujui pengajuan ini'} disabled={processing} onPress={() => onApprove(note || 'Disetujui kembali oleh Admin')} />
        </View>
      )}

      <ConfirmDialog
        visible={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          void onCancelLeave?.(note, isPending || undefined);
        }}
        title={cancelLabel + '?'}
        message={`Pengajuan ${record.userName} akan ${isPending ? 'dihapus' : 'dicabut'} dan tidak bisa dikembalikan.`}
        confirmText={'Ya, ' + cancelLabel.toLowerCase()}
        icon="trash-2"
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  userName: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  userEmail: { fontSize: fontSize.sm, color: colors.muted, marginTop: 2 },
  rows: { marginTop: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
  rowLabel: { width: 100, fontSize: fontSize.sm, color: colors.muted, lineHeight: 22 },
  rowBody: { flex: 1, minWidth: 0 },
  value: { fontSize: fontSize.sm, color: colors.ink, lineHeight: 22, fontVariant: ['tabular-nums'] },
  link: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark, lineHeight: 22, paddingVertical: 4 },
  section: { paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  docImage: { width: '100%', height: 240, borderRadius: radius.md, backgroundColor: colors.surfaceSoft },
  noteLabel: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: 6 },
  noteInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: fontSize.sm,
    color: colors.ink,
    minHeight: 72,
    marginBottom: spacing.sm,
  },
  actionRow: { flexDirection: 'row', gap: spacing.sm },
  actionBtn: { flex: 1 },
  cancelBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xs },
  cancelText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.dangerInk },
});
