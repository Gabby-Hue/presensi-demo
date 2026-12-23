# Desain PresensiPro

Dipakai karyawan di HP (sering terburu-buru, di luar ruangan, segala umur) dan admin di laptop atau HP. Ukurannya satu: orang yang baru pertama membuka langsung tahu harus menekan apa.

## Ciri khas: garis hari kerja

Satu garis dari jam masuk sampai jam pulang, dengan cap presensi di atasnya (`ui/DayRail.tsx`). Muncul di beranda karyawan, papan kehadiran admin, dan rincian satu hari. Jangan dipakai sebagai hiasan di tempat lain.

## Warna

Semua dari `theme.ts`; jangan menulis hex di layar.

- biru `primary`: tindakan utama, pilihan aktif, blok jam di beranda dan halaman masuk.
- Hijau `masuk`, oranye `pulang`, merah `izin`/`danger`: hanya untuk arti itu.
- Teks berwarna memakai versi gelap: `primaryDark`, `successInk`, `warningInk`, `dangerInk`. Di atas oranye, teks memakai `ink`.
- Teks kedua memakai `muted`. `faint` hanya untuk garis dan ikon pasif.

## Huruf

- Atkinson Hyperlegible Next lewat `ui/Text`. Jangan impor `Text`/`TextInput` dari react-native.
- Ukuran hanya dari `fontSize`; terkecil 13.
- Bobot: 400 isi, 500 label, 600 judul dan nama, 700 hanya jam dan angka besar.
- Huruf kalimat biasa. Tanpa kapital semua, jarak huruf, atau miring.
- Angka jam, uang, dan jumlah: `fontVariant: ['tabular-nums']`.

## Permukaan

- Datar. Bayangan hanya `neoShadow.lg` untuk dialog dan sheet.
- `Card` adalah satu-satunya wadah. Di dalamnya baris dipisah garis 1px, bukan kartu lagi.
- Tanpa kotak ikon di sebelah judul, tanpa garis warna di satu sisi kotak.

## Status, bukan badge

Status ditulis sebagai kata berwarna (`ui/Badge`, tanpa kotak). Jumlah di dalam kalimat ditulis sebagai angka biasa. Tidak ada pil, label kapital, atau titik hias.

## Kontrol

- Tinggi tombol dan input 52; area sentuh minimal 44.
- Satu tombol biru solid per bagian. Tindakan lain berupa garis tepi atau teks biru.
- Tindakan umum di baris daftar memakai `ui/IconButton`: pensil edit, tempat sampah merah hapus, panah unduh, kalender riwayat absen, gembok kunci perangkat (tertutup = terkunci, terbuka abu-abu = belum). Tindakan yang tidak umum memakai teks.
- Hapus selalu lewat konfirmasi.
- Kata sandi selalu `ui/PasswordInput` (ikon mata). Isi kolom dan dropdown sama-sama `fontSize.sm` dengan jarak kiri 14.
- Garis fokus kolom digambar di dalam tepinya (`public/index.html`). Kotak bertepi yang membungkus isian diberi `{...fieldBox}`, supaya garisnya satu dan mengikuti kotak.
- Tab dan pilihan turun baris kalau tidak muat, tidak digulir ke samping.
- Dropdown dan pemilih tanggal memakai `ui/Popover`: melayang di atas isi, tidak pernah mendorongnya. Periode selalu lewat `ui/PeriodPicker`, yang tetap terbuka sampai Selesai atau ketukan di luar.
- Angka ringkasan memakai `ui/Stats`: kotak bergaris, dengan warna yang sama seperti di kalender atau grafik.

## Kata

- Bahasa Indonesia sehari-hari. Hindari istilah Inggris kalau ada padanannya.
- Judul menyebut isinya. Penjelasan hanya bila menjawab pertanyaan nyata, satu kalimat.
- Gabungkan keterangan dengan koma, bukan titik tengah. Tanpa emoji, tanda centang ketikan, atau panah ketikan.

## Orang

`ui/Avatar`: foto, atau satu huruf pertama di lingkaran netral (`surfaceMuted`). Tidak pernah hitam atau biru.

## Navigasi dan lebar layar

- Karyawan: Presensi, Kegiatan, Profil, Kalender, Pengajuan. Profil selalu lingkaran di tengah, di bar bawah (HP) maupun bar atas (lebar 900 ke atas).
- Laptop memakai dua kolom dengan lebar isi 1116, bukan kolom HP yang direntangkan. Beranda: jam di kiri, panel absen di kanan. Pengajuan: daftar di kiri, form di kanan.
- Menu admin PT dikelompokkan lewat `group` di `TABS`: Harian, Karyawan, Laporan, Pengaturan. Bar bawah HP: Hari ini, Persetujuan, Karyawan, Laporan.
- Admin PT baru melihat `SetupGuide` di Hari ini sampai empat langkahnya selesai. Data contoh trial tidak dihitung (`utils/setup.ts`).
- Sisa cuti selalu ditulis `Sisa cuti 8/12 hari` lewat `leaveBalance` (utils/payroll.ts). Pengajuan yang menunggu sudah dikurangi.
- Pengajuan karyawan satu daftar untuk semua jenis, yang menunggu di atas. Jenis dipilih di dalam form.
- Form di dalam kartu admin memakai dua kolom di laptop dan satu di HP (`flexBasis` 300), tidak dibatasi lebar sampai menyisakan ruang kosong di kanan.
- Jam login mengikuti zona perangkat dan menyebut namanya. Jam di beranda karyawan selalu WIB, sama dengan aturan absennya.
- Lonceng dan ajakan "Aktifkan notifikasi" admin cabang hanya di Hari ini.
- Tab selalu lewat `useTab` (utils/nav.ts), supaya punya alamat dan Back bekerja. Jendela atau form yang menutupi layar memanggil `useBack`; `ui/Modal`, `ConfirmDialog`, dan `Popover` sudah.
- Jenis notifikasi baru ditambahkan ke `TAB_OF` (ui/NotificationBell) dan ke `on_notification_insert` di database.
- Selama data dimuat tampilkan "Memuat data...", jangan pesan kosong. Data yang gagal dimuat ulang tidak menghapus isi layar.

## Grafik

- Komponen ada di `ui/Chart`, tanpa pustaka tambahan. Angkanya selalu tertulis, tidak hanya warna.
- Status memakai `DAY_PALETTE`; PT dan departemen memakai `chartColors` menurut urutan tetap, selebihnya digabung "Lainnya".
- Persentase hanya boleh berupa batang. Lingkaran hanya untuk jumlah yang bisa ditotal.

## Daftar panjang

- Anggap satu PT punya 50 karyawan. Daftar karyawan memakai `ui/DepartmentFilter`, dan pekerjaan yang berulang per orang punya cara sekaligus.
- Tindakan sekaligus hanya mengenai yang sedang tampil, tombolnya menyebut jumlahnya, dan yang sulit dibatalkan lewat konfirmasi.
- Simpan sekaligus memakai satu permintaan ke database, supaya tidak tersimpan setengah.

## Shift dan slip gaji

- Perubahan jadwal, jam shift, hapus shift, atau jam kantor (`hoursHistory`) berlaku mulai hari itu. Tanggal lampau dibaca dari `shiftHistory` lewat `scheduleFor`, jangan membaca `shiftSchedule` langsung.
- Warna shift dipilih admin dari `shiftColors` dan unik dalam satu departemen. Warna tidak boleh berubah karena shift lain diubah. Merah muda hanya untuk libur.
- Form gaji adalah slipnya: tiap angka muncul sekali, di tempat ia diisi. Urutannya pendapatan, potongan, gaji diterima. Baris tambahan tidak ada sampai admin menambahkannya.
- Simpan menyimpan semua isian slip dan masih bisa diubah; Finalkan mengunci dan menampilkannya ke karyawan. Jangan ada tombol yang hanya menyimpan sebagian.
- Angka otomatis tampil sebagai teks, angka yang boleh diubah tampil sebagai kolom isian.

## Foto absen

- Stempel digambar di bawah foto, tidak menutupi wajah: jam besar, sesi dan tanggal, tempat dan jarak, nama. Tanpa kotak, koordinat, atau huruf kapital semua.
- Tanda bukti muncul hanya setelah tersimpan, dan tidak mengulang isi stempel.
- Foto absen ditampilkan utuh (`contain`), supaya stempelnya tidak terpotong.

## Lembar cetak

- Semua lewat `services/printService.ts`: A4 tegak, huruf dan warna aplikasi, satu kop (logo, judul dan periode di kiri, nama PT di kanan), tanda tangan di bawah. Rekap sebulan muat satu halaman.
- Baris tabel dipisah garis tipis, tanpa kepala tabel gelap. Status berupa kata, supaya tetap terbaca di printer hitam putih.
- Teks dari pengguna selalu lewat `esc()`.

## Laporan

- Status, telat, dan lembur per hari selalu dari `utils/monthDays.ts` (aturan gaji), supaya kalender, tabel, cetakan, dan slip sama.
- Sebulan: satu tabel per departemen, warna kalender ditambah huruf. Ketuk kotak membuka `DayDetail`, yang juga dipakai riwayat karyawan.
- Pilih dulu jenisnya, Hari ini, Sebulan, atau Kegiatan. Judul, isi, dan satu tombol unduh mengikuti pilihan itu; periode dan karyawan dipilih di dialog unduh.
- Ketuk nama untuk melihat, ikon unduh hanya di baris departemen. Unduhan untuk menghitung gaji ada di menu Gaji.

## Bahasa

- Teks di kode tetap ditulis dalam bahasa Indonesia. `Text`, `TextInput`, `Alert`, lembar cetak, dan Excel menerjemahkannya lewat `src/i18n/en.json`. Label pembaca layar di komponen react-native memakai `t()`.
- Menambah atau mengubah kalimat berarti menambah barisnya di `en.json` (`{1}` untuk bagian yang berubah). Kalimat yang belum ada tampil dalam bahasa Indonesia.
- Data karyawan, stempel foto, dan notifikasi HP tidak diterjemahkan.
