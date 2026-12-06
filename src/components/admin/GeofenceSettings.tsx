import React, { useEffect, useRef, useState } from 'react';
import {
  Platform,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { IconButton } from '../ui/IconButton';
import { OfficeSettings } from '../../types/attendance';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { MapView } from '../ui/MapView';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { getCurrentLocation } from '../../services/locationService';
import { Feather } from '@expo/vector-icons';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { select, succeed, fail } from '../../services/feedbackService';
import { formatTimeInput, officeHoursError, startTimeChange } from '../../utils/time';
import { SelectDropdown } from '../ui/SelectDropdown';
import { AttendanceService } from '../../services/attendanceService';
import { t } from '../../i18n';

interface OfficeManagerProps {
  offices: OfficeSettings[];
  onAdd: (params: {
    officeName: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    color?: string;
    workStartTime?: string;
    workEndTime?: string;
    lateDeadline?: string;
    address?: string;
  }) => Promise<{ success: boolean; message: string }>;
  onUpdate: (
    id: string,
    params: {
      officeName: string;
      latitude: number;
      longitude: number;
      radiusMeters: number;
      color?: string;
      workStartTime?: string;
      workEndTime?: string;
      lateDeadline?: string;
      address?: string;
    }
  ) => Promise<{ success: boolean; message: string }>;
  onDelete: (id: string) => Promise<{ success: boolean; message: string }>;
  /** Perusahaan admin, untuk pengaturan batas absen masuk lebih awal. */
  companyId?: string;
}

const EARLY_OPTIONS = [
  { value: '15', label: '15 menit sebelum jam masuk' },
  { value: '30', label: '30 menit sebelum jam masuk' },
  { value: '60', label: '1 jam sebelum jam masuk' },
  { value: '120', label: '2 jam sebelum jam masuk' },
  { value: 'none', label: 'Tanpa batas' },
];

const EMPTY_FORM = {
  officeName: '',
  latitude: '',
  longitude: '',
  radiusMeters: '150',
  color: '#2196F3',
  workStartTime: '08:00',
  workEndTime: '17:00',
  lateDeadline: '10:00',
  address: '',
};

export const OFFICE_COLORS = ['#2196F3', '#16A34A', '#EA580C', '#7C3AED', '#0D9488', '#DC2626'];

function normalizeTimeString(t?: string): string | null {
  if (!t) return null;
  let clean = t.trim().replace('.', ':');
  if (/^\d:\d{2}$/.test(clean)) {
    clean = '0' + clean;
  }
  if (/^([01]\d|2[0-3]):([0-5]\d)$/.test(clean)) {
    return clean;
  }
  return null;
}

export const GeofenceSettings: React.FC<OfficeManagerProps> = ({
  companyId,
  offices,
  onAdd,
  onUpdate,
  onDelete,
}) => {
  const [earlyValue, setEarlyValue] = useState('30');
  const [earlyMsg, setEarlyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    AttendanceService.getEarlyCheckinMinutes(companyId)
      .then((m) => setEarlyValue(m == null ? 'none' : String(m)))
      .catch(() => {});
  }, [companyId]);
  const saveEarly = async (v: string) => {
    const prev = earlyValue;
    setEarlyValue(v);
    setEarlyMsg(null);
    if (!companyId) return setEarlyMsg({ ok: false, text: 'Akun admin belum terhubung ke perusahaan.' });
    try {
      await AttendanceService.setEarlyCheckinMinutes(companyId, v === 'none' ? null : Number(v));
      setEarlyMsg({ ok: true, text: 'Tersimpan.' });
    } catch (e: any) {
      setEarlyValue(prev);
      setEarlyMsg({ ok: false, text: 'Gagal menyimpan: ' + (e?.message || e) });
    }
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(offices.length === 0);
  const [form, setForm] = useState(EMPTY_FORM);
  const [addressQuery, setAddressQuery] = useState('');
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fetchingGps, setFetchingGps] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [optimisticallyRemoved, setOptimisticallyRemoved] = useState<string[]>([]);
  const [officeToDelete, setOfficeToDelete] = useState<OfficeSettings | null>(null);
  const [globalStart, setGlobalStart] = useState(() => offices[0]?.workStartTime || '08:00');
  const [globalEnd, setGlobalEnd] = useState(() => offices[0]?.workEndTime || '17:00');
  const [globalLate, setGlobalLate] = useState(() => offices[0]?.lateDeadline || '10:00');
  const [savingGlobalHours, setSavingGlobalHours] = useState(false);
  const hasInitializedHours = useRef(false);
  const [feedbackDialog, setFeedbackDialog] = useState<{
    title: string;
    message: string;
    variant: 'primary' | 'danger';
  } | null>(null);

  useEffect(() => {
    setOptimisticallyRemoved([]);
    // Inisialisasi jam global HANYA saat data pertama kali dimuat.
    // Mencegah input ter-reset kembali ke default saat background polling 10 detik berjalan.
    if (!hasInitializedHours.current && offices.length > 0 && offices[0]) {
      if (offices[0].workStartTime) setGlobalStart(offices[0].workStartTime);
      if (offices[0].workEndTime) setGlobalEnd(offices[0].workEndTime);
      if (offices[0].lateDeadline) setGlobalLate(offices[0].lateDeadline);
      hasInitializedHours.current = true;
    }
  }, [offices]);

  const handleSaveGlobalHours = async () => {
    select();
    const cleanStart = normalizeTimeString(globalStart);
    const cleanLate = normalizeTimeString(globalLate);
    const cleanEnd = normalizeTimeString(globalEnd);

    if (!cleanStart || !cleanLate || !cleanEnd) {
      setFeedbackDialog({
        title: 'Jam belum benar',
        message: 'Tulis jam masuk, batas telat, dan jam pulang seperti 08:00 atau 17:00.',
        variant: 'danger',
      });
      return;
    }

    const hoursError = officeHoursError(cleanStart, cleanLate, cleanEnd);
    if (hoursError || visibleOffices.length === 0) {
      fail();
      setFeedbackDialog({
        title: hoursError ? 'Jam kerja belum benar' : 'Belum ada kantor',
        message: hoursError || 'Tambahkan kantor dulu, lalu simpan jam kerjanya lagi.',
        variant: 'danger',
      });
      return;
    }

    setSavingGlobalHours(true);
    try {
      for (const off of visibleOffices) {
        const res = await onUpdate(off.id, {
          officeName: off.officeName,
          latitude: off.latitude,
          longitude: off.longitude,
          radiusMeters: off.radiusMeters,
          color: off.color,
          workStartTime: cleanStart,
          workEndTime: cleanEnd,
          lateDeadline: cleanLate,
          address: off.address,
        });
        if (!res.success) throw new Error(`${off.officeName}: ${res.message}`);
      }
      setGlobalStart(cleanStart);
      setGlobalEnd(cleanEnd);
      setGlobalLate(cleanLate);
      succeed();
      setFeedbackDialog({
        title: 'Jam kerja disimpan',
        message: `Semua kantor sekarang masuk ${cleanStart}, telat setelah ${cleanLate}, dan pulang ${cleanEnd} WIB.`,
        variant: 'primary',
      });
    } catch (err: any) {
      fail();
      setFeedbackDialog({
        title: 'Gagal menyimpan',
        message: err?.message || 'Jam kerja gagal disimpan.',
        variant: 'danger',
      });
    } finally {
      setSavingGlobalHours(false);
    }
  };

  const visibleOffices = offices.filter((office) => !optimisticallyRemoved.includes(office.id));
  const editing = editingId ? visibleOffices.find((o) => o.id === editingId) ?? null : null;

  useEffect(() => {
    if (editing) {
      setForm({
        officeName: editing.officeName,
        latitude: editing.latitude.toString(),
        longitude: editing.longitude.toString(),
        radiusMeters: editing.radiusMeters.toString(),
        color: editing.color || '#2196F3',
        workStartTime: editing.workStartTime || '08:00',
        workEndTime: editing.workEndTime || '17:00',
        lateDeadline: editing.lateDeadline || '10:00',
        address: editing.address || '',
      });
      setAddressQuery(editing.address || '');
    }
  }, [editingId]);

  const latNum = parseFloat(form.latitude);
  const lngNum = parseFloat(form.longitude);
  const radNum = parseInt(form.radiusMeters, 10);
  const previewLat = isFinite(latNum) ? latNum : (editing?.latitude ?? visibleOffices[0]?.latitude ?? -6.2088);
  const previewLng = isFinite(lngNum) ? lngNum : (editing?.longitude ?? visibleOffices[0]?.longitude ?? 106.8456);
  const previewRad = Number.isInteger(radNum) && radNum > 0 ? radNum : (editing?.radiusMeters ?? 150);

  const [isCustomHours, setIsCustomHours] = useState(false);

  const handleLatChange = (text: string) => {
    // Deteksi jika user paste sepasang koordinat lengkap dari Google Maps: "-7.237564, 112.634711"
    const match = text.match(/(-?\d+\.\d{3,})\s*[,|\s]\s*(-?\d+\.\d{3,})/);
    if (match) {
      setForm((f) => ({
        ...f,
        latitude: parseFloat(match[1]).toFixed(6),
        longitude: parseFloat(match[2]).toFixed(6),
      }));
      succeed();
      return;
    }
    setForm((f) => ({ ...f, latitude: text }));
  };

  const handleLngChange = (text: string) => {
    const match = text.match(/(-?\d+\.\d{3,})\s*[,|\s]\s*(-?\d+\.\d{3,})/);
    if (match) {
      setForm((f) => ({
        ...f,
        latitude: parseFloat(match[1]).toFixed(6),
        longitude: parseFloat(match[2]).toFixed(6),
      }));
      succeed();
      return;
    }
    setForm((f) => ({ ...f, longitude: text }));
  };

  const scrollToForm = () => {
    setTimeout(() => {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const el = document.getElementById('geofence-form-card');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    }, 100);
  };

  const startAdd = () => {
    select();
    setEditingId(null);
    setForm(EMPTY_FORM);
    setAddressQuery('');
    setIsCustomHours(false);
    setShowForm(true);
    scrollToForm();
  };

  const startEdit = (office: OfficeSettings) => {
    select();
    setEditingId(office.id);
    setShowForm(true);
    setAddressQuery(office.address || '');
    const hasCustom = (office.workStartTime && office.workStartTime !== '08:00') ||
                      (office.workEndTime && office.workEndTime !== '17:00') ||
                      (office.lateDeadline && office.lateDeadline !== '10:00');
    setIsCustomHours(!!hasCustom);
    setForm({
      officeName: office.officeName,
      latitude: office.latitude.toString(),
      longitude: office.longitude.toString(),
      radiusMeters: office.radiusMeters.toString(),
      color: office.color || '#2196F3',
      workStartTime: office.workStartTime || '08:00',
      workEndTime: office.workEndTime || '17:00',
      lateDeadline: office.lateDeadline || '10:00',
      address: office.address || '',
    });
    scrollToForm();
  };

  const cancelForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setAddressQuery('');
    setShowForm(offices.length === 0);
  };

  const handleSearchAddress = async () => {
    const q = addressQuery.trim();
    if (!q) {
      setFeedbackDialog({
        title: 'Alamat belum diisi',
        message: 'Ketik nama jalan atau daerah yang ingin dicari (contoh: Jl. Western Village, Surabaya).',
        variant: 'danger',
      });
      return;
    }

    // 1. Cek jika user menempelkan koordinat langsung atau URL Google Maps (misal: -7.236417, 112.635284)
    const coordMatch = q.match(/(-?\d+\.\d{3,})\s*,\s*(-?\d+\.\d{3,})/);
    if (coordMatch) {
      const lat = parseFloat(coordMatch[1]).toFixed(6);
      const lng = parseFloat(coordMatch[2]).toFixed(6);
      setForm((f) => ({
        ...f,
        latitude: lat,
        longitude: lng,
        address: f.address || q,
      }));
      succeed();
      setFeedbackDialog({
        title: 'Koordinat terbaca',
        message: `Titik dipindahkan ke ${lat}, ${lng}.`,
        variant: 'primary',
      });
      return;
    }

    setSearchingAddress(true);

    // 2. Bangun kandidat pencarian cerdas (otomatis membersihkan No/Blok/RT yang tidak diindeks peta)
    const candidates: string[] = [q];

    const cleaned = q
      .replace(/\b(blk\.?|blok)\s*[a-z0-9\-\s\.]+(?=,|$)/gi, '')
      .replace(/\b(no\.?|nomor)\s*[0-9a-z\-\s/]+(?=,|$)/gi, '')
      .replace(/\b(rt|rw)\.?\s*\d+/gi, '')
      .replace(/\b\d{5}\b/g, '')
      .replace(/\b(komp\.?|kompleks?|ruko)\b/gi, '')
      .replace(/\beast java\b/gi, 'Jawa Timur')
      .replace(/\bwest java\b/gi, 'Jawa Barat')
      .replace(/\bcentral java\b/gi, 'Jawa Tengah')
      .replace(/\bcity\b/gi, '');

    const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
    const cleanedJoined = parts.join(', ');
    if (cleanedJoined && cleanedJoined !== q) {
      candidates.push(cleanedJoined);
    }

    if (parts.length >= 2) {
      candidates.push(`${parts[0]}, ${parts[parts.length - 1]}`);
      if (parts.length >= 3) {
        candidates.push(`${parts[0]}, ${parts[parts.length - 2]}`);
      }
    }

    const streetOnly = parts[0]?.replace(/^(jl\.?|jalan)\s+/i, '');
    if (streetOnly && parts.length >= 2) {
      candidates.push(`${streetOnly}, ${parts[parts.length - 1]}`);
    }

    try {
      let foundItem: any = null;
      for (const cand of candidates) {
        try {
          const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(cand)}&limit=1&countrycodes=id`;
          const res = await fetch(url, {
            headers: {
              'Accept': 'application/json',
              'User-Agent': 'EPresensiApp/1.0',
            },
          });
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            foundItem = data[0];
            break;
          }
        } catch {
          // Lanjut ke kandidat berikutnya
        }
      }

      if (foundItem) {
        const lat = parseFloat(foundItem.lat).toFixed(6);
        const lng = parseFloat(foundItem.lon).toFixed(6);
        setForm((f) => ({
          ...f,
          latitude: lat,
          longitude: lng,
          address: foundItem.display_name,
          officeName: f.officeName ? f.officeName : (foundItem.name || q.split(',')[0]),
        }));
        succeed();
        setFeedbackDialog({
          title: 'Lokasi ditemukan',
          message: `Titik dipindahkan ke:\n${foundItem.display_name}`,
          variant: 'primary',
        });
      } else {
        fail();
        setFeedbackDialog({
          title: 'Alamat tidak ditemukan',
          message: `Coba ketik nama jalan utama dan kotanya saja, contoh:\n"Jl. Jenderal Sudirman, Jakarta" atau "Jl. Pemuda, Surabaya".`,
          variant: 'danger',
        });
      }
    } catch {
      fail();
      setFeedbackDialog({
        title: 'Pencarian gagal',
        message: 'Tidak bisa menghubungi layanan peta. Periksa koneksi internet, lalu coba lagi.',
        variant: 'danger',
      });
    } finally {
      setSearchingAddress(false);
    }
  };

  const handleUseCurrentGps = async () => {
    setFetchingGps(true);
    const { coords, errorMsg } = await getCurrentLocation();
    setFetchingGps(false);
    if (errorMsg) {
      setFeedbackDialog({
        title: 'Lokasi Anda belum terbaca',
        message: errorMsg,
        variant: 'danger',
      });
    }
    setForm((f) => ({ ...f, latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6) }));
  };

  const handleSave = async () => {
    const lat = parseFloat(form.latitude);
    const lng = parseFloat(form.longitude);
    const rad = parseInt(form.radiusMeters, 10);
    if (!form.officeName.trim()) {
      setFeedbackDialog({
        title: 'Belum lengkap',
        message: 'Isi nama kantor dulu, contoh: Kantor Pusat atau Cabang Sidoarjo.',
        variant: 'danger',
      });
      return;
    }
    if (!isFinite(lat) || !isFinite(lng) || !Number.isInteger(rad) || rad <= 0) {
      setFeedbackDialog({
        title: 'Lokasi atau jarak belum benar',
        message: 'Periksa koordinat kantor, dan isi jarak absen dengan angka bulat dalam meter.',
        variant: 'danger',
      });
      return;
    }
    let workStart = '08:00';
    let workEnd = '17:00';
    let lateDead = '10:00';

    if (isCustomHours) {
      const cleanStart = normalizeTimeString(form.workStartTime);
      const cleanLate = normalizeTimeString(form.lateDeadline);
      const cleanEnd = normalizeTimeString(form.workEndTime);
      if (!cleanStart || !cleanLate || !cleanEnd) {
        setFeedbackDialog({
          title: 'Jam belum benar',
          message: 'Periksa jam khusus kantor ini. Tulis seperti 08:30.',
          variant: 'danger',
        });
        return;
      }
      workStart = cleanStart;
      lateDead = cleanLate;
      workEnd = cleanEnd;
    } else {
      workStart = normalizeTimeString(globalStart) || '08:00';
      lateDead = normalizeTimeString(globalLate) || '10:00';
      workEnd = normalizeTimeString(globalEnd) || '17:00';
    }

    const hoursError = officeHoursError(workStart, lateDead, workEnd);
    if (hoursError) {
      setFeedbackDialog({ title: 'Jam kerja belum benar', message: hoursError, variant: 'danger' });
      return;
    }

    setSaving(true);
    const payload = {
      officeName: form.officeName,
      latitude: lat,
      longitude: lng,
      radiusMeters: rad,
      color: form.color,
      workStartTime: workStart,
      workEndTime: workEnd,
      lateDeadline: lateDead,
      address: form.address || undefined,
    };
    const res = editingId
      ? await onUpdate(editingId, payload)
      : await onAdd(payload);
    setSaving(false);
    if (res.success) succeed();
    else fail();
    setFeedbackDialog({
      title: res.success ? 'Berhasil' : 'Gagal',
      message: res.message,
      variant: res.success ? 'primary' : 'danger',
    });
    if (res.success) {
      setEditingId(null);
      setForm(EMPTY_FORM);
      setAddressQuery('');
      setShowForm(false);
    }
  };

  const handleDelete = (office: OfficeSettings) => {
    select();
    setOfficeToDelete(office);
  };

  const confirmDeleteOffice = async () => {
    if (!officeToDelete) return;
    const target = officeToDelete;
    setOfficeToDelete(null);
    setDeletingId(target.id);
    const res = await onDelete(target.id);
    setDeletingId(null);
    if (res.success) {
      setOptimisticallyRemoved((current) => current.includes(target.id) ? current : [...current, target.id]);
      if (editingId === target.id) {
        setEditingId(null);
        setForm(EMPTY_FORM);
        setShowForm(false);
      }
      succeed();
    } else {
      fail();
    }
    setFeedbackDialog({
      title: res.success ? 'Berhasil' : 'Gagal',
      message: res.message,
      variant: res.success ? 'primary' : 'danger',
    });
  };

  const timeField = (label: string, value: string, placeholder: string, onChangeText: (v: string) => void) => (
    <View style={styles.timeField}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        keyboardType="number-pad"
        maxLength={5}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        accessibilityLabel={label}
      />
    </View>
  );

  return (
    <View>
      <Card title="Peta dan daftar kantor" subtitle="Karyawan bisa absen di kantor bila berada di dalam lingkaran pada peta.">
        {/* Peta semua titik */}
        <MapView
          userLat={previewLat}
          userLng={previewLng}
          officeLat={previewLat}
          officeLng={previewLng}
          radiusMeters={previewRad}
          offices={visibleOffices}
          activeOfficeId={editingId}
          mainColor={form.color}
          height={320}
          interactivePicker={showForm}
          onLocationSelect={(lat, lng) =>
            setForm((f) => ({ ...f, latitude: lat.toFixed(6), longitude: lng.toFixed(6) }))
          }
        />
        <Text style={styles.mapHint}>
          {showForm
            ? 'Geser pin atau ketuk peta untuk menentukan letak kantor.'
            : 'Untuk memindahkan letak kantor, tekan ikon pensil di kantornya.'}
        </Text>

        {/* Daftar titik */}
        {visibleOffices.length === 0 ? (
          <View style={styles.officeRow}>
            <View style={styles.officeInfo}>
              <Text style={styles.officeName}>Belum ada kantor</Text>
              <Text style={styles.hint}>Isi lokasi dan jam kerja kantor pertama di bawah supaya karyawan bisa mulai absen.</Text>
            </View>
          </View>
        ) : (
          visibleOffices.map((office) => (
            <View key={office.id} style={styles.officeRow}>
              {/* Warna sama dengan lingkaran kantor ini di peta */}
              <View style={[styles.officeKey, { backgroundColor: office.color }]} />
              <View style={styles.officeInfo}>
                <Text style={styles.officeName}>
                  {office.officeName}
                  {editingId === office.id ? <Text style={styles.editing}>, sedang diubah</Text> : null}
                </Text>
                {office.address ? <Text style={styles.hint} numberOfLines={2}>{office.address}</Text> : null}
                <Text style={styles.hint}>
                  Jarak absen {office.radiusMeters} m, masuk {office.workStartTime || '08:00'}, telat setelah {office.lateDeadline || '10:00'}, pulang {office.workEndTime || '17:00'} WIB
                </Text>
                <View style={styles.officeActions}>
                  <IconButton icon="edit-2" label={'Edit ' + office.officeName} onPress={() => startEdit(office)} />
                  <IconButton icon="trash-2" danger label={'Hapus ' + office.officeName} disabled={deletingId === office.id} onPress={() => handleDelete(office)} />
                </View>
              </View>
            </View>
          ))
        )}

        <Button title="Tambah kantor" variant="outline" onPress={startAdd} fullWidth={false} style={styles.startBtn} />
      </Card>

      {showForm && (
      <View nativeID="geofence-form-card">
      <Card title={editingId ? `Ubah ${editing?.officeName}` : 'Tambah kantor'}>
        <View style={styles.form}>
          <View style={styles.cols}>
          <View style={styles.col}>
          <View>
            <Text style={styles.label}>Nama kantor</Text>
            <TextInput
              style={styles.input}
              value={form.officeName}
              onChangeText={(v) => setForm((f) => ({ ...f, officeName: v }))}
              placeholder="Contoh: Kantor Pusat"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Nama kantor"
            />
          </View>

          <View>
            <Text style={styles.label}>Cari alamat</Text>
            <View style={styles.row}>
              <TextInput
                style={[styles.input, styles.grow]}
                value={addressQuery}
                onChangeText={setAddressQuery}
                placeholder="Contoh: Jl. Pemuda, Surabaya"
                placeholderTextColor={colors.muted}
                accessibilityLabel="Cari alamat"
                onSubmitEditing={handleSearchAddress}
              />
              <Button
                title={searchingAddress ? 'Mencari...' : 'Cari'}
                variant="outline"
                fullWidth={false}
                disabled={searchingAddress}
                onPress={handleSearchAddress}
              />
            </View>
            <Text style={styles.fieldHint}>
              {form.address ? 'Alamat terpilih: ' + form.address : 'Pin di peta akan pindah ke alamat yang ditemukan.'}
            </Text>
            <Button
              title={fetchingGps ? 'Mencari lokasi...' : 'Pakai lokasi saya sekarang'}
              variant="outline"
              loading={fetchingGps}
              onPress={handleUseCurrentGps}
              fullWidth={false}
              style={styles.startBtn}
            />
          </View>

          <View>
            <View style={styles.row}>
              <View style={styles.grow}>
                <Text style={styles.label}>Garis lintang</Text>
                <TextInput
                  style={styles.input}
                  value={form.latitude}
                  onChangeText={handleLatChange}
                  placeholder="-7.237500"
                  placeholderTextColor={colors.muted}
                  accessibilityLabel="Garis lintang"
                />
              </View>
              <View style={styles.grow}>
                <Text style={styles.label}>Garis bujur</Text>
                <TextInput
                  style={styles.input}
                  value={form.longitude}
                  onChangeText={handleLngChange}
                  placeholder="112.634700"
                  placeholderTextColor={colors.muted}
                  accessibilityLabel="Garis bujur"
                />
              </View>
            </View>
            <Text style={styles.fieldHint}>Terisi otomatis dari peta. Koordinat dari Google Maps bisa ditempel sekaligus di salah satu kolom.</Text>
          </View>

          </View>
          <View style={styles.col}>
          <View>
            <Text style={styles.label}>Jarak absen dari titik kantor</Text>
            <View style={[styles.row, { alignItems: 'center' }]}>
              <TextInput
                style={[styles.input, { width: 110 }]}
                value={form.radiusMeters}
                onChangeText={(v) => setForm((f) => ({ ...f, radiusMeters: v.replace(/[^0-9]/g, '') }))}
                keyboardType="numeric"
                placeholder="150"
                placeholderTextColor={colors.muted}
                accessibilityLabel="Jarak absen dari titik kantor, dalam meter"
              />
              <Text style={styles.unit}>meter</Text>
            </View>
            <Text style={styles.fieldHint}>Disarankan 100 sampai 150 meter.</Text>
          </View>

          <View>
            <Text style={styles.label}>Warna di peta</Text>
            <View style={styles.swatchRow}>
              {OFFICE_COLORS.map((c, n) => (
                <TouchableOpacity
                  key={c}
                  activeOpacity={0.8}
                  onPress={() => {
                    select();
                    setForm((f) => ({ ...f, color: c }));
                  }}
                  style={[styles.swatch, { backgroundColor: c }, form.color === c && styles.swatchActive]}
                  accessibilityRole="button"
                  accessibilityLabel={t('Warna ' + (n + 1))}
                  accessibilityState={{ selected: form.color === c }}
                >
                  {form.color === c && <Feather name="check" size={18} color={colors.surface} />}
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Jam Operasional & Shift (Global Cabang vs Custom Override) */}
          <View>
            <Text style={styles.label}>Jam kerja kantor ini</Text>
            <View style={styles.choices}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  select();
                  setIsCustomHours(false);
                  setForm((f) => ({ ...f, workStartTime: '08:00', lateDeadline: '10:00', workEndTime: '17:00' }));
                }}
                style={[styles.choice, !isCustomHours && styles.choiceOn]}
                accessibilityRole="radio"
                accessibilityState={{ checked: !isCustomHours }}
              >
                <Text style={[styles.choiceText, !isCustomHours && styles.choiceTextOn]}>Ikuti jam kerja kantor</Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  select();
                  setIsCustomHours(true);
                }}
                style={[styles.choice, isCustomHours && styles.choiceOn]}
                accessibilityRole="radio"
                accessibilityState={{ checked: isCustomHours }}
              >
                <Text style={[styles.choiceText, isCustomHours && styles.choiceTextOn]}>Jam khusus</Text>
              </TouchableOpacity>
            </View>

            {!isCustomHours ? (
              // Nilai yang sama dengan yang dipakai handleSave
              <Text style={styles.fieldHint}>
                Masuk {normalizeTimeString(globalStart) || '08:00'}, telat setelah {normalizeTimeString(globalLate) || '10:00'}, pulang {normalizeTimeString(globalEnd) || '17:00'} WIB.
              </Text>
            ) : (
              <View style={[styles.row, { marginTop: spacing.md }]}>
                {timeField('Jam masuk', form.workStartTime, '08:00', (v) => {
                  const p = startTimeChange(v);
                  setForm((f) => ({
                    ...f,
                    workStartTime: p.start,
                    ...(p.late ? { lateDeadline: p.late } : {}),
                    ...(p.end ? { workEndTime: p.end } : {}),
                  }));
                })}
                {timeField('Telat setelah', form.lateDeadline, '08:30', (v) => setForm((f) => ({ ...f, lateDeadline: formatTimeInput(v) })))}
                {timeField('Jam pulang', form.workEndTime, '16:00', (v) => setForm((f) => ({ ...f, workEndTime: formatTimeInput(v) })))}
              </View>
            )}
          </View>

          </View>
          </View>

          <View style={[styles.row, styles.actions]}>
            <Button title="Batal" variant="outline" onPress={cancelForm} fullWidth={false} style={styles.grow} />
            <Button
              title={editingId ? 'Simpan perubahan' : 'Simpan kantor'}
              loading={saving}
              onPress={handleSave}
              fullWidth={false}
              style={styles.growWide}
            />
          </View>
        </View>
      </Card>
      </View>
      )}

      <Card
        title="Jam kerja kantor"
        subtitle="Saat disimpan, jam ini dipasang ke semua kantor, termasuk yang punya jam khusus."
      >
        <View style={styles.cols}>
        <View style={styles.col}>
          <View style={styles.row}>
            {timeField('Jam masuk', globalStart, '08:00', (v) => {
              const p = startTimeChange(v);
              setGlobalStart(p.start);
              if (p.late) setGlobalLate(p.late);
              if (p.end) setGlobalEnd(p.end);
            })}
            {timeField('Telat setelah', globalLate, '08:30', (v) => setGlobalLate(formatTimeInput(v)))}
            {timeField('Jam pulang', globalEnd, '16:00', (v) => setGlobalEnd(formatTimeInput(v)))}
          </View>
          <Button
            title="Simpan jam kerja"
            loading={savingGlobalHours}
            onPress={handleSaveGlobalHours}
            fullWidth={false}
            style={{ alignSelf: 'flex-start' }}
          />
        </View>

        <View style={styles.col}>
          <View>
          <Text style={styles.label}>Absen masuk paling awal</Text>
          <SelectDropdown
            options={EARLY_OPTIONS}
            value={earlyValue}
            onChange={saveEarly}
            icon="clock"
            accessibilityLabel="Absen masuk paling awal"
          />
          <Text style={[styles.fieldHint, earlyMsg && { color: earlyMsg.ok ? colors.successInk : colors.dangerInk }]}>
            {earlyMsg?.text ||
              'Langsung tersimpan saat dipilih. Berlaku untuk jam kantor dan semua shift, kecuali lembur di hari libur.'}
          </Text>
          </View>
        </View>
        </View>
      </Card>

      {/* Dialog Konfirmasi Hapus Titik Kantor */}
      <ConfirmDialog
        visible={!!officeToDelete}
        onClose={() => setOfficeToDelete(null)}
        onConfirm={confirmDeleteOffice}
        title="Hapus kantor ini?"
        message={`${officeToDelete?.officeName} akan dihapus. Presensi lama yang tercatat di sini tidak ikut terhapus.`}
        confirmText="Ya, hapus"
        cancelText="Batal"
        icon="trash-2"
        variant="danger"
      />

      {/* Dialog Feedback (Berhasil / Gagal) */}
      <ConfirmDialog
        visible={!!feedbackDialog}
        onClose={() => setFeedbackDialog(null)}
        onConfirm={() => setFeedbackDialog(null)}
        title={feedbackDialog?.title || ''}
        message={feedbackDialog?.message || ''}
        confirmText="Tutup"
        singleButton={true}
        icon={feedbackDialog?.variant === 'primary' ? 'check-circle' : 'alert-circle'}
        variant={feedbackDialog?.variant || 'primary'}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  mapHint: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22, marginTop: spacing.sm, marginBottom: spacing.md },
  officeRow: { flexDirection: 'row', gap: spacing.sm, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  officeKey: { width: 14, height: 14, borderRadius: 7, marginTop: 4 },
  officeInfo: { flex: 1, minWidth: 0 },
  officeName: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, lineHeight: 22 },
  editing: { fontWeight: '500', color: colors.primaryDark },
  hint: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22, fontVariant: ['tabular-nums'] },
  officeActions: { flexDirection: 'row', marginLeft: -12, marginBottom: 4 },
  startBtn: { alignSelf: 'flex-start', marginTop: spacing.sm },
  form: { gap: spacing.lg },
  // Dua kolom di laptop, satu di HP
  cols: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xxl, rowGap: spacing.lg },
  col: { flexGrow: 1, flexShrink: 1, flexBasis: 300, minWidth: 0, gap: spacing.lg },
  actions: { width: '100%', maxWidth: 400 },
  row: { flexDirection: 'row', gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  growWide: { flex: 2, minWidth: 0 },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: 6 },
  input: {
    minHeight: touch.inputMinHeight,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    fontSize: fontSize.sm,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  fieldHint: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22, marginTop: 6, fontVariant: ['tabular-nums'] },
  unit: { fontSize: fontSize.sm, color: colors.ink },
  swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  swatch: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: 'transparent' },
  swatchActive: { borderColor: colors.ink },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choice: { flexGrow: 1, minHeight: touch.buttonMinHeight, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong },
  choiceOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  choiceText: { fontSize: fontSize.sm, color: colors.ink },
  choiceTextOn: { fontWeight: '600', color: colors.primaryDark },
  timeField: { flex: 1, minWidth: 0 },
});
