# PresensiPro backend (Supabase)

Backend tidak punya server sendiri: aplikasi bicara langsung ke Supabase (Postgres + Auth + Storage + Edge Function).
Keamanan dijaga oleh RLS (izin per baris), trigger, dan fungsi SECURITY DEFINER di database.

## Isi folder

- `migrations/` skema lengkap, jalankan berurutan sesuai nama file.
- `functions/admin-set-password/` Edge Function ganti sandi.
- `tests/isolation_audit.sql` cek bahwa admin PT A tidak bisa membaca data PT B.

## Cara deploy ke project Supabase baru

```
npx supabase login
npx supabase link --project-ref <REF_PROJECT_BARU>
npx supabase db push
npx supabase functions deploy admin-set-password
```

Lalu di aplikasi isi `EXPO_PUBLIC_SUPABASE_URL` dan `EXPO_PUBLIC_SUPABASE_ANON_KEY` milik project baru.
Akun superadmin pertama: daftar lewat Auth, lalu `update profiles set role='superadmin' where email='...'` di SQL editor.

## API

Semua lewat `https://<ref>.supabase.co`, header `apikey: <anon key>` dan, setelah login, `Authorization: Bearer <token>`.

### Auth
- `POST /auth/v1/token?grant_type=password` login email + sandi.

### Tabel (`/rest/v1/<tabel>`), dibatasi RLS per PT
| Tabel | Isi | Siapa boleh |
|---|---|---|
| profiles | akun karyawan, admin | diri sendiri; admin PT yang sama; superadmin |
| attendances | absen masuk, pulang, izin | pemilik; admin PT yang sama |
| companies | PT, paket, logo, nomor admin | anggota PT baca; admin PT ubah profil; paket hanya superadmin |
| departments, office_settings, shifts, shift_swaps | data kantor | per PT |
| salaries, payslips, payroll_rules | gaji (add-on payroll) | admin PT; karyawan baca slip sendiri |
| activities, notifications, push_subscriptions | kegiatan, notifikasi | per user / per PT |
| audit_logs | jejak perubahan | admin PT; superadmin |
| plans | daftar paket | semua yang login |
| invoices | tagihan | superadmin; admin PT baca miliknya |
| login_logs | log login (diisi lewat record_login, tidak bisa ditulis langsung) | superadmin: login admin PT; admin PT: login admin dan karyawan PT-nya |
| employee_passwords | salinan sandi karyawan | admin PT yang sama; superadmin |

### RPC (`POST /rest/v1/rpc/<nama>`)
Tanpa login:
- `login_email_for(identifier)` nama/username ke email, untuk login pakai nama.
- `company_branding(p_slug)` nama, logo, nomor admin PT untuk halaman login `?pt=`.
- `vapid_public_key()`, `today_wib()`, `payroll_price()`.

Wajib login:
- `verify_face(p_probe real[])` jarak wajah dengan wajah terdaftar milik sendiri.
- `record_login(p_device)` dipanggil setelah login: catat log; login pertama admin PT memulai masa aktif 1 bulan.
- `company_colleagues()` rekan satu PT (data terbatas).
- `company_attendance_brief(from_date)` ringkasan kehadiran PT.
- `company_has_addon`, `company_locked`, `my_company_id`, `my_role`, `is_admin`, `is_superadmin` pembantu RLS.
- `create_invoice(p_company)`, `pay_invoice(p_invoice)`, `import_trial(...)` hanya superadmin (dicek di dalam fungsi).

### Edge Function
- `POST /functions/v1/admin-set-password` body `{ userId, password }`. Superadmin, admin PT yang sama, atau diri sendiri.

### Storage (`/storage/v1/object/...`)
Bucket publik: `avatars` (foto profil, logo PT), `attendance-photos`, `attendance-docs`. Upload wajib login.

## Catatan keamanan yang diketahui

1. `employee_passwords` menyimpan sandi karyawan dalam teks biasa (permintaan pemilik aplikasi). Kalau database bocor, semua sandi ikut bocor.
2. `login_email_for` bisa dipanggil tanpa login: siapa pun yang tahu nama lengkap karyawan bisa mendapat emailnya.
3. Bucket storage publik: foto absen dan dokumen izin bisa dibuka siapa saja yang tahu URL-nya.
4. Absen wajah hanya cek di web dan tanpa cek kedip: foto wajah orang lain di layar HP masih bisa lolos.
5. Supabase Auth: proteksi sandi bocor (HaveIBeenPwned) belum dinyalakan, nyalakan di Dashboard > Auth.
6. Peringatan linter "trigger function bisa dipanggil lewat RPC" (guard_attendance, enforce_*_quota, check_attendance_face) tidak berbahaya: fungsi trigger gagal kalau dipanggil langsung.
