import React, { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { IconButton } from '../ui/IconButton';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Modal } from '../ui/Modal';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { select } from '../../services/feedbackService';
import { todayWIB } from '../../utils/dates';
import { formatTimeInput, maxOvertimeHours, overtimeHours } from '../../utils/time';
import { checkLeaveQuota } from '../../utils/payroll';
import { t } from '../../i18n';

const CAL_MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const CAL_MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

const toDateKey = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const parseDateKey = (key: string): { y: number; m: number; d: number } | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(key || '');
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) };
};

const formatDisplayDate = (key: string): string => {
  const p = parseDateKey(key);
  if (!p) return key;
  return `${p.d} ${CAL_MONTH_SHORT[p.m]} ${p.y}`;
};

const TELAT_REASON_OPTIONS = [
  'Macet',
  'Ban bocor / tambal ban',
  'Kendaraan mogok',
  'Keperluan mendadak',
];

const KINDS = [
  { key: 'izin', label: 'Izin' },
  { key: 'sakit', label: 'Sakit' },
  { key: 'telat', label: 'Telat' },
  { key: 'lembur', label: 'Lembur' },
] as const;

type ErrorField = 'reason' | 'time' | 'date';

interface LeaveRequestFormProps {
  initialCategory?: 'izin' | 'sakit' | 'lembur' | 'telat';
  onCategoryChange: (category: 'izin' | 'sakit' | 'lembur' | 'telat') => void;
  onSubmit: (data: {
    startDate: string;
    endDate: string;
    reason: string;
    documentUrl?: string;
  }) => void;
  /** Kosong: form tampil di samping daftar (laptop), tanpa tombol kembali. */
  onBack?: () => void;
  loading?: boolean;
  /** Kuota cuti tahunan & yang sudah terpakai (termasuk pengajuan menunggu). */
  leaveQuota?: number;
  leaveUsedFor?: (year: number) => number;
  /** Libur menurut jadwal karyawan (tidak memotong kuota). */
  isOff?: (date: string) => boolean;
}

export const LeaveRequestForm: React.FC<LeaveRequestFormProps> = ({
  initialCategory = 'izin',
  onCategoryChange,
  onSubmit,
  onBack,
  loading = false,
  leaveQuota,
  leaveUsedFor = () => 0,
  isOff,
}) => {
  const leaveUsed = leaveUsedFor(Number(todayWIB().slice(0, 4)));
  const today = todayWIB();
  const leaveCategory = initialCategory;
  const [durationMode, setDurationMode] = useState<'full' | 'half'>('full');
  const [halfDaySession, setHalfDaySession] = useState<'pagi' | 'siang'>('pagi');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [overtimeStart, setOvertimeStart] = useState('17:00');
  const [overtimeEnd, setOvertimeEnd] = useState('20:00');
  const [arrivalTime, setArrivalTime] = useState('09:00');
  const [reason, setReason] = useState('');
  const [telatCustomReason, setTelatCustomReason] = useState(false);
  const [attachedUri, setAttachedUri] = useState<string | undefined>(undefined);
  const [attachedName, setAttachedName] = useState<string>('');
  const [pickerFor, setPickerFor] = useState<'start' | 'end' | null>(null);
  const [pickerYear, setPickerYear] = useState(() => new Date().getFullYear());
  const [pickerMonth, setPickerMonth] = useState(() => new Date().getMonth());

  const [error, setError] = useState<{ field: ErrorField; text: string } | null>(null);

  useEffect(() => {
    setError(null);
  }, [reason, startDate, endDate, arrivalTime, overtimeStart, overtimeEnd, durationMode]);

  // Dialog untuk memberi tahu, teks di kolomnya supaya tetap terlihat setelah dialog ditutup.
  const reject = (field: ErrorField, title: string, text: string) => {
    setError({ field, text });
    Alert.alert(title, text);
  };

  const openPicker = (which: 'start' | 'end') => {
    select();
    const current = which === 'start' ? startDate : endDate;
    const p = parseDateKey(current);
    const now = new Date();
    setPickerYear(p ? p.y : now.getFullYear());
    setPickerMonth(p ? p.m : now.getMonth());
    setPickerFor(which);
  };

  const handlePickDay = (day: number) => {
    select();
    const picked = toDateKey(pickerYear, pickerMonth, day);
    if (durationMode === 'half') {
      setStartDate(picked);
      setEndDate(picked);
    } else if (pickerFor === 'start') {
      setStartDate(picked);
      // Kalau tanggal mulai melewati tanggal sampai, geser tanggal sampai ikut maju.
      if (picked > endDate) setEndDate(picked);
    } else if (pickerFor === 'end') {
      setEndDate(picked);
      // Kalau tanggal sampai mundur melewati tanggal mulai, geser tanggal mulai ikut mundur.
      if (picked < startDate) setStartDate(picked);
    }
    setPickerFor(null);
  };

  const handlePickTelatReason = (value: string) => {
    select();
    if (value === '__custom__') {
      setTelatCustomReason(true);
      if (!telatCustomReason) setReason('');
    } else {
      setTelatCustomReason(false);
      setReason(value);
    }
  };

  const handlePickDocument = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'application/pdf'],
        copyToCacheDirectory: true,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        const asset = res.assets[0];
        setAttachedUri(asset.uri);
        setAttachedName(asset.name);
      }
    } catch {
      const imgRes = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
      });

      if (!imgRes.canceled && imgRes.assets[0]?.uri) {
        setAttachedUri(imgRes.assets[0].uri);
        setAttachedName('Surat_Keterangan.jpg');
      }
    }
  };

  const handleSubmit = () => {
    if (!reason.trim()) {
      reject(
        'reason',
        leaveCategory === 'lembur'
          ? 'Pekerjaan lembur belum diisi'
          : leaveCategory === 'telat'
          ? 'Alasan telat belum diisi'
          : 'Alasan belum diisi',
        leaveCategory === 'lembur'
          ? 'Tuliskan pekerjaan yang akan Anda lakukan saat lembur.'
          : leaveCategory === 'telat'
          ? 'Pilih salah satu alasan atau tulis alasan Anda sendiri.'
          : 'Tuliskan alasan pengajuan Anda.'
      );
      return;
    }

    if (leaveCategory === 'telat') {
      const timeMatch = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/.exec(arrivalTime.trim());
      if (!timeMatch) {
        reject('time', 'Jam tidak valid', 'Isi perkiraan jam datang dengan format HH:MM, contoh 09:30.');
        return;
      }
      const normalizedTime = `${String(Number(timeMatch[1])).padStart(2, '0')}:${timeMatch[2]}`;
      const fullReason = `[TELAT ${normalizedTime}] ${reason.trim()}`;

      onSubmit({
        startDate,
        endDate: startDate,
        reason: fullReason,
        documentUrl: attachedUri,
      });
      return;
    }

    if (leaveCategory === 'lembur') {
      const hours = overtimeHours(overtimeStart, overtimeEnd);
      if (!hours) {
        reject('time', 'Jam tidak valid', 'Isi jam lembur dengan format HH:MM, contoh 17:00, dan jam selesai harus setelah jam mulai.');
        return;
      }
      const max = maxOvertimeHours(!!isOff?.(startDate));
      if (hours > max) {
        reject('time', 'Lembur terlalu lama', `Lembur maksimal ${max} jam di ${max === 4 ? 'hari kerja' : 'hari libur'}. Pengajuan ini ${hours} jam.`);
        return;
      }
      const fullReason = `[LEMBUR] ${overtimeStart} - ${overtimeEnd} (${hours} Jam) | ${reason.trim()}`;

      onSubmit({
        startDate,
        endDate: startDate,
        reason: fullReason,
        documentUrl: undefined,
      });
      return;
    }

    if (durationMode === 'full' && endDate < startDate) {
      reject('date', 'Tanggal tidak valid', 'Tanggal selesai izin tidak boleh lebih awal dari tanggal mulai.');
      return;
    }

    if (leaveCategory === 'izin' && leaveQuota != null) {
      const quotaError = checkLeaveQuota(
        startDate, durationMode === 'half' ? startDate : endDate, durationMode === 'half', leaveQuota, leaveUsedFor, isOff
      );
      if (quotaError) {
        reject('date', 'Kuota cuti tidak cukup', quotaError);
        return;
      }
    }

    const tag = durationMode === 'half'
      ? `[${leaveCategory.toUpperCase()} - SETENGAH HARI (${halfDaySession.toUpperCase()})]`
      : `[${leaveCategory.toUpperCase()}]`;

    const fullReason = `${tag} ${reason.trim()}`;

    onSubmit({
      startDate,
      endDate: durationMode === 'half' ? startDate : endDate,
      reason: fullReason,
      documentUrl: attachedUri,
    });
  };

  const overtimeTotal = overtimeHours(overtimeStart, overtimeEnd);

  const renderError = (field: ErrorField) =>
    error?.field === field ? <Text style={styles.error} accessibilityRole="alert">{error.text}</Text> : null;

  const renderDateField = (label: string, which: 'start' | 'end', value: string) => (
    <View style={styles.dateCol}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => openPicker(which)}
        style={[styles.dateButton, error?.field === 'date' && styles.inputError]}
        accessibilityRole="button"
        accessibilityLabel={t(`${label}, ${formatDisplayDate(value)}`)}
      >
        <Text style={styles.dateValue}>{formatDisplayDate(value)}</Text>
        <Feather name="calendar" size={18} color={colors.muted} />
      </TouchableOpacity>
    </View>
  );

  const renderTimeField = (label: string, value: string, onChange: (v: string) => void, placeholder: string) => (
    <View style={styles.dateCol}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, styles.inputTime, error?.field === 'time' && styles.inputError]}
        value={value}
        onChangeText={(t) => onChange(formatTimeInput(t))}
        keyboardType="number-pad"
        maxLength={5}
        placeholder={placeholder}
        accessibilityLabel={label}
      />
    </View>
  );

  const renderChoice = (label: string, selected: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={label}
      activeOpacity={0.8}
      onPress={onPress}
      style={[styles.choice, selected && styles.choiceOn]}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
    >
      <Text style={[styles.choiceText, selected && styles.choiceTextOn]}>{label}</Text>
      {selected && <Feather name="check" size={20} color={colors.primary} />}
    </TouchableOpacity>
  );

  const renderSlot = (label: string, selected: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={label}
      activeOpacity={0.8}
      onPress={() => {
        select();
        onPress();
      }}
      style={[styles.slot, selected && styles.choiceOn]}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text style={[styles.slotText, selected && styles.choiceTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  const renderReasonInput = (placeholder: string) => (
    <TextInput
      style={[styles.input, styles.textArea, error?.field === 'reason' && styles.inputError]}
      value={reason}
      onChangeText={setReason}
      multiline
      numberOfLines={4}
      placeholder={placeholder}
      textAlignVertical="top"
      accessibilityLabel={leaveCategory === 'lembur' ? 'Pekerjaan yang akan dilakukan' : 'Alasan'}
    />
  );

  const renderAttachment = (label: string) => (
    <View>
      <Text style={styles.label}>{label} (opsional)</Text>
      {attachedUri ? (
        <View style={styles.attachedRow}>
          {/\.(png|jpe?g|webp|gif)$/i.test(attachedName || '') || attachedUri.startsWith('data:image') ? (
            <Image source={{ uri: attachedUri }} style={styles.attachedThumb} />
          ) : (
            <Feather name="file-text" size={22} color={colors.muted} />
          )}
          <Text style={styles.attachedName} numberOfLines={1}>{attachedName || 'Berkas terlampir'}</Text>
          <IconButton icon="trash-2" danger label="Hapus berkas" onPress={() => setAttachedUri(undefined)} />
        </View>
      ) : (
        <>
          <Button title="Pilih berkas" icon="paperclip" variant="outline" onPress={handlePickDocument} />
          <Text style={styles.hint}>Foto (JPG atau PNG) atau PDF.</Text>
        </>
      )}
    </View>
  );

  return (
    <View style={styles.page}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, !onBack && styles.beside]}
        keyboardShouldPersistTaps="handled"
      >
        {onBack && (
          <TouchableOpacity activeOpacity={0.7} onPress={onBack} disabled={loading} style={styles.back} accessibilityRole="button">
            <Feather name="arrow-left" size={20} color={colors.primaryDark} />
            <Text style={styles.backText}>Kembali</Text>
          </TouchableOpacity>
        )}
        <Text style={styles.title} accessibilityRole="header">
          {leaveCategory === 'lembur'
            ? 'Ajukan lembur'
            : leaveCategory === 'telat'
            ? 'Ajukan izin telat'
            : leaveCategory === 'sakit'
            ? 'Ajukan izin sakit'
            : 'Ajukan izin atau cuti'}
        </Text>
        <View style={styles.kinds} accessibilityRole="tablist">
          {KINDS.map(({ key, label }) => {
            const on = key === leaveCategory;
            return (
              <TouchableOpacity
                key={key}
                disabled={loading}
                onPress={() => {
                  select();
                  onCategoryChange(key);
                }}
                style={[styles.kind, on && styles.kindOn]}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.kindText, on && styles.kindTextOn]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {leaveCategory === 'izin' && leaveQuota != null && (
          <Text style={styles.subtitle}>
            Sisa cuti tahun ini {Math.max(0, leaveQuota - leaveUsed)} dari {leaveQuota} hari.
          </Text>
        )}

        <Card style={styles.form}>
          {leaveCategory === 'lembur' ? (
            <>
              <View style={styles.dateRow}>{renderDateField('Tanggal lembur', 'start', startDate)}</View>

              <View>
                <View style={styles.dateRow}>
                  {renderTimeField('Jam mulai', overtimeStart, setOvertimeStart, '17:00')}
                  {renderTimeField('Jam selesai', overtimeEnd, setOvertimeEnd, '20:00')}
                </View>
                {renderError('time')}
                <View style={styles.slotRow}>
                  {[
                    ['17:00', '19:00'],
                    ['17:00', '20:00'],
                    ['17:00', '21:00'],
                    ['18:00', '21:00'],
                  ].map(([s, e]) =>
                    renderSlot(`${s} - ${e}`, overtimeStart === s && overtimeEnd === e, () => {
                      setOvertimeStart(s);
                      setOvertimeEnd(e);
                    })
                  )}
                </View>
                {overtimeTotal ? (
                  <Text style={styles.total}>
                    Total <Text style={styles.totalValue}>{String(overtimeTotal).replace('.', ',')} jam</Text>, batasnya{' '}
                    {maxOvertimeHours(!!isOff?.(startDate))} jam pada tanggal ini.
                  </Text>
                ) : null}
              </View>

              <View>
                <Text style={styles.label}>Pekerjaan yang akan dilakukan</Text>
                {renderReasonInput('Contoh: Mengawasi pengecoran lantai 2')}
                {renderError('reason')}
              </View>
            </>
          ) : leaveCategory === 'telat' ? (
            <>
              <View style={styles.dateRow}>{renderDateField('Tanggal', 'start', startDate)}</View>

              <View>
                <Text style={styles.label}>Perkiraan jam sampai di kantor</Text>
                <TextInput
                  style={[styles.input, styles.inputTime, error?.field === 'time' && styles.inputError]}
                  value={arrivalTime}
                  onChangeText={setArrivalTime}
                  placeholder="09:00"
                  keyboardType="numbers-and-punctuation"
                  accessibilityLabel="Perkiraan jam sampai di kantor"
                />
                {renderError('time')}
                <View style={styles.slotRow}>
                  {['08:30', '09:00', '09:30', '10:00', '11:00'].map((t) =>
                    renderSlot(t, arrivalTime === t, () => setArrivalTime(t))
                  )}
                </View>
              </View>

              <View accessibilityRole="radiogroup">
                <Text style={styles.label}>Alasan telat</Text>
                <View style={styles.choiceCol}>
                  {TELAT_REASON_OPTIONS.map((option) =>
                    renderChoice(option, !telatCustomReason && reason === option, () => handlePickTelatReason(option))
                  )}
                  {renderChoice('Alasan lain', telatCustomReason, () => handlePickTelatReason('__custom__'))}
                  {telatCustomReason && renderReasonInput('Tulis alasan Anda')}
                </View>
                {renderError('reason')}
              </View>

              {renderAttachment('Bukti pendukung')}
            </>
          ) : (
            <>
              <View accessibilityRole="radiogroup">
                <Text style={styles.label}>Berapa lama?</Text>
                <View style={styles.choiceCol}>
                  {renderChoice('Seharian penuh', durationMode === 'full', () => {
                    select();
                    setDurationMode('full');
                  })}
                  {renderChoice('Setengah hari', durationMode === 'half', () => {
                    select();
                    setDurationMode('half');
                    setEndDate(startDate);
                  })}
                </View>
              </View>

              {durationMode === 'half' && (
                <View accessibilityRole="radiogroup">
                  <Text style={styles.label}>Izin di bagian hari yang mana?</Text>
                  <View style={styles.choiceCol}>
                    {renderChoice('Izin pagi, masuk siang', halfDaySession === 'pagi', () => {
                      select();
                      setHalfDaySession('pagi');
                    })}
                    {renderChoice('Masuk pagi, izin siang', halfDaySession === 'siang', () => {
                      select();
                      setHalfDaySession('siang');
                    })}
                  </View>
                  <Text style={styles.hint}>Setelah disetujui, Anda tetap bisa absen untuk sesi kerja yang Anda hadiri.</Text>
                </View>
              )}

              <View>
                {durationMode === 'half' ? (
                  <View style={styles.dateRow}>{renderDateField('Tanggal', 'start', startDate)}</View>
                ) : (
                  <View style={styles.dateRow}>
                    {renderDateField('Mulai tanggal', 'start', startDate)}
                    {renderDateField('Sampai tanggal', 'end', endDate)}
                  </View>
                )}
                {renderError('date')}
              </View>

              <View>
                <Text style={styles.label}>Alasan</Text>
                {renderReasonInput(
                  leaveCategory === 'sakit'
                    ? 'Contoh: Demam, disarankan dokter untuk istirahat'
                    : 'Contoh: Ada keperluan keluarga di luar kota'
                )}
                {renderError('reason')}
              </View>

              {renderAttachment(leaveCategory === 'sakit' ? 'Surat dokter atau resep' : 'Berkas pendukung')}
            </>
          )}

          <View>
            <Button
              title={leaveCategory === 'lembur' ? 'Kirim pengajuan lembur' : leaveCategory === 'telat' ? 'Kirim izin telat' : 'Kirim pengajuan'}
              loading={loading}
              disabled={loading}
              onPress={handleSubmit}
            />
            <Text style={[styles.hint, { textAlign: 'center' }]}>
              {leaveCategory === 'telat'
                ? 'Menunggu persetujuan admin cabang. Anda tetap bisa absen masuk.'
                : 'Pengajuan akan menunggu persetujuan admin cabang.'}
            </Text>
          </View>
        </Card>
      </ScrollView>

      <Modal
        visible={pickerFor !== null}
        onClose={() => setPickerFor(null)}
        title={
          leaveCategory === 'lembur' || leaveCategory === 'telat' || durationMode === 'half'
            ? 'Pilih tanggal'
            : pickerFor === 'start'
            ? 'Pilih tanggal mulai'
            : 'Pilih tanggal selesai'
        }
      >
        <View style={styles.calNav}>
          <TouchableOpacity
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('Bulan sebelumnya')}
            onPress={() => {
              select();
              const d = new Date(pickerYear, pickerMonth - 1, 1);
              setPickerYear(d.getFullYear());
              setPickerMonth(d.getMonth());
            }}
            style={styles.calNavBtn}
          >
            <Feather name="chevron-left" size={22} color={colors.ink} />
          </TouchableOpacity>
          <Text style={styles.calNavTitle}>
            {CAL_MONTH_NAMES[pickerMonth]} {pickerYear}
          </Text>
          <TouchableOpacity
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('Bulan berikutnya')}
            onPress={() => {
              select();
              const d = new Date(pickerYear, pickerMonth + 1, 1);
              setPickerYear(d.getFullYear());
              setPickerMonth(d.getMonth());
            }}
            style={styles.calNavBtn}
          >
            <Feather name="chevron-right" size={22} color={colors.ink} />
          </TouchableOpacity>
        </View>

        <View style={styles.calGrid}>
          {['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map((lbl, idx) => (
            <Text key={lbl} style={[styles.calWeekText, (idx === 0 || idx === 6) && { color: colors.dangerInk }]}>{lbl}</Text>
          ))}
          {(() => {
            const firstDay = new Date(pickerYear, pickerMonth, 1).getDay();
            const daysInMonth = new Date(pickerYear, pickerMonth + 1, 0).getDate();
            const activeKey = pickerFor === 'start' ? startDate : endDate;
            const cells: Array<number | null> = [];
            for (let i = 0; i < firstDay; i++) cells.push(null);
            for (let d = 1; d <= daysInMonth; d++) cells.push(d);
            return cells.map((day, idx) => {
              if (day === null) {
                return <View key={`e-${idx}`} style={styles.calCell} />;
              }
              const key = toDateKey(pickerYear, pickerMonth, day);
              const isActive = key === activeKey;
              const weekday = new Date(pickerYear, pickerMonth, day).getDay();
              const isWeekend = weekday === 0 || weekday === 6;
              return (
                <View key={`d-${day}`} style={styles.calCell}>
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => handlePickDay(day)}
                    accessibilityRole="button"
                    accessibilityLabel={t(formatDisplayDate(key))}
                    accessibilityState={{ selected: isActive }}
                    style={[styles.calDay, key === today && styles.calDayToday, isActive && styles.calDayActive]}
                  >
                    <Text style={[styles.calDayText, isWeekend && { color: colors.dangerInk }, isActive && styles.calDayTextActive]}>
                      {day}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            });
          })()}
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: spacing.lg, paddingBottom: 40, maxWidth: 560, width: '100%', alignSelf: 'center' },
  beside: { maxWidth: undefined, paddingHorizontal: 0, paddingTop: 40 },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 44 },
  backText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },
  title: { fontSize: fontSize.xxl, fontWeight: '600', color: colors.ink },
  kinds: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, marginTop: spacing.sm, marginBottom: spacing.md },
  kind: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: 'transparent', marginBottom: -1 },
  kindOn: { borderBottomColor: colors.primary },
  kindText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.muted },
  kindTextOn: { color: colors.primaryDark, fontWeight: '600' },
  subtitle: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, marginTop: 2 },
  form: { marginTop: spacing.md, gap: spacing.xl },

  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: spacing.xs },
  hint: { fontSize: fontSize.xs, lineHeight: 19, color: colors.muted, marginTop: spacing.xs },
  error: { fontSize: fontSize.sm, lineHeight: 22, fontWeight: '500', color: colors.dangerInk, marginTop: spacing.xs },
  input: {
    minHeight: touch.inputMinHeight,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: fontSize.md,
    color: colors.ink,
  },
  inputTime: { width: '100%', fontVariant: ['tabular-nums'] },
  inputError: { borderColor: colors.danger },
  textArea: { minHeight: 104 },

  dateRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  dateCol: { flexGrow: 1, flexBasis: 130, minWidth: 0 },
  dateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: touch.inputMinHeight,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: 12,
  },
  dateValue: { flex: 1, fontSize: fontSize.md, color: colors.ink, fontVariant: ['tabular-nums'] },

  choiceCol: { gap: 8 },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: touch.buttonMinHeight,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  choiceOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  choiceText: { flex: 1, fontSize: fontSize.md, color: colors.ink },
  choiceTextOn: { color: colors.primaryDark, fontWeight: '600' },

  slotRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: spacing.sm },
  slot: {
    flexGrow: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  slotText: { fontSize: fontSize.sm, color: colors.ink, fontVariant: ['tabular-nums'] },
  total: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, marginTop: spacing.sm },
  totalValue: { fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },

  attachedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52 },
  attachedThumb: { width: 52, height: 52, borderRadius: radius.sm },
  attachedName: { flex: 1, fontSize: fontSize.sm, color: colors.ink },

  calNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xs },
  calNavBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  calNavTitle: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calWeekText: { width: '14.28%', textAlign: 'center', paddingVertical: 6, fontSize: fontSize.xs, fontWeight: '500', color: colors.muted },
  calCell: { width: '14.28%', height: 48, padding: 1 },
  calDay: { flex: 1, borderRadius: radius.sm, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  calDayToday: { borderColor: colors.primary },
  calDayActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  calDayText: { fontSize: fontSize.md, color: colors.ink, fontVariant: ['tabular-nums'] },
  calDayTextActive: { color: '#FFFFFF', fontWeight: '600' },
});
