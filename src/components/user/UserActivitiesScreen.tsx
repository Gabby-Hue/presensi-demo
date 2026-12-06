// PresensiPro · Timesheet & Log Kegiatan Harian Staf
// Fitur: Interactive Date Strip, Batasan Jam Kerja Reguler (s.d. Jam 17:00 / Jam Global),
// Lampiran Foto Dokumentasi (Opsional), serta Perekaman Koordinat GPS Otomatis.

import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { IconButton } from '../ui/IconButton';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import {
  ActivityRecord,
  createActivity,
  deleteActivity,
  fetchActivities,
} from '../../services/activityService';
import { StorageService } from '../../services/storageService';
import { select, succeed } from '../../services/feedbackService';
import { getCurrentLocation } from '../../services/locationService';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { UserProfile } from '../../types/attendance';
import { todayWIB } from '../../utils/dates';
import { isRegularOff } from '../../utils/payroll';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { CameraModal } from './CameraModal';
import { t } from '../../i18n';

interface UserActivitiesScreenProps {
  user: UserProfile;
  workEndTime?: string; // Default '17:00'
  approvedOvertimeDates?: string[];
  /** Libur menurut jadwal karyawan. */
  isOff?: (date: string) => boolean;
}

const DAYS_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const DAYS_FULL = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS_FULL = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function formatDisplayDate(dateStr: string): string {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const dayName = DAYS_FULL[dt.getDay()] || '';
  const monthName = MONTHS_FULL[dt.getMonth()] || '';
  return `${dayName}, ${d} ${monthName} ${y}`;
}

const formatHours = (h: number) => String(h).replace('.', ',');

function addDaysToDate(dateStr: string, offsetDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

function parseTimeToMinutes(t: string): number {
  if (!t) return 0;
  const parts = String(t).split(':').map(Number);
  return (parts[0] || 0) * 60 + (parts[1] || 0);
}

export const UserActivitiesScreen: React.FC<UserActivitiesScreenProps> = ({
  user,
  workEndTime = '17:00',
  approvedOvertimeDates = [],
  isOff = isRegularOff,
}) => {
  const today = todayWIB();
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [monthActivities, setMonthActivities] = useState<ActivityRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Modal Foto Preview
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);

  // In-App Confirm Dialog State untuk Hapus Aktivitas
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Form State
  const [selectedProject, setSelectedProject] = useState('');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('10:00');
  const [description, setDescription] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  // Load activities for current selected month & date
  const loadData = async (date: string) => {
    setLoading(true);
    try {
      const monthPrefix = date.slice(0, 7);
      const [dayData, monthData] = await Promise.all([
        fetchActivities({ date, user_id: user.id }),
        fetchActivities({ month: monthPrefix, user_id: user.id }),
      ]);
      setActivities(dayData);
      setMonthActivities(monthData);
    } catch (err) {
      console.warn('Gagal memuat aktivitas:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(selectedDate);
  }, [selectedDate]);

  // Total jam hari ini
  const totalMinutesToday = activities.reduce((acc, curr) => acc + (curr.durationMinutes || 0), 0);
  const totalHoursToday = Math.round((totalMinutesToday / 60) * 10) / 10;

  // Day Hours Map for the 7-day strip indicators
  const dayHoursMap = useMemo(() => {
    const map: Record<string, number> = {};
    monthActivities.forEach((act) => {
      const d = act.activityDate;
      map[d] = (map[d] || 0) + (act.durationMinutes || 0);
    });
    return map;
  }, [monthActivities]);

  // 7-day strip centered around the selected date
  const dateStripList = useMemo(() => {
    const list: Array<{
      dateStr: string;
      dayShort: string;
      dayNumber: number;
      isToday: boolean;
      isSelected: boolean;
      hours: number;
    }> = [];

    for (let i = -3; i <= 3; i++) {
      const dStr = addDaysToDate(selectedDate, i);
      const [y, m, d] = dStr.split('-').map(Number);
      const dt = new Date(y, (m || 1) - 1, d || 1);
      const totalMin = dayHoursMap[dStr] || 0;
      list.push({
        dateStr: dStr,
        dayShort: DAYS_SHORT[dt.getDay()],
        dayNumber: d,
        isToday: dStr === today,
        isSelected: dStr === selectedDate,
        hours: Math.round((totalMin / 60) * 10) / 10,
      });
    }
    return list;
  }, [selectedDate, today, dayHoursMap]);

  const isDateApprovedOvertime = Boolean(
    approvedOvertimeDates && approvedOvertimeDates.includes(selectedDate)
  );
  const isOvertimeAllowed = isDateApprovedOvertime || isOff(selectedDate);

  const maxEndMinutes = isOvertimeAllowed ? 24 * 60 - 1 : parseTimeToMinutes(workEndTime || '17:00');
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);

  const handleOpenAddModal = () => {
    void select();
    setSelectedProject('');
    setDescription('');
    setPhotoUri(null);
    setPhotoName('');
    setStartTime('08:00');
    setEndTime('10:00');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleTakePhoto = () => {
    void select();
    setIsCameraOpen(true);
  };

  const handlePickGallery = async () => {
    void select();
    if (Platform.OS === 'web') {
      try {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = (e: any) => {
          const file = e.target?.files?.[0];
          if (file) {
            const reader = new FileReader();
            reader.onload = () => {
              setPhotoUri(reader.result as string);
              setPhotoName(file.name || `kegiatan_galeri_${Date.now()}.jpg`);
            };
            reader.readAsDataURL(file);
          }
        };
        input.click();
        return;
      } catch (err) {
        console.warn('Web gallery file input error:', err);
      }
    }
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
      });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        const asset = res.assets[0];
        setPhotoUri(asset.uri);
        setPhotoName(asset.fileName || `kegiatan_galeri_${Date.now()}.jpg`);
      }
    } catch (err) {
      console.warn('Gagal memilih foto:', err);
    }
  };

  const handleSubmit = async () => {
    if (!description.trim()) {
      setFormError('Tuliskan dulu apa yang Anda kerjakan.');
      return;
    }

    if (endMin <= startMin) {
      setFormError('Jam selesai harus setelah jam mulai.');
      return;
    }

    // BATASAN JAM KERJA: Hanya sampai jam pulang kantor (default 17:00 WIB), kecuali lembur / akhir pekan
    if (!isOvertimeAllowed && endMin > maxEndMinutes) {
      setFormError(
        `Jam selesai paling lambat pukul ${workEndTime} WIB. Untuk lembur, pastikan pengajuan lembur Anda sudah disetujui.`
      );
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      let uploadedPhotoUrl: string | null = null;
      if (photoUri) {
        try {
          uploadedPhotoUrl = await StorageService.uploadFile('photo', photoUri, photoName || 'kegiatan.jpg');
        } catch (uploadErr) {
          console.warn('Upload foto kegiatan gagal:', uploadErr);
          setFormError('Foto gagal diunggah, kegiatan belum disimpan. Coba lagi, atau hapus fotonya untuk menyimpan tanpa foto.');
          return;
        }
      }

      let lat: number | null = null;
      let lng: number | null = null;
      try {
        const loc = await getCurrentLocation();
        if (loc && loc.coords) {
          lat = loc.coords.latitude;
          lng = loc.coords.longitude;
        }
      } catch (locErr) {
        console.warn('GPS tidak tersedia:', locErr);
      }

      const taskName = selectedProject.trim() || 'Aktivitas Umum';
      await createActivity({
        projectCode: taskName,
        projectName: taskName,
        activityDate: selectedDate,
        startTime,
        endTime,
        description: description.trim(),
        latitude: lat,
        longitude: lng,
        locationAddress: lat ? 'Lokasi Terkunci via GPS' : undefined,
        photoUrl: uploadedPhotoUrl,
      });

      void succeed();
      setIsModalOpen(false);
      await loadData(selectedDate);
    } catch (err: any) {
      setFormError(err?.message || 'Gagal menyimpan kegiatan.');
    } finally {
      setSubmitting(false);
    }
  };

  const promptDelete = (id: string) => {
    void select();
    setDeleteTargetId(id);
    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetId) return;
    const targetId = deleteTargetId;
    setShowDeleteConfirm(false);
    setDeleteTargetId(null);
    try {
      await deleteActivity(targetId);
      void succeed();
    } catch (err: any) {
      Alert.alert('Gagal Menghapus', err?.message || 'Kegiatan gagal dihapus.');
    }
    await loadData(selectedDate);
  };

  const openMaps = (lat?: number | null, lng?: number | null) => {
    if (!lat || !lng) return;
    const url = `https://www.google.com/maps?q=${lat},${lng}`;
    if (Platform.OS === 'web') {
      window.open(url, '_blank');
    } else {
      void Linking.openURL(url);
    }
  };

  const isWide = useWindowDimensions().width >= 900;
  const isTodayActive = selectedDate === today;
  const timeInvalid = endMin <= startMin || (!isOvertimeAllowed && endMin > maxEndMinutes);

  return (
    <View style={styles.container}>
      <View style={isWide ? styles.split : { flex: 1 }}>
      <View style={[styles.header, isWide && styles.headerWide]}>
        <View style={styles.titleRow}>
          <Text style={styles.title} accessibilityRole="header">Kegiatan</Text>
          <Button title="Catat kegiatan" icon="plus" fullWidth={false} onPress={handleOpenAddModal} />
        </View>

        <View style={styles.dateRow}>
          <TouchableOpacity
            style={styles.stepDayBtn}
            accessibilityRole="button"
            accessibilityLabel={t('Hari sebelumnya')}
            onPress={() => {
              void select();
              setSelectedDate((d) => addDaysToDate(d, -1));
            }}
          >
            <Feather name="chevron-left" size={22} color={colors.ink} />
          </TouchableOpacity>
          <View style={styles.dateTextWrap}>
            <Text style={styles.dateText}>{formatDisplayDate(selectedDate)}</Text>
            {!isTodayActive && (
              <TouchableOpacity
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => {
                  void select();
                  setSelectedDate(today);
                }}
              >
                <Text style={styles.link}>Kembali ke hari ini</Text>
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity
            style={styles.stepDayBtn}
            accessibilityRole="button"
            accessibilityLabel={t('Hari berikutnya')}
            onPress={() => {
              void select();
              setSelectedDate((d) => addDaysToDate(d, 1));
            }}
          >
            <Feather name="chevron-right" size={22} color={colors.ink} />
          </TouchableOpacity>
        </View>

        {/* Tujuh hari di sekitar tanggal terpilih, dengan jam yang sudah tercatat */}
        <View style={styles.weekStrip}>
          {dateStripList.map((item) => {
            const tone = item.isSelected ? '#FFFFFF' : item.isToday ? colors.primaryDark : null;
            return (
              <TouchableOpacity
                key={item.dateStr}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: item.isSelected }}
                accessibilityLabel={t(`${formatDisplayDate(item.dateStr)}, ${formatHours(item.hours)} jam tercatat`)}
                onPress={() => {
                  void select();
                  setSelectedDate(item.dateStr);
                }}
                style={[styles.weekDay, item.isToday && styles.weekDayToday, item.isSelected && styles.weekDaySelected]}
              >
                <Text style={[styles.weekDayName, tone && { color: tone }]}>{item.dayShort}</Text>
                <Text style={[styles.weekDayNum, tone && { color: tone }]}>{item.dayNumber}</Text>
                <Text style={[styles.weekDayHours, item.isSelected && { color: '#FFFFFF' }]} numberOfLines={1}>
                  {item.hours > 0 ? `${formatHours(item.hours)} j` : ' '}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.hoursText}>
          <Text style={styles.hoursValue}>{formatHours(totalHoursToday)} jam</Text> tercatat,{' '}
          {totalHoursToday >= 8 ? (
            <Text style={{ color: colors.successInk }}>target 8 jam terpenuhi</Text>
          ) : (
            `kurang ${formatHours(Math.round((8 - totalHoursToday) * 10) / 10)} jam dari target 8 jam`
          )}
        </Text>
      </View>

      <ScrollView
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => loadData(selectedDate)} />}
        showsVerticalScrollIndicator={false}
        style={isWide && { flex: 1 }}
        contentContainerStyle={[styles.scrollList, isWide && styles.scrollListWide]}
      >
        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.entryMeta}>Memuat catatan kegiatan...</Text>
          </View>
        ) : activities.length === 0 ? (
          <Card>
            <Text style={styles.emptyTitle}>Belum ada kegiatan {isTodayActive ? 'hari ini' : 'pada tanggal ini'}</Text>
            <Text style={styles.emptyDesc}>Catat pekerjaan yang sudah Anda lakukan agar jam kerjanya ikut terhitung.</Text>
          </Card>
        ) : (
          <Card style={styles.listCard}>
            {activities.map((item, idx) => (
              <View key={item.id || idx} style={[styles.entry, idx > 0 && styles.entryRule]}>
                <View style={styles.entryTime}>
                  <Text style={styles.entryStart}>{item.startTime}</Text>
                  <Text style={styles.entryEnd}>{item.endTime}</Text>
                </View>
                <View style={styles.entryBody}>
                  <Text style={styles.entryDesc}>{item.description}</Text>
                  <Text style={styles.entryMeta}>
                    {[
                      item.projectCode && item.projectCode !== 'KEGIATAN' ? item.projectCode : null,
                      item.projectCode && item.projectCode !== 'KEGIATAN' && item.projectName !== item.projectCode ? item.projectName : null,
                      `${formatHours(Math.round((item.durationMinutes / 60) * 10) / 10)} jam`,
                    ].filter(Boolean).join(', ')}
                  </Text>

                  {item.photoUrl ? (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => setPreviewPhotoUrl(item.photoUrl || null)}
                      accessibilityRole="button"
                      accessibilityLabel={t('Lihat foto kegiatan')}
                      style={{ alignSelf: 'flex-start' }}
                    >
                      <Image source={{ uri: item.photoUrl }} style={styles.entryPhoto} />
                    </TouchableOpacity>
                  ) : null}

                  <View style={styles.entryActions}>
                    {item.latitude != null && item.longitude != null ? (
                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => openMaps(item.latitude, item.longitude)}
                        style={styles.entryAction}
                        accessibilityRole="button"
                      >
                        <Text style={styles.link}>Lihat lokasi di peta</Text>
                      </TouchableOpacity>
                    ) : null}
                    <IconButton icon="trash-2" danger label={`Hapus kegiatan ${item.startTime} sampai ${item.endTime}`} onPress={() => promptDelete(item.id)} />
                  </View>
                </View>
              </View>
            ))}
          </Card>
        )}
      </ScrollView>
      </View>

      <Modal visible={isModalOpen} onClose={() => setIsModalOpen(false)} title="Catat kegiatan">
        <View style={styles.form}>
          <Text style={styles.formDate}>{formatDisplayDate(selectedDate)}</Text>

          <View>
            <Text style={styles.label}>Apa yang Anda kerjakan?</Text>
            <TextInput
              style={[styles.input, styles.inputMultiline, formError && !description.trim() && styles.inputError]}
              multiline
              numberOfLines={3}
              value={description}
              onChangeText={setDescription}
              placeholder="Contoh: Memeriksa panel listrik lantai 2"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Apa yang Anda kerjakan?"
            />
          </View>

          <View>
            <View style={styles.formRow}>
              {([
                ['Jam mulai', startTime, setStartTime, '08:00'],
                ['Jam selesai', endTime, setEndTime, '10:00'],
              ] as const).map(([label, value, onChange, placeholder]) => (
                <View key={label} style={{ flex: 1 }}>
                  <Text style={styles.label}>{label}</Text>
                  <TextInput
                    style={[styles.input, styles.inputTime, formError && timeInvalid && styles.inputError]}
                    value={value}
                    onChangeText={onChange}
                    placeholder={placeholder}
                    placeholderTextColor={colors.muted}
                    accessibilityLabel={label}
                  />
                </View>
              ))}
            </View>
            <Text style={styles.hint}>
              {isOvertimeAllowed ? 'Lembur atau hari libur, boleh sampai 23:59 WIB.' : `Paling lambat pukul ${workEndTime} WIB.`}
            </Text>
            <View style={styles.slotRow}>
              {(isOvertimeAllowed
                ? [
                    ['08:00', '12:00'],
                    ['13:00', '17:00'],
                    ['17:00', '19:00'],
                    ['19:00', '21:00'],
                  ]
                : [
                    ['08:00', '10:00'],
                    ['10:00', '12:00'],
                    ['13:00', '15:00'],
                    ['15:00', workEndTime || '17:00'],
                  ]
              ).map(([s, e]) => {
                const on = startTime === s && endTime === e;
                return (
                  <TouchableOpacity
                    key={`${s}-${e}`}
                    onPress={() => {
                      void select();
                      setStartTime(s);
                      setEndTime(e);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[styles.slot, on && styles.slotOn]}
                  >
                    <Text style={[styles.slotText, on && styles.slotTextOn]}>{s} - {e}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View>
            <Text style={styles.label}>Proyek atau bidang tugas (opsional)</Text>
            <TextInput
              style={styles.input}
              value={selectedProject}
              onChangeText={setSelectedProject}
              placeholder="Contoh: Perawatan gedung"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Proyek atau bidang tugas"
            />
          </View>

          <View>
            <Text style={styles.label}>Foto kegiatan (opsional)</Text>
            {photoUri ? (
              <View style={styles.attachedRow}>
                <Image source={{ uri: photoUri }} style={styles.attachedPhoto} />
                <Text style={styles.attachedName} numberOfLines={1}>{photoName}</Text>
                <TouchableOpacity
                  onPress={() => {
                    void select();
                    setPhotoUri(null);
                    setPhotoName('');
                  }}
                  style={styles.entryAction}
                  accessibilityRole="button"
                >
                  <Text style={[styles.link, { color: colors.danger }]}>Hapus foto</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.formRow}>
                <Button title="Ambil foto" icon="camera" variant="outline" fullWidth={false} style={{ flex: 1 }} onPress={handleTakePhoto} />
                <Button title="Dari galeri" icon="image" variant="outline" fullWidth={false} style={{ flex: 1 }} onPress={handlePickGallery} />
              </View>
            )}
            <Text style={styles.hint}>Lokasi Anda saat ini ikut tersimpan bersama catatan ini.</Text>
          </View>

          {/* Di dekat tombol: di atas form pesannya tergulung keluar layar */}
          {formError && <Text style={styles.formError} accessibilityRole="alert">{formError}</Text>}

          <View style={styles.formRow}>
            <Button title="Batal" variant="outline" fullWidth={false} style={{ flex: 1 }} onPress={() => setIsModalOpen(false)} />
            <Button title="Simpan" loading={submitting} fullWidth={false} style={{ flex: 2 }} onPress={handleSubmit} />
          </View>
        </View>
      </Modal>

      <Modal visible={!!previewPhotoUrl} onClose={() => setPreviewPhotoUrl(null)} title="Foto kegiatan">
        {previewPhotoUrl && (
          <Image source={{ uri: previewPhotoUrl }} style={styles.fullPhoto} resizeMode="contain" />
        )}
      </Modal>

      {/* Modal Kamera Pengambilan Foto Langsung */}
      <CameraModal
        visible={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onConfirmPhoto={(capturedUri) => {
          setPhotoUri(capturedUri);
          setPhotoName(`kegiatan_${Date.now()}.jpg`);
          setIsCameraOpen(false);
        }}
        attendanceTypeLabel="Foto kegiatan"
        stamp={{ title: 'Foto kegiatan', color: colors.primary, place: selectedProject.trim() || 'Kegiatan kerja', name: user.fullName }}
      />

      {/* Confirm Dialog Hapus */}
      <ConfirmDialog
        visible={showDeleteConfirm}
        onClose={() => {
          setShowDeleteConfirm(false);
          setDeleteTargetId(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Hapus catatan kegiatan?"
        message="Catatan ini akan dihapus dan jam kerjanya tidak dihitung lagi."
        confirmText="Hapus"
        cancelText="Batal"
        icon="trash-2"
        variant="danger"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md },
  split: { flex: 1, flexDirection: 'row', width: '100%', maxWidth: 1180, alignSelf: 'center', paddingHorizontal: 32, gap: 56 },
  headerWide: { width: 460, alignSelf: 'flex-start', paddingHorizontal: 0, paddingTop: 40 },
  scrollListWide: { maxWidth: undefined, paddingHorizontal: 0, paddingTop: 40 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: fontSize.xxl, fontWeight: '600', color: colors.ink },
  dateRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, marginHorizontal: -10 },
  stepDayBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dateTextWrap: { flex: 1, alignItems: 'center' },
  dateText: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  link: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },

  weekStrip: { flexDirection: 'row', gap: 4, marginTop: spacing.xs },
  weekDay: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  weekDayToday: { borderColor: colors.primary },
  weekDaySelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  weekDayName: { fontSize: fontSize.xs, color: colors.muted },
  weekDayNum: { fontSize: fontSize.lg, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  weekDayHours: { fontSize: fontSize.xs, color: colors.muted, fontVariant: ['tabular-nums'] },
  hoursText: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, marginTop: spacing.md },
  hoursValue: { fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },

  scrollList: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: spacing.lg, paddingBottom: 40 },
  loadingBox: { padding: 30, alignItems: 'center', gap: 8 },
  emptyTitle: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  emptyDesc: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, marginTop: 4 },

  listCard: { paddingVertical: 0 },
  entry: { flexDirection: 'row', paddingTop: spacing.lg, paddingBottom: spacing.xs },
  entryRule: { borderTopWidth: 1, borderTopColor: colors.border },
  entryTime: { width: 64 },
  entryStart: { fontSize: fontSize.md, lineHeight: 24, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  entryEnd: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, fontVariant: ['tabular-nums'] },
  entryBody: { flex: 1, minWidth: 0 },
  entryDesc: { fontSize: fontSize.md, lineHeight: 24, color: colors.ink },
  entryMeta: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  entryPhoto: { width: 132, height: 88, borderRadius: radius.sm, marginTop: spacing.sm, backgroundColor: colors.surfaceSoft },
  entryActions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg },
  entryAction: { minHeight: 44, justifyContent: 'center' },

  form: { gap: spacing.lg },
  formDate: { fontSize: fontSize.sm, color: colors.muted },
  formRow: { flexDirection: 'row', gap: spacing.sm },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: spacing.xs },
  hint: { fontSize: fontSize.xs, lineHeight: 19, color: colors.muted, marginTop: spacing.xs },
  input: {
    minHeight: touch.inputMinHeight,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: fontSize.md,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  inputMultiline: { minHeight: 92, textAlignVertical: 'top' },
  inputTime: { width: '100%', fontVariant: ['tabular-nums'] },
  inputError: { borderColor: colors.danger },
  slotRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: spacing.sm },
  slot: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  slotOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  slotText: { fontSize: fontSize.sm, color: colors.ink, fontVariant: ['tabular-nums'] },
  slotTextOn: { color: colors.primaryDark, fontWeight: '600' },
  attachedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  attachedPhoto: { width: 52, height: 52, borderRadius: radius.sm },
  attachedName: { flex: 1, fontSize: fontSize.sm, color: colors.ink },
  formError: { fontSize: fontSize.sm, lineHeight: 22, fontWeight: '500', color: colors.dangerInk },
  fullPhoto: { width: '100%', height: 320, borderRadius: radius.md },
});
