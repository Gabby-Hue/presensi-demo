// Rincian satu hari satu karyawan: jadwal, absen masuk dan pulang berdampingan, peta, dan pengajuan.
import React from 'react';
import { Image, Linking, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { AttendanceRecord, OfficeSettings } from '../../types/attendance';
import { colors, fontSize, radius, spacing } from '../../theme';
import { getHolidayName } from '../../utils/holidays';
import { DAY_WORD, DayStatus, MonthDay, duration } from '../../utils/monthDays';
import { clockWIB } from '../../utils/rail';
import { Badge } from '../ui/Badge';
import { DayRail } from '../ui/DayRail';
import { MapView } from '../ui/MapView';
import { Text } from '../ui/Text';
import { requestInfo } from './LeaveDetailModal';
import { t } from '../../i18n';

interface Props {
  day: MonthDay;
  /** Catatan karyawan ini; yang di luar hari ini diabaikan. */
  records: AttendanceRecord[];
  offices: OfficeSettings[];
  onOpen: (r: AttendanceRecord) => void;
}

const TONE: Partial<Record<DayStatus, string>> = {
  lengkap: colors.successInk, telat: colors.warningInk, satu_sesi: colors.warningInk, menunggu: colors.warningInk,
  absen: colors.dangerInk, izin: colors.dangerInk, sakit: colors.dangerInk,
};

export const DayDetail: React.FC<Props> = ({ day, records, offices, onOpen }) => {
  const { masuk, pulang, sched, off } = day;
  const requests = records.filter(
    (r) => r.sessionType === 'izin_sakit' && day.date >= (r.startDate || r.date).slice(0, 10) && day.date <= (r.endDate || r.date).slice(0, 10)
  );
  const points = [
    { r: masuk, label: 'Masuk', color: colors.masuk as string },
    { r: pulang, label: 'Pulang', color: colors.pulang as string },
  ].flatMap(({ r, label, color }) => (r?.latitude != null && r.longitude != null ? [{ lat: r.latitude, lng: r.longitude, label, color }] : []));
  const office = offices.find((o) => o.officeName === (masuk?.officeName || pulang?.officeName)) || offices[0];
  const facts = [
    off ? getHolidayName(day.date) || '' : `Jadwal ${sched.start} sampai ${sched.end}`,
    day.worked ? 'bekerja ' + duration(day.worked) : '',
    day.overtime ? 'lembur ' + duration(day.overtime) : '',
  ].filter(Boolean).join(', ');

  const session = (title: string, r: AttendanceRecord | undefined) => (
    <View style={styles.session}>
      <Text style={styles.sessionTitle}>{title}</Text>
      {r ? (
        <TouchableOpacity activeOpacity={0.8} onPress={() => onOpen(r)} accessibilityRole="button" accessibilityLabel={t(`Buka rincian absen ${title.toLowerCase()}`)}>
          {r.photoUrl ? (
            <Image source={{ uri: r.photoUrl }} style={styles.photo} resizeMode="contain" />
          ) : (
            <View style={[styles.photo, styles.noPhoto]}><Text style={styles.muted}>Tanpa foto</Text></View>
          )}
          <Text style={styles.time}>{clockWIB(r.clockInTime)}</Text>
          {r === masuk && day.late ? <Text style={[styles.text, { color: colors.warningInk }]}>Telat {duration(day.late)}</Text> : null}
          <Text style={styles.text}>{r.type === 'daring' ? 'Di luar kantor' : r.officeName || 'Di kantor'}</Text>
          {r.type !== 'daring' && r.distanceMeters != null ? <Text style={styles.muted}>{r.distanceMeters} m dari titik kantor</Text> : null}
          {requestInfo(r).reason ? <Text style={styles.muted}>{requestInfo(r).reason}</Text> : null}
        </TouchableOpacity>
      ) : (
        <View style={[styles.photo, styles.noPhoto]}><Text style={styles.muted}>Tidak ada absen</Text></View>
      )}
      {r?.latitude != null && r.longitude != null ? (
        <TouchableOpacity
          onPress={() => Linking.openURL(`https://www.google.com/maps?q=${r.latitude},${r.longitude}`).catch(() => {})}
          style={styles.link}
          accessibilityRole="link"
          accessibilityLabel={t(`Buka lokasi ${title.toLowerCase()} di Google Maps`)}
        >
          <Text style={styles.linkText}>Google Maps</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <View style={styles.box}>
      <View>
        {DAY_WORD[day.status] ? <Text style={[styles.status, { color: TONE[day.status] || colors.ink }]}>{DAY_WORD[day.status]}</Text> : null}
        {facts ? <Text style={styles.muted}>{facts}</Text> : null}
      </View>
      {(masuk || pulang) && (
        <>
          {!off && (
            <DayRail start={sched.start} end={sched.end} clockIn={masuk && clockWIB(masuk.clockInTime)} clockOut={pulang && clockWIB(pulang.clockInTime)} />
          )}
          <View style={styles.sessions}>
            {session('Masuk', masuk)}
            {session('Pulang', pulang)}
          </View>
          {office && points.length > 0 ? (
            <MapView
              key={day.date + points.length}
              userLat={points[0].lat}
              userLng={points[0].lng}
              officeLat={office.latitude}
              officeLng={office.longitude}
              radiusMeters={office.radiusMeters}
              offices={[office]}
              mainColor={office.color}
              points={points}
              height={220}
            />
          ) : null}
        </>
      )}
      {requests.map((r) => {
        const info = requestInfo(r);
        return (
          <TouchableOpacity key={r.id} activeOpacity={0.75} onPress={() => onOpen(r)} style={styles.request} accessibilityRole="button">
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.sessionTitle}>Pengajuan {info.kind}</Text>
              <Text style={styles.muted}>{[info.dates, info.detail, info.reason].filter(Boolean).join(', ')}</Text>
            </View>
            {r.approvalStatus === 'approved' ? <Badge type="hadir" label="Disetujui" /> : <Badge type={r.approvalStatus === 'rejected' ? 'ditolak' : 'menunggu'} />}
            <Feather name="chevron-right" size={18} color={colors.faint} />
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  box: { gap: spacing.md },
  status: { fontSize: fontSize.md, fontWeight: '600' },
  muted: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22, fontVariant: ['tabular-nums'] },
  text: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, lineHeight: 22 },
  sessions: { flexDirection: 'row', gap: spacing.md },
  session: { flex: 1, minWidth: 0 },
  sessionTitle: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, marginBottom: 4 },
  photo: { width: '100%', height: 260, borderRadius: radius.md, backgroundColor: colors.surfaceSoft },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  time: { fontSize: fontSize.xl, fontWeight: '700', color: colors.ink, marginTop: spacing.xs, fontVariant: ['tabular-nums'] },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  request: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
});
