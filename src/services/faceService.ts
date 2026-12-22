// Absen wajah di web: face-api dimuat dari CDN hanya saat dipakai, supaya bundle aplikasi tidak membengkak.
// shortcut: web saja; APK perlu versi WebView atau modul native sebelum add-on 'face' dipakai di HP.

const CDN = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15';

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

/** Posisi hidung di antara dua ujung rahang: sekitar 0.5 saat menghadap kamera. */
export function yawRatio(points: { x: number }[]): number {
  const left = points[0].x;
  const right = points[16].x;
  return (points[30].x - left) / (right - left || 1);
}

/** Tahap cek keaktifan: harus menoleh ke dua sisi lalu kembali menghadap kamera. Foto diam tidak bisa lolos. */
export function nextStage(stage: { left: boolean; right: boolean }, ratio: number) {
  return { left: stage.left || ratio < 0.35, right: stage.right || ratio > 0.65 };
}

/**
 * Pindai wajah dari video kamera: menoleh kiri dan kanan, lalu ambil descriptor saat menghadap lurus.
 * onHint dipakai untuk menampilkan petunjuk ke karyawan.
 */
export async function scanFace(video: HTMLVideoElement, onHint: (text: string) => void, timeoutMs = 25000): Promise<number[]> {
  onHint('Menyiapkan pengenal wajah...');
  const faceapi = await loadFaceApi();
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
  const end = Date.now() + timeoutMs;
  let stage = { left: false, right: false };

  while (Date.now() < end) {
    const result = await faceapi.detectSingleFace(video, options).withFaceLandmarks().withFaceDescriptor();
    if (!result) {
      onHint('Wajah belum terlihat. Hadapkan wajah ke kamera.');
    } else {
      const ratio = yawRatio(result.landmarks.positions);
      stage = nextStage(stage, ratio);
      if (!stage.left || !stage.right) {
        onHint('Tolehkan kepala pelan ke kiri, lalu ke kanan.');
      } else if (Math.abs(ratio - 0.5) < 0.08) {
        return Array.from(result.descriptor as Float32Array);
      } else {
        onHint('Sekarang lihat lurus ke kamera.');
      }
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('Waktu pemindaian wajah habis. Coba lagi di tempat yang lebih terang.');
}
