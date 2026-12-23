// Absen wajah di web: face-api dimuat dari CDN hanya saat dipakai, supaya bundle aplikasi tidak membengkak.
// shortcut: web saja; APK perlu versi WebView atau modul native sebelum add-on 'face' dipakai di HP.

const CDN = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15';
/** Sama dengan batas di trigger check_attendance_face. */
const MATCH = 0.5;

export type FaceMode = 'enroll' | 'verify';
/** ok: null = netral (putih), false = posisi salah (merah), true = benar (hijau). */
export type FaceHint = (text: string, ok: boolean | null) => void;

let loading: Promise<any> | null = null;

function loadFaceApi(): Promise<any> {
  if (loading) return loading;
  loading = new Promise<any>((resolve, reject) => {
    const w = window as any;
    if (w.faceapi) return resolve(w.faceapi);
    const s = document.createElement('script');
    s.src = `${CDN}/dist/face-api.js`;
    s.onload = () => resolve(w.faceapi);
    s.onerror = () => reject(new Error('Gagal memuat pengenal wajah. Periksa koneksi internet.'));
    document.head.appendChild(s);
  }).then(async (faceapi) => {
    const url = `${CDN}/model`;
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(url),
      faceapi.nets.faceLandmark68Net.loadFromUri(url),
      faceapi.nets.faceRecognitionNet.loadFromUri(url),
    ]);
    return faceapi;
  });
  loading.catch(() => (loading = null)); // boleh dicoba lagi setelah gagal
  return loading;
}

/**
 * Posisi hidung di antara dua ujung rahang pada gambar kamera asli (belum dicerminkan).
 * Sekitar 0.5 saat menghadap lurus; naik saat karyawan menoleh ke kiri-nya sendiri.
 */
export function yawRatio(points: { x: number }[]): number {
  const left = points[0].x;
  const right = points[16].x;
  return (points[30].x - left) / (right - left || 1);
}

/**
 * Petunjuk posisi dari kotak wajah, atau null kalau sudah pas.
 * Arah ditulis sesuai pratinjau yang dicerminkan: gambar asli di kiri berarti orangnya harus geser ke kiri.
 */
export function placementHint(box: { x: number; width: number }, frameWidth: number): string | null {
  const size = box.width / frameWidth;
  const center = (box.x + box.width / 2) / frameWidth;
  if (size < 0.22) return 'Dekatkan wajah ke kamera';
  if (size > 0.65) return 'Jauhkan sedikit wajah dari kamera';
  if (center < 0.35) return 'Geser sedikit ke kiri';
  if (center > 0.65) return 'Geser sedikit ke kanan';
  return null;
}

/** Langkah daftar wajah: lurus, toleh kiri, toleh kanan, lalu lurus lagi untuk diambil. */
export function enrollStep(step: number, ratio: number): { step: number; text: string; ok: boolean } {
  const straight = Math.abs(ratio - 0.5) < 0.08;
  if (step === 0) return straight ? { step: 1, text: 'Bagus. Sekarang toleh ke kiri', ok: true } : { step, text: 'Lihat lurus ke kamera', ok: false };
  if (step === 1) return ratio > 0.65 ? { step: 2, text: 'Bagus. Sekarang toleh ke kanan', ok: true } : { step, text: 'Toleh pelan ke kiri', ok: false };
  if (step === 2) return ratio < 0.35 ? { step: 3, text: 'Bagus. Kembali lihat lurus', ok: true } : { step, text: 'Toleh pelan ke kanan', ok: false };
  return straight ? { step: 4, text: 'Wajah terekam', ok: true } : { step, text: 'Kembali lihat lurus ke kamera', ok: false };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * enroll: arahkan posisi, toleh kiri dan kanan (foto diam tidak bisa lolos), lalu ambil descriptor.
 * verify: cukup lihat ke kamera, descriptor langsung dicocokkan dengan wajah terdaftar di server.
 */
export async function scanFace(video: HTMLVideoElement, mode: FaceMode, onHint: FaceHint, timeoutMs = 30000): Promise<number[]> {
  onHint('Menyiapkan pengenal wajah...', null);
  const faceapi = await loadFaceApi();
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
  const end = Date.now() + timeoutMs;
  let step = 0;
  let misses = 0;

  while (Date.now() < end) {
    const result = await faceapi.detectSingleFace(video, options).withFaceLandmarks().withFaceDescriptor();
    if (!result) {
      onHint('Wajah belum terlihat. Hadapkan wajah ke kamera', false);
      await wait(120);
      continue;
    }
    const placement = placementHint(result.detection.box, video.videoWidth || 640);
    if (placement) {
      onHint(placement, false);
      await wait(120);
      continue;
    }
    const ratio = yawRatio(result.landmarks.positions);
    const descriptor = Array.from(result.descriptor as Float32Array);

    if (mode === 'enroll') {
      const next = enrollStep(step, ratio);
      step = next.step;
      onHint(next.text, next.ok);
      if (step === 4) return descriptor;
    } else if (Math.abs(ratio - 0.5) >= 0.1) {
      onHint('Lihat lurus ke kamera', false);
    } else {
      onHint('Mencocokkan wajah...', true);
      const { supabase } = await import('../lib/supabase'); // dimuat di sini supaya fungsi murni di atas bisa dites tanpa React Native
      const { data, error } = await supabase.rpc('verify_face', { p_probe: descriptor });
      if (error) throw new Error('Gagal mencocokkan wajah: ' + error.message);
      if (data == null) throw new Error('Wajah Anda belum terdaftar. Daftarkan dulu di menu Profil.');
      if (data <= MATCH) {
        onHint('Wajah cocok', true);
        return descriptor;
      }
      onHint('Wajah tidak cocok dengan pemilik akun', false);
      if (++misses >= 3) throw new Error('Wajah tidak cocok dengan pemilik akun. Absen hanya bisa dilakukan oleh pemilik akun.');
      await wait(800);
    }
    await wait(120);
  }
  throw new Error('Waktu pemindaian habis. Coba lagi di tempat yang lebih terang.');
}
