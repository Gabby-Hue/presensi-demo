// Kamera untuk foto presensi, kegiatan, dan profil. Stempel di foto digambar oleh drawStamp.

import React, { createElement, useEffect, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Platform,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from '../ui/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Button } from '../ui/Button';
import { Feather } from '@expo/vector-icons';
import { colors, fontFamily, fontSize, radius, spacing } from '../../theme';
import { clockWIB } from '../../utils/rail';
import { tap } from '../../services/feedbackService';
import { t } from '../../i18n';
import { useBack } from '../../utils/nav';
import { FaceMode, scanFace } from '../../services/faceService';

/** Isi stempel di bawah foto. */
export interface PhotoStamp {
  title: string; // 'Masuk', 'Pulang', 'Foto kegiatan'
  color: string;
  place: string;
  name: string;
}

interface CameraModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirmPhoto: (photoUri: string, face?: number[]) => void;
  attendanceTypeLabel: string;
  stamp?: PhotoStamp;
  /** enroll: daftar wajah (toleh kiri-kanan). verify: wajah harus cocok dengan pemilik akun sebelum foto diambil. */
  faceScan?: FaceMode;
}

const PHOTO = { w: 480, h: 640, strip: 136 };

/** Stempel digambar di bawah foto, bukan di atasnya, supaya wajah tidak tertutup. */
function drawStamp(ctx: CanvasRenderingContext2D, s: PhotoStamp) {
  const now = new Date();
  const pad = 20;
  const top = PHOTO.h;
  const write = (text: string, x: number, y: number, font: string, color: string) => {
    ctx.font = `${font} '${fontFamily}', sans-serif`;
    ctx.fillStyle = color;
    let t = text;
    while (t.length > 1 && ctx.measureText(t).width > PHOTO.w - pad - x) t = t.slice(0, -2).trimEnd() + '…';
    ctx.fillText(t, x, y);
    return ctx.measureText(t).width;
  };
  ctx.fillStyle = colors.ink;
  ctx.fillRect(0, top, PHOTO.w, PHOTO.strip);
  const x = pad + write(clockWIB(now.toISOString()), pad, top + 62, '700 54px', colors.surface) + 16;
  ctx.fillStyle = s.color;
  ctx.fillRect(x, top + 20, 4, 46);
  write(s.title, x + 18, top + 38, '600 22px', colors.surface);
  write(now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }), x + 18, top + 64, '400 18px', colors.surface);
  write(s.place, pad, top + 96, '400 18px', colors.surface);
  write(s.name, pad, top + 120, '400 18px', colors.borderStrong);
}

export const CameraModal: React.FC<CameraModalProps> = ({
  visible,
  onClose,
  onConfirmPhoto,
  attendanceTypeLabel,
  stamp,
  faceScan,
}) => {
  const [permission, requestPermission] = useCameraPermissions();
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [webStream, setWebStream] = useState<MediaStream | null>(null);
  const [webError, setWebError] = useState<string | null>(null);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [faceHint, setFaceHint] = useState<{ text: string; ok: boolean | null } | null>(null);
  const faceRef = useRef<number[] | undefined>(undefined);

  const cameraRef = useRef<CameraView>(null);
  const videoNodeRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<any>(null);

  // Fallback upload via camera HP / file picker (tidak butuh izin browser)
  const handleFallbackCapture = (e: any) => {
    const file = e.target?.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      if (!dataUrl) return;

      const img = new (window as any).Image();
      img.onload = () => {
        const iw = img.width || 640;
        const ih = img.height || 480;
        // Standard Portrait Selfie 3:4
        const targetAspect = 3 / 4;
        const currentAspect = iw / ih;

        let sx = 0, sy = 0, sw = iw, sh = ih;
        if (currentAspect > targetAspect) {
          sw = Math.round(ih * targetAspect);
          sx = Math.round((iw - sw) / 2);
        } else {
          sh = Math.round(iw / targetAspect);
          sy = Math.round((ih - sh) / 2);
        }

        const canvas = document.createElement('canvas');
        canvas.width = PHOTO.w;
        canvas.height = PHOTO.h + (stamp ? PHOTO.strip : 0);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, PHOTO.w, PHOTO.h);
          if (stamp) drawStamp(ctx, stamp);
          const watermarkedUrl = canvas.toDataURL('image/jpeg', 0.88);
          setCapturedPhoto(watermarkedUrl);
          stopWebCamera();
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    if (e.target) e.target.value = '';
  };

  const initWebCamera = async (targetFacing?: 'front' | 'back') => {
    setWebError(null);
    const activeFacing = targetFacing || facing;
    const webFacingMode = activeFacing === 'front' ? 'user' : 'environment';

    try {
      if (typeof window !== 'undefined' && navigator?.mediaDevices?.getUserMedia) {
        let stream: MediaStream | null = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: webFacingMode }, width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          });
        } catch (constraintErr) {
          // Fallback jika constraint resolusi/facingMode ditolak oleh webcam tertentu
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: webFacingMode },
            audio: false,
          });
        }
        setWebStream(stream);

        if (videoNodeRef.current) {
          videoNodeRef.current.srcObject = stream;
          videoNodeRef.current.play().catch(() => {});
        }
      } else {
        setWebError('Peramban Anda tidak mendukung akses kamera.');
      }
    } catch (err: any) {
      const msg = err.message || '';
      if (err.name === 'NotAllowedError' || msg.toLowerCase().includes('permission denied')) {
        setWebError('Izin kamera sedang diblokir. Ketuk ikon gembok di sebelah alamat web, ubah Kamera menjadi "Izinkan", lalu muat ulang halaman.');
      } else {
        setWebError('Gagal mengakses kamera: ' + (msg || 'Izin kamera ditolak.'));
      }
    }
  };

  const toggleCameraFacing = () => {
    tap();
    const nextFacing = facing === 'front' ? 'back' : 'front';
    setFacing(nextFacing);

    if (Platform.OS === 'web') {
      stopWebCamera();
      setTimeout(() => {
        initWebCamera(nextFacing);
      }, 150);
    }
  };

  // Initialize Web Camera Stream when modal opens on Web
  useEffect(() => {
    if (visible && Platform.OS === 'web' && !capturedPhoto) {
      initWebCamera(facing);
    } else {
      stopWebCamera();
    }

    return () => {
      stopWebCamera();
    };
  }, [visible, capturedPhoto]);

  const stopWebCamera = () => {
    if (webStream) {
      webStream.getTracks().forEach((track) => track.stop());
      setWebStream(null);
    }
  };

  const handleTakePicture = async () => {
    if (faceScan && Platform.OS !== 'web') {
      setWebError('Absen wajah untuk sementara hanya bisa lewat versi web.');
      return;
    }
    if (Platform.OS === 'web' && webError) {
      // Unggah dari kamera ponsel melewati cek keaktifan, jadi ditutup saat absen wajah.
      if (!faceScan) fileInputRef.current?.click();
      return;
    }
    setCapturing(true);

    try {
      if (Platform.OS === 'web') {
        // Web Canvas Snapshot (Dipangkas 3:4 portrait natural + anti-terpotong)
        const video = videoNodeRef.current;
        faceRef.current = undefined;
        if (faceScan && video) {
          try {
            faceRef.current = await scanFace(video, faceScan, (text, ok) => setFaceHint({ text, ok }));
            setFaceHint(null);
          } catch (e: any) {
            // Kamera tetap terbuka; pesan merah di bingkai, tekan tombol lagi untuk mengulang.
            setFaceHint({ text: e?.message || 'Pemindaian wajah gagal.', ok: false });
            return; // finally di bawah tetap mematikan status capturing
          }
        }
        // Sebelum gambar pertama datang, hasilnya hitam; tunggu paling lama 5 detik
        for (let i = 0; video && video.readyState < 2 && i < 50; i++) await new Promise((r) => setTimeout(r, 100));
        if (video && video.readyState >= 2) {
          const vw = video.videoWidth;
          const vh = video.videoHeight;
          const targetAspect = 3 / 4;
          const currentAspect = vw / vh;

          let sx = 0, sy = 0, sw = vw, sh = vh;
          if (currentAspect > targetAspect) {
            sw = Math.round(vh * targetAspect);
            sx = Math.round((vw - sw) / 2);
          } else {
            sh = Math.round(vw / targetAspect);
            sy = Math.round((vh - sh) / 2);
          }

          const canvas = document.createElement('canvas');
          canvas.width = PHOTO.w;
          canvas.height = PHOTO.h + (stamp ? PHOTO.strip : 0);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            if (facing === 'front') {
              ctx.translate(canvas.width, 0);
              ctx.scale(-1, 1); // Flip horizontally for natural selfie orientation
              ctx.drawImage(video, sx, sy, sw, sh, 0, 0, PHOTO.w, PHOTO.h);
              ctx.setTransform(1, 0, 0, 1, 0, 0); // Restore identity transform
            } else {
              ctx.drawImage(video, sx, sy, sw, sh, 0, 0, PHOTO.w, PHOTO.h);
            }

            if (stamp) drawStamp(ctx, stamp);

            const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
            setCapturedPhoto(dataUrl);
            stopWebCamera();
          }
        } else {
          setWebError('Kamera belum mengirim gambar.');
        }
      } else {
        // Native Expo Camera Snapshot
        if (cameraRef.current) {
          const photo = await cameraRef.current.takePictureAsync({ quality: 0.6 });
          if (photo?.uri) {
            setCapturedPhoto(photo.uri);
          }
        }
      }
    } catch (e: any) {
      setWebError('Gagal mengambil foto: ' + e.message);
    } finally {
      setCapturing(false);
    }
  };

  const handleConfirm = () => {
    if (capturedPhoto) {
      onConfirmPhoto(capturedPhoto, faceRef.current);
      setCapturedPhoto(null);
      stopWebCamera();
      onClose();
    }
  };

  const handleRetake = () => {
    setCapturedPhoto(null);
    if (Platform.OS === 'web') {
      setTimeout(initWebCamera, 250);
    }
  };

  const handleCloseModal = () => {
    stopWebCamera();
    setCapturedPhoto(null);
    onClose();
  };
  useBack(visible, handleCloseModal);

  const renderGuide = () => (
    <View style={styles.guideOverlay}>
      <View
        style={[
          styles.guideFrame,
          faceHint?.ok === true && { borderColor: colors.success, borderWidth: 4 },
          faceHint?.ok === false && { borderColor: colors.danger, borderWidth: 4 },
        ]}
      />
      <Text style={styles.guideText}>
        {faceHint?.text || (faceScan && 'Tekan tombol bulat untuk mulai memindai wajah') || (facing === 'front' ? 'Posisikan wajah Anda di dalam bingkai' : 'Arahkan kamera ke objek atau lokasi kerja')}
      </Text>
    </View>
  );

  // Helper renderer for Web Video Element in React Native Web
  const renderWebVideo = () => {
    return (
      <View style={{ flex: 1 }}>
        {/* Hidden Native Camera / File Input Fallback */}
        {createElement('input', {
          ref: fileInputRef,
          type: 'file',
          accept: 'image/*',
          capture: 'user',
          style: { display: 'none' },
          onChange: handleFallbackCapture,
        })}

        {webError ? (
          <View style={styles.messageBox}>
            <Text style={styles.messageTitle}>Kamera belum bisa dibuka di halaman ini</Text>
            <Text style={styles.messageText}>{webError}</Text>
            <Text style={styles.messageText}>Anda tetap bisa berfoto lewat kamera ponsel.</Text>
            {!faceScan && <Button title="Buka kamera ponsel" style={styles.messageBtn} onPress={() => fileInputRef.current?.click()} />}
            <Button title="Coba lagi" variant="outline" style={styles.messageBtn} onPress={() => initWebCamera()} />
          </View>
        ) : (
          <View style={styles.videoWrapper}>
            {createElement('video', {
              ref: (node: HTMLVideoElement | null) => {
                videoNodeRef.current = node;
                if (node && webStream && node.srcObject !== webStream) {
                  node.srcObject = webStream;
                  node.play().catch(() => {});
                }
              },
              autoPlay: true,
              playsInline: true,
              muted: true,
              style: {
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                transform: facing === 'front' ? 'scaleX(-1)' : 'none',
              },
            })}
            {renderGuide()}
          </View>
        )}
      </View>
    );
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={handleCloseModal}>
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={handleCloseModal} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={t('Tutup kamera')}>
            <Feather name="x" size={24} color={colors.ink} />
          </TouchableOpacity>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.headerTitle} accessibilityRole="header">{capturedPhoto ? 'Periksa foto' : 'Ambil foto'}</Text>
            <Text style={styles.headerSub} numberOfLines={1}>{attendanceTypeLabel}</Text>
          </View>
        </View>

        {capturedPhoto ? (
          <View style={styles.previewContainer}>
            <View style={styles.photoFrame}>
              <Image source={{ uri: capturedPhoto }} style={styles.previewImage} />
            </View>
            <Text style={styles.previewText}>Pastikan foto terlihat jelas sebelum dipakai.</Text>
            <View style={styles.actionRow}>
              <Button title="Ambil ulang" variant="outline" fullWidth={false} style={{ flex: 1 }} onPress={handleRetake} />
              <Button title="Pakai foto ini" fullWidth={false} style={{ flex: 1 }} onPress={handleConfirm} />
            </View>
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            {Platform.OS === 'web' ? (
              renderWebVideo()
            ) : !permission?.granted ? (
              <View style={styles.messageBox}>
                <Text style={styles.messageTitle}>Izin kamera diperlukan</Text>
                <Text style={styles.messageText}>Kamera dipakai untuk mengambil foto langsung dari aplikasi ini.</Text>
                <Button title="Izinkan kamera" onPress={requestPermission} style={styles.messageBtn} />
              </View>
            ) : (
              <CameraView mode="picture" style={{ flex: 1 }} facing={facing} ref={cameraRef}>
                {renderGuide()}
              </CameraView>
            )}

            <View style={styles.controls}>
              <View style={styles.sideControl}>
                {/* Cadangan bila kamera di halaman web lambat */}
                {Platform.OS === 'web' && !webError && !faceScan && (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    style={styles.sideBtn}
                    onPress={() => fileInputRef.current?.click()}
                    accessibilityRole="button"
                  >
                    <Feather name="smartphone" size={22} color={colors.ink} />
                    <Text style={styles.sideText}>Kamera ponsel</Text>
                  </TouchableOpacity>
                )}
              </View>

              <TouchableOpacity
                activeOpacity={0.8}
                onPress={handleTakePicture}
                disabled={capturing}
                style={styles.snapBtn}
                accessibilityRole="button"
                accessibilityLabel={t('Ambil foto')}
              >
                <View style={styles.snapInner} />
              </TouchableOpacity>

              <View style={styles.sideControl}>
                <TouchableOpacity activeOpacity={0.8} onPress={toggleCameraFacing} style={styles.sideBtn} accessibilityRole="button">
                  <Feather name="refresh-cw" size={22} color={colors.ink} />
                  <Text style={styles.sideText}>{facing === 'front' ? 'Kamera belakang' : 'Kamera depan'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.xs, paddingVertical: spacing.xs },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: fontSize.lg, fontWeight: '600', color: colors.ink },
  headerSub: { fontSize: fontSize.sm, color: colors.muted },

  videoWrapper: { flex: 1, overflow: 'hidden', backgroundColor: colors.ink },
  guideOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: spacing.md },
  guideFrame: { width: 220, height: 290, borderRadius: 110, borderWidth: 2, borderColor: '#FFFFFF' },
  guideText: {
    marginTop: spacing.md,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.sm,
    overflow: 'hidden',
    textAlign: 'center',
    fontSize: fontSize.sm,
    fontWeight: '500',
    color: '#FFFFFF',
    // Harus terbaca di atas gambar kamera apa pun
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
  },

  messageBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.sm },
  messageTitle: { fontSize: fontSize.lg, fontWeight: '600', color: colors.ink, textAlign: 'center' },
  messageText: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, textAlign: 'center', maxWidth: 360 },
  messageBtn: { maxWidth: 360 },

  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
  },
  sideControl: { width: 104 },
  sideBtn: { minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 4 },
  sideText: { fontSize: fontSize.xs, fontWeight: '500', color: colors.ink, textAlign: 'center' },
  snapBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 3,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  snapInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.primary },

  previewContainer: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: spacing.md,
  },
  photoFrame: { flex: 1, minHeight: 0, borderRadius: radius.md, overflow: 'hidden' },
  previewImage: { width: '100%', height: '100%', resizeMode: 'contain' },
  previewText: { fontSize: fontSize.sm, color: colors.muted, textAlign: 'center' },
  actionRow: { flexDirection: 'row', gap: spacing.sm },
});
