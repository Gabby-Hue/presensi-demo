// Profil: data diri, perangkat, slip gaji, dan keluar.
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { UserProfile } from '../../types/attendance';
import { getDeviceInfo } from '../../services/deviceService';
import { StorageService } from '../../services/storageService';
import { AttendanceService } from '../../services/attendanceService';
import { succeed, fail, select, tap } from '../../services/feedbackService';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { LANGS, setLang, t, useLang } from '../../i18n';
import { Choices } from '../ui/Chart';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { CameraModal } from './CameraModal';
import { PayslipList } from './PayslipList';

interface ProfileScreenProps {
  user: UserProfile;
  onBack: () => void;
  onLogout?: () => void;
  onUpdateUser?: (updated: UserProfile) => void;
  isBottomSheet?: boolean;
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  user,
  onBack,
  onLogout,
  onUpdateUser,
  isBottomSheet = false,
}) => {
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(user.avatarUrl);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [photoPickerModal, setPhotoPickerModal] = useState(false);
  const [cameraModalVisible, setCameraModalVisible] = useState(false);
  const [faceMode, setFaceMode] = useState(false);

  const enrollFace = async (face?: number[]) => {
    if (!face) return;
    const res = await AttendanceService.enrollFace(user.id, face);
    if (!res.success) {
      fail();
      return Alert.alert('Wajah belum tersimpan', res.message);
    }
    onUpdateUser?.({ ...user, faceEnrolled: true });
    succeed();
    Alert.alert('Wajah terdaftar', res.message);
  };

  const [info, setInfo] = useState({
    phoneNumber: user.phoneNumber || '',
    birthDate: user.birthDate || '',
    address: user.address || '',
    emergencyContact: user.emergencyContact || '',
  });
  const [savingInfo, setSavingInfo] = useState(false);

  const saveInfo = async () => {
    const birth = info.birthDate.trim();
    const phone = info.phoneNumber.trim();
    if (birth && (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || isNaN(Date.parse(birth)) || birth > new Date().toISOString().slice(0, 10))) {
      fail();
      return Alert.alert('Tanggal lahir tidak valid', 'Tulis tahun, bulan, lalu tanggal, contoh 1999-08-17.');
    }
    if (phone && !/^\+?[0-9 -]{8,16}$/.test(phone)) {
      fail();
      return Alert.alert('Nomor HP tidak valid', 'Isi 8 sampai 16 angka, contoh 081234567890.');
    }
    setSavingInfo(true);
    const res = await AttendanceService.updatePersonalInfo(user.id, {
      phoneNumber: phone,
      birthDate: birth,
      address: info.address.trim(),
      emergencyContact: info.emergencyContact.trim(),
    });
    setSavingInfo(false);
    if (!res.success) {
      fail();
      return Alert.alert('Gagal', res.message || 'Gagal menyimpan.');
    }
    if (res.user) onUpdateUser?.(res.user);
    succeed();
    Alert.alert('Tersimpan', 'Info pribadi berhasil diperbarui.');
  };

  const isAdminRole = user.role === 'admin' || user.role === 'superadmin';
  const [deviceModel, setDeviceModel] = useState<string>(
    isAdminRole ? 'Semua perangkat' : (user.deviceModel || 'Belum terdaftar')
  );
  const [deviceId, setDeviceId] = useState<string>(isAdminRole ? '-' : (user.deviceId || '-'));
  const [deviceNote, setDeviceNote] = useState<string>(
    isAdminRole
      ? 'Akun admin bisa masuk dari komputer, laptop, atau HP mana pun.'
      : user.deviceModel || user.deviceId
        ? 'Akun Anda hanya bisa dipakai di perangkat ini.'
        : 'Belum ada perangkat yang terdaftar.'
  );

  useEffect(() => {
    let isMounted = true;
    if (isAdminRole) {
      setDeviceModel('Semua perangkat');
      setDeviceId('-');
      setDeviceNote('Akun admin bisa masuk dari komputer, laptop, atau HP mana pun.');
      return;
    }

    if (user.deviceModel || user.deviceId) {
      setDeviceModel(user.deviceModel || '-');
      setDeviceId(user.deviceId || '-');
      setDeviceNote('Akun Anda hanya bisa dipakai di perangkat ini.');
      return () => {
        isMounted = false;
      };
    }

    getDeviceInfo().then((info) => {
      if (isMounted) {
        setDeviceModel(info.modelName);
        setDeviceId(info.deviceId);
        setDeviceNote('Perangkat ini akan didaftarkan otomatis saat Anda masuk berikutnya.');
      }
    });
    return () => {
      isMounted = false;
    };
  }, [user]);

  // Otomatis kompres/resize foto di web agar ringan (< 200KB) dan tidak pernah error 500
  const prepareAvatar = async (uri: string): Promise<string> => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return uri;
    return new Promise((resolve) => {
      const img = new (window as any).Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const maxDim = 512;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          }
        } else {
          if (height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(uri);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(uri);
      img.src = uri;
    });
  };

  const handlePickFromCamera = () => {
    setPhotoPickerModal(false);
    setCameraModalVisible(true);
  };

  const handlePickFromGallery = async () => {
    setPhotoPickerModal(false);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        const compactUri = await prepareAvatar(res.assets[0].uri);
        await uploadAndSaveAvatar(compactUri);
      }
    } catch (e: any) {
      fail();
      Alert.alert('Gagal', e?.message || 'Tidak dapat memilih foto dari galeri.');
    }
  };

  const uploadAndSaveAvatar = async (uri: string) => {
    setUploadingAvatar(true);
    try {
      // 1. Upload ke server Express /uploads/avatar
      const publicUrl = await StorageService.uploadAvatar(user.id, uri);

      // 2. Simpan ke database user
      const res = await AttendanceService.updateAvatar(user.id, publicUrl);
      if (!res.success) {
        throw new Error(res.message || 'Gagal menyimpan foto ke database.');
      }

      setAvatarUrl(publicUrl);
      if (res.user) {
        onUpdateUser?.(res.user);
      }
      succeed();
      Alert.alert('Berhasil', 'Foto profil Anda berhasil diperbarui.');
    } catch (e: any) {
      fail();
      Alert.alert('Gagal mengunggah', e?.message || 'Terjadi kesalahan saat mengunggah foto.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const openPhotoPicker = () => {
    tap();
    setPhotoPickerModal(true);
  };

  const lang = useLang();
  const isWide = useWindowDimensions().width >= 900;
  const ContainerComp = isBottomSheet ? View : SafeAreaView;
  const containerProps = isBottomSheet ? { style: { flex: 1, backgroundColor: colors.surface } } : { style: styles.container, edges: ['top', 'bottom', 'left', 'right'] as any };

  return (
    <ContainerComp {...containerProps}>
      {/* Bilah atas hanya jika bukan bottom sheet */}
      {!isBottomSheet && (
        <View style={styles.topNav}>
          <TouchableOpacity activeOpacity={0.7} onPress={onBack} style={styles.backBtn} accessibilityRole="button" accessibilityLabel={t('Kembali')}>
            <Feather name="arrow-left" size={22} color={colors.ink} />
          </TouchableOpacity>
          <Text style={styles.navTitle} accessibilityRole="header">Profil</Text>
        </View>
      )}

      <ScrollView
        style={{ backgroundColor: colors.background }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContainer, isWide && styles.scrollWide]}
      >
        <View style={isWide && styles.colSide}>
        <View style={styles.identity}>
          <TouchableOpacity
            activeOpacity={0.85}
            disabled={uploadingAvatar}
            onPress={openPhotoPicker}
            style={styles.avatar}
            accessibilityRole="button"
            accessibilityLabel={t('Ubah foto profil')}
          >
            <Avatar name={user.fullName} url={avatarUrl} size={88} />
            {uploadingAvatar && (
              <View style={styles.loadingOverlay}>
                <ActivityIndicator size="small" color="#FFFFFF" />
              </View>
            )}
          </TouchableOpacity>
          <View style={styles.identityText}>
            <Text style={styles.name}>{user.fullName}</Text>
            <Text style={styles.role}>
              {[
                user.role === 'superadmin' ? 'Superadmin' : user.role === 'admin' ? 'Admin' : 'Karyawan',
                user.companyName,
              ].filter(Boolean).join(', ')}
            </Text>
            <TouchableOpacity disabled={uploadingAvatar} onPress={openPhotoPicker} style={styles.photoLink} accessibilityRole="button">
              <Text style={styles.linkText}>Ubah foto</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Card style={styles.factsCard}>
          {([
            ['Email', user.email],
            ['Departemen', user.department || 'Belum diatur'],
            ['Perangkat', deviceModel.replace(' · ', ', ')],
            ['ID perangkat', deviceId],
          ] as const).filter(([, value]) => value !== '-').map(([label, value], i) => (
            <View key={label} style={[styles.fact, i > 0 && styles.factRule]}>
              <Text style={styles.factLabel}>{label}</Text>
              <View style={styles.factBody}>
                <Text style={[styles.factValue, label === 'ID perangkat' && styles.factMinor]} selectable>{value}</Text>
                {label === 'Perangkat' && <Text style={styles.factNote}>{deviceNote}</Text>}
              </View>
            </View>
          ))}
        </Card>

        </View>

        <View style={isWide && styles.colMain}>
        {user.role === 'employee' && !process.env.EXPO_PUBLIC_SANDBOX && user.companyAddons?.includes('payroll') && (
          <Card title="Slip gaji">
            <PayslipList user={user} />
          </Card>
        )}

        {user.role === 'employee' && user.companyAddons?.includes('face') && (
          <Card title="Absen wajah">
            <View style={styles.form}>
              <Text style={styles.factNote}>
                {user.faceEnrolled
                  ? 'Wajah sudah terdaftar. Untuk mengganti, minta admin mereset data wajah Anda.'
                  : 'Daftarkan wajah sekali. Setiap absen, wajah Anda dicocokkan dengan data ini. Yang disimpan hanya angka ciri wajah, bukan fotonya.'}
              </Text>
              {!user.faceEnrolled && (
                <Button
                  title="Daftarkan wajah"
                  onPress={() => {
                    setFaceMode(true);
                    setCameraModalVisible(true);
                  }}
                />
              )}
            </View>
          </Card>
        )}

        {/* Diisi sendiri oleh karyawan */}
        <Card title="Info pribadi">
          <View style={styles.form}>
            {([
              ['phoneNumber', 'Nomor HP atau WhatsApp', 'Contoh: 081234567890', 'phone-pad'],
              ['birthDate', 'Tanggal lahir (tahun-bulan-tanggal)', 'Contoh: 1999-08-17', 'numbers-and-punctuation'],
              ['address', 'Alamat tempat tinggal', 'Nama jalan, nomor, dan kota', 'default'],
              ['emergencyContact', 'Kontak darurat', 'Nama dan nomor HP', 'default'],
            ] as const).map(([key, label, ph, kb]) => (
              <View key={key}>
                <Text style={styles.label}>{label}</Text>
                <TextInput
                  style={styles.input}
                  value={info[key]}
                  onChangeText={(v) => setInfo((s) => ({ ...s, [key]: v }))}
                  placeholder={ph}
                  placeholderTextColor={colors.muted}
                  keyboardType={kb}
                  multiline={key === 'address'}
                  accessibilityLabel={label}
                />
              </View>
            ))}
            <Button title="Simpan info pribadi" onPress={saveInfo} loading={savingInfo} />
          </View>
        </Card>

        <Card title="Bahasa">
          <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
            <Choices label="Bahasa" options={LANGS} value={lang} onChange={setLang} />
          </View>
        </Card>

        {onLogout && (
          <TouchableOpacity activeOpacity={0.7} onPress={onLogout} style={styles.logoutBtn} accessibilityRole="button">
            <Text style={styles.logoutText}>Keluar</Text>
          </TouchableOpacity>
        )}
        </View>
      </ScrollView>

      <Modal
        visible={photoPickerModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setPhotoPickerModal(false)}
      >
        <TouchableWithoutFeedback onPress={() => setPhotoPickerModal(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={styles.modalSheet}>
                <Text style={styles.modalTitle} accessibilityRole="header">Ubah foto profil</Text>
                <TouchableOpacity activeOpacity={0.7} onPress={handlePickFromCamera} style={styles.modalOption} accessibilityRole="button">
                  <Feather name="camera" size={20} color={colors.muted} />
                  <Text style={styles.modalOptionText}>Ambil foto dengan kamera</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={handlePickFromGallery}
                  style={[styles.modalOption, styles.factRule]}
                  accessibilityRole="button"
                >
                  <Feather name="image" size={20} color={colors.muted} />
                  <Text style={styles.modalOptionText}>Pilih dari galeri</Text>
                </TouchableOpacity>
                <Button title="Batal" variant="outline" style={{ marginTop: spacing.md }} onPress={() => setPhotoPickerModal(false)} />
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      <CameraModal
        visible={cameraModalVisible}
        onClose={() => {
          setCameraModalVisible(false);
          setFaceMode(false);
        }}
        onConfirmPhoto={async (photoUri, face) => {
          setCameraModalVisible(false);
          setFaceMode(false);
          if (faceMode) await enrollFace(face);
          else await uploadAndSaveAvatar(photoUri);
        }}
        attendanceTypeLabel={faceMode ? 'Daftar wajah' : 'Foto profil'}
        faceScan={faceMode}
      />
    </ContainerComp>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  topNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  navTitle: { fontSize: fontSize.lg, fontWeight: '600', color: colors.ink },
  scrollContainer: { padding: spacing.lg, paddingBottom: 40, maxWidth: 560, width: '100%', alignSelf: 'center' },

  scrollWide: { maxWidth: 1180, flexDirection: 'row', alignItems: 'flex-start', gap: 40, paddingHorizontal: 32, paddingTop: 40 },
  colSide: { flex: 5, minWidth: 0 },
  colMain: { flex: 6, minWidth: 0 },

  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginBottom: spacing.lg },
  identityText: { flex: 1, minWidth: 0 },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: fontSize.xl, lineHeight: 30, fontWeight: '600', color: colors.ink },
  role: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  photoLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.primaryDark },

  factsCard: { paddingVertical: 4 },
  fact: { flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.md },
  factRule: { borderTopWidth: 1, borderTopColor: colors.border },
  factLabel: { width: 100, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  factBody: { flex: 1, minWidth: 0 },
  factValue: { fontSize: fontSize.sm, lineHeight: 22, fontWeight: '500', color: colors.ink },
  factMinor: { fontSize: fontSize.xs, fontWeight: '400', color: colors.muted },
  factNote: { fontSize: fontSize.xs, lineHeight: 19, color: colors.muted, marginTop: 2 },

  form: { gap: spacing.lg },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: spacing.xs },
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

  logoutBtn: { minHeight: touch.buttonMinHeight, alignItems: 'center', justifyContent: 'center' },
  logoutText: { fontSize: fontSize.md, fontWeight: '500', color: colors.danger },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'flex-end', alignItems: 'center' },
  modalSheet: {
    width: '100%',
    maxWidth: 540,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
  },
  modalTitle: { fontSize: fontSize.lg, fontWeight: '600', color: colors.ink, marginBottom: spacing.xs },
  modalOption: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 },
  modalOptionText: { flex: 1, fontSize: fontSize.md, color: colors.ink },
});
