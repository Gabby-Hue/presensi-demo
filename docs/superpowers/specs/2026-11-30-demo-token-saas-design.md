# Desain: Demo Token untuk SaaS PresensiPro

Status: draft untuk approval
Tanggal: 2026-11-30
Repo: `D:\Magang\absen\epresensi-supabase`

## 1. Ringkasan

Calon klien masuk ke demo lewat link unik:

```
https://demo.presensipro.com/?t=<token>
```

Setiap token terhubung ke **satu company demo sendiri** yang sudah disiapkan sebelumnya (Opsi 2: sandbox per prospect, provision saat token dibuat). Demo memakai **Supabase project terpisah** dari production, jadi data demo tidak pernah bercampur dengan data pelanggan asli.

Token dibuat oleh superadmin dari aplikasi utama. Token bisa dicabut, punya masa berlaku, dan aktivitas terakhirnya bisa dilihat.

## 2. Kenapa

- Demo yang bisa dicoba sendiri lebih meyakinkan daripada presentasi.
- Satu sandbox per prospect menghindari data saling tabrakan.
- Link unik bisa dikirim lewat email/WhatsApp dan dilacak.
- Project terpisah mengurangi risiko demo merusak data production.
- Token bisa expired/dicabut, jadi akses demo tidak menggantung selamanya.

## 3. Goals

- Superadmin bisa membuat link demo untuk prospect dalam < 1 menit.
- Prospect bisa masuk demo tanpa daftar dan tanpa tahu password.
- Setiap prospect melihat company demo dengan data contoh yang realistis.
- Token bisa expired, dicabut, dan dilacak.
- Demo bisa di-reset/dihapus tanpa menyentuh production.
- Data demo antar prospect tidak saling terlihat.

## 4. Non-goals

- Billing/subscription otomatis.
- Self-serve signup demo publik tanpa campur tangan sales.
- Integrasi WhatsApp/email untuk notifikasi demo.
- Full RBAC untuk semua role (cukup isolasi per company dulu).
- Demo untuk aplikasi native (fokus web).

## 5. Anti-goals

- Menaruh service role key di frontend.
- Memakai satu company demo untuk semua prospect.
- Mengandalkan password demo yang dibagikan.
- Menaruh demo di project production tanpa RLS.
- Menyimpan token dalam bentuk plaintext di database/log.

## 6. Konstrain teknis yang sudah ada

- Frontend: Expo React Native + web, bukan Next.js, tanpa router. Navigasi berbasis state di `App.tsx`.
- Supabase client: `detectSessionInUrl: false` di `src/lib/supabase.ts`.
- `profiles.id` REFERENCES `auth.users(id)`, jadi setiap karyawan demo butuh auth user.
- `profiles.company_id` ON DELETE SET NULL, bukan CASCADE. Cleanup harus eksplisit.
- Trigger `trg_cleanup_auth_user` menghapus `auth.users` saat profile dihapus.
- RLS di project sekarang terbuka (`USING (true)`).
- Edge Function `send-push` sudah ada di production, tapi source-nya tidak ada di repo.
- Deployment web: Vercel, build `npx expo export --platform web`, output `dist`.

## 7. Pendekatan yang dipertimbangkan

### Opsi 1 — Satu tenant demo + token gate
Semua token masuk ke company demo yang sama.
- Plus: paling cepat.
- Minus: data campur, tidak personal.

### Opsi 2 — Sandbox per prospect, provision saat token dibuat (DIPILIH)
Setiap token dibuat bersama company demo + seed data + admin user.
- Plus: pengalaman terbaik, data bersih, bisa dilacak.
- Minus: butuh provisioning + cleanup.

### Opsi 3 — Sandbox per prospect, lazy provision saat pertama dibuka
Token hanya menyimpan template; company dibuat saat klik pertama.
- Plus: tidak ada tenant kosong.
- Minus: edge case lebih banyak.

### Isolasi project
- **Project demo terpisah (DIPILIH).** Production tetap di project sekarang; demo di project baru.
- Alternatif satu project ditolak karena RLS belum siap dan risiko data production.

## 8. Arsitektur

### 8.1 Topologi

```
Production
  app.presensipro.com
  Vercel project: epresensi-supabase
  Supabase project: wjdexntvziblqcurcveb (existing)

Demo
  demo.presensipro.com
  Vercel project: epresensi-demo (baru)
  Supabase project: presensipro-demo (baru)
```

Kode tetap satu repo. Perbedaan hanya environment variable:

```
EXPO_PUBLIC_SUPABASE_URL=https://<demo-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<demo anon key>
EXPO_PUBLIC_DEMO_MODE=true
```

### 8.2 Tabel baru di project demo

```sql
-- Token akses demo
create table public.demo_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  company_id uuid not null references public.companies(id) on delete cascade,
  prospect_name text not null,
  prospect_email text,
  created_by text,
  expires_at timestamptz not null,
  status text not null default 'active'
    check (status in ('active', 'revoked', 'expired')),
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

-- Event tracking sederhana
create table public.demo_events (
  id uuid primary key default gen_random_uuid(),
  token_id uuid references public.demo_tokens(id) on delete cascade,
  event text not null,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);
```

Tambahan di `companies` (khusus project demo):

```sql
alter table public.companies
  add column if not exists is_demo boolean not null default true,
  add column if not exists demo_expires_at timestamptz;
```

Catatan: `status` token dan `companies.demo_expires_at` sebaiknya konsisten. `demo-cleanup` menandai token expired dan menghapus company setelah masa tenggang.

### 8.3 Spesifikasi token

- 32 byte random, di-encode base64url (43 karakter).
- Yang disimpan: `sha256(token)` dalam `token_hash`, bukan token asli.
- URL: `https://demo.presensipro.com/?t=<token>`.
- Default expiry: 7 hari dari pembuatan.
- Maksimum: 14 hari.
- Bisa dicabut kapan saja (`status='revoked'`).
- Satu token boleh dipakai berkali-kali sampai expired.
- Setelah login, token dihapus dari URL (`history.replaceState`).

### 8.4 Alur pembuatan token (sales/superadmin)

1. Superadmin login ke aplikasi utama.
2. Buka menu **Demo Links**.
3. Isi: nama prospect, email, label company, masa berlaku (default 7 hari).
4. Frontend memanggil Edge Function `demo-admin` di project utama.
5. `demo-admin` memverifikasi JWT pemanggil adalah `superadmin`.
6. `demo-admin` memakai service role project demo untuk:
   - membuat company demo,
   - membuat admin auth user demo,
   - membuat 10–12 auth user karyawan demo,
   - insert profiles,
   - memanggil RPC `seed_demo_data(company_id, employee_ids)`,
   - membuat token + hash,
   - mencatat event `created`.
7. `demo-admin` mengembalikan URL demo.
8. Superadmin copy link dan kirim ke prospect.

Kenapa `demo-admin` di project utama: verifikasi superadmin dan service role production tetap di project utama; service role project demo hanya disimpan sebagai secret Edge Function, tidak pernah ke browser.

### 8.5 Alur login prospect

1. Prospect buka `https://demo.presensipro.com/?t=<token>`.
2. `App.tsx` mendeteksi parameter `t` sebelum restore session.
3. Frontend memanggil Edge Function `demo-login` di project demo.
4. `demo-login`:
   - hash token,
   - cari `demo_tokens` by `token_hash`,
   - cek `status='active'` dan `expires_at > now()`,
   - update `last_seen_at`, catat event `opened`,
   - ambil email admin demo,
   - panggil `auth.admin.generateLink({ type: 'magiclink', email, options: { redirectTo: 'https://demo.presensipro.com' } })`,
   - kembalikan `action_link`.
5. Frontend redirect ke `action_link`.
6. Supabase Auth memproses magic link dan membuat session.
7. `App.tsx` restore session, ambil profile, load data company demo.
8. `App.tsx` hapus `?t=` dari URL.
9. Kalau token invalid/expired: tampilkan layar error dengan CTA "Minta demo baru".

Catatan: `detectSessionInUrl` harus `true` di build demo, atau frontend memproses hash token Supabase secara manual. Rekomendasi: set `detectSessionInUrl: process.env.EXPO_PUBLIC_DEMO_MODE === 'true'` agar production tidak berubah.

### 8.6 Alur cleanup

Edge Function `demo-cleanup`, dijalankan harian (Supabase Scheduled Function atau cron eksternal):

1. Tandai token `expired` jika `expires_at < now()`.
2. Untuk company dengan `demo_expires_at < now() - interval '3 days'`:
   - hapus `attendances`, `activities`, `shift_swaps`, `notifications`, `push_subscriptions`, `audit_logs` milik company,
   - hapus `profiles` milik company (trigger akan hapus auth users),
   - hapus `departments`, `office_settings`, `shifts`,
   - hapus `companies`.
3. Catat event `expired`/`deleted`.
4. Hapus `demo_events` yang lebih tua dari 90 hari.

Karena `profiles.company_id` ON DELETE SET NULL, cleanup tidak boleh hanya menghapus company. Harus eksplisit.

### 8.7 Seed data demo

Company:
- Nama: `Demo — <Prospect Name>` (fallback `PT Demo Nusantara`).

Departemen:
- Operasional, Keuangan, HR, Sales.

Kantor:
- Jakarta (geofence radius 150 m).
- Surabaya (geofence radius 200 m).

Shift:
- Pagi 08:00–17:00, telat setelah 08:30.
- Siang 13:00–21:00.
- Malam 21:00–05:00.

Karyawan:
- 12 profile: 1 admin demo + 11 karyawan.
- Nama Indonesia, departemen bervariasi, shift bervariasi.
- 2 karyawan punya jadwal shift per hari.

Absensi:
- 60 hari terakhir, hari kerja saja.
- 85–90% hadir tepat waktu.
- 5–10% telat.
- 2–3 hari alpha.
- 2 pengajuan izin approved.
- 1 pengajuan izin pending.
- 1 tukar shift approved.

Aktivitas:
- 5–8 catatan kegiatan proyek.

Notifikasi:
- 2–3 notifikasi contoh.

Semua tanggal relatif terhadap `now()` supaya demo selalu terlihat baru.

Catatan implementasi seed: karena `profiles.id` terikat `auth.users`, Edge Function harus membuat auth user dulu via Admin API, lalu insert profile, lalu seed data yang mereferensikan profile IDs. Jangan membuat profile dengan UUID palsu.

### 8.8 Frontend

File baru:
- `src/services/demoService.ts` — panggil `demo-login`, parse token dari URL, bersihkan URL.
- `src/components/demo/DemoLoadingScreen.tsx` — loading/error saat menyiapkan demo.

Perubahan:
- `App.tsx`: deteksi `?t=` sebelum `checkCurrentSession`; kalau ada token, jalankan alur demo.
- `src/lib/supabase.ts`: `detectSessionInUrl` aktif hanya di mode demo.
- Banner global "MODE DEMO — data contoh, akan dihapus otomatis" di header/dashboard.
- Di mode demo, sembunyikan/disable:
  - ganti password,
  - hapus company,
  - kirim push notification nyata,
  - undang user lewat email nyata.
- Menu **Demo Links** untuk superadmin (hanya tampil di production/main app, bukan di demo).

Demo tetap boleh:
- absen masuk/pulang,
- ajukan izin,
- tukar shift,
- lihat rekap/export,
- ubah pengaturan kantor/shift.

### 8.9 RLS project demo

Project terpisah bukan berarti RLS boleh kosong. Sesama prospect tetap tidak boleh saling melihat.

Policy minimum:
- `profiles`: user hanya bisa select profile dengan `company_id` yang sama.
- `companies`: user hanya bisa select company sendiri.
- `departments`, `office_settings`, `shifts`, `attendances`, `activities`, `audit_logs`, `notifications`, `push_subscriptions`, `shift_swaps`: filter `company_id`.
- Admin company boleh insert/update/delete data company-nya.
- Karyawan hanya boleh insert/update data miliknya sendiri.
- Service role tetap bypass untuk provisioning/cleanup.

Ini bukan RBAC penuh; tujuannya isolasi tenant demo.

### 8.10 Tracking

`demo_events` mencatat minimal:
- `created`
- `opened`
- `logged_in`
- `revoked`
- `expired`
- `deleted`

Di menu Demo Links tampilkan:
- status token,
- dibuat kapan,
- expired kapan,
- terakhir dilihat,
- jumlah opened.

## 9. Deployment

### Supabase
1. Buat project demo baru.
2. Jalankan `supabase_schema.sql` + semua migrasi yang relevan.
3. Jalankan migrasi tambahan demo (`demo_tokens`, `demo_events`, `companies.is_demo`).
4. Terapkan RLS demo.
5. Deploy Edge Functions:
   - `demo-login` (project demo)
   - `demo-cleanup` (project demo)
   - `demo-admin` (project utama)
6. Set secret:
   - project utama: `DEMO_SUPABASE_URL`, `DEMO_SERVICE_ROLE_KEY`
   - project demo: `SUPABASE_SERVICE_ROLE_KEY` (otomatis), `DEMO_SITE_URL`
7. Atur Auth URL:
   - Site URL: `https://demo.presensipro.com`
   - Redirect URLs: `https://demo.presensipro.com/**`

### Vercel
1. Buat Vercel project baru `epresensi-demo`.
2. Hubungkan repo yang sama.
3. Set env demo.
4. Pasang domain `demo.presensipro.com`.
5. Pastikan production project tidak memakai env demo.

## 10. Fase implementasi

### Fase 1 — Fondasi demo project
- Buat Supabase project demo.
- Schema + migrasi + RLS.
- Seed function.
- Uji manual dengan token yang di-insert via SQL.

### Fase 2 — Login token
- Edge Function `demo-login`.
- `demoService` + `DemoLoadingScreen`.
- Handle `?t=` dan magic link di `App.tsx`.
- Banner mode demo.

### Fase 3 — Provisioning + admin UI
- Edge Function `demo-admin`.
- Menu Demo Links (create/list/revoke/copy).
- Provisioning company + auth users + seed.

### Fase 4 — Cleanup + tracking
- `demo-cleanup` terjadwal.
- `demo_events` + statistik di menu.
- Revoke/expire behavior.

### Fase 5 — QA & launch
- Uji semua skenario di bagian 11.
- Deploy demo domain.
- Buat 3 token percobaan.

## 11. Testing

- Token valid → masuk ke company yang benar.
- Token expired → layar error, tidak bisa masuk.
- Token revoked → layar error.
- Token dipakai ulang → tetap bisa sampai expired.
- Reload setelah login → session tetap.
- Demo A tidak bisa melihat data Demo B (uji via anon key + query lintas company).
- Cleanup menghapus company, profiles, auth users, dan data terkait.
- Magic link redirect kembali ke `demo.presensipro.com`, bukan production.
- `?t=` hilang dari URL setelah login.
- Mode demo menyembunyikan aksi berbahaya.
- Production tidak terpengaruh (`EXPO_PUBLIC_DEMO_MODE` false).

## 12. Keputusan default

- Expiry token: 7 hari.
- Maksimum expiry: 14 hari.
- Jumlah karyawan demo: 12.
- Demo bisa diubah (bukan read-only), karena lebih meyakinkan.
- Lead capture: manual oleh sales saat membuat token (belum ada form publik).
- Token dibuat oleh superadmin, bukan otomatis dari landing page.
- Satu token = satu company demo.
- Cleanup setelah 3 hari lewat expiry.

## 13. Risiko

- Magic link Supabase bisa ribet kalau URL redirect belum dikonfigurasi.
- Membuat 12 auth user per demo bisa lambat; perlu timeout dan idempotensi.
- Cleanup bisa meninggalkan orphan kalau FK tidak ditangani.
- Dua project bisa drift; perlu checklist migrasi.
- RLS demo tetap harus diuji, jangan anggap project terpisah otomatis aman.

## 14. Yang diserahkan ke builder

- Struktur file Edge Function dan cara deploy.
- Apakah `demo-admin` memanggil Admin API demo langsung atau lewat `demo-provision` terpisah.
- Detail SQL seed dan distribusi data acak.
- Desain visual menu Demo Links dan banner demo.
- Apakah tracking pakai tabel saja atau ditambah analytics.
