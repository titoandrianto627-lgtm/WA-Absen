# Security Specification — SAPA MAJA Firestore Rules

## 1. Data Invariants
1. Hanya akun Google terverifikasi (`email_verified == true`) yang terdaftar dan aktif di `authorizedUsers` (atau email Admin utama ter-bootstrap) yang dapat membaca/menulis data sekolah.
2. Peran `piket` hanya boleh membaca `students`, `settings/school`, `holidays`, dan `attendance`, serta membuat `attendance` baru (khusus `qr_usb`/`qr_camera`) dan log WA berstatus `menunggu`. `piket` dilarang mengakses `studentContacts`, `waliKelasOverrides`, `authorizedUsers` (daftar penuh), maupun mengubah `settings/school`, `holidays`, dan `students`.
3. Nomor telepon orang tua (PII) terisolasi pada `/studentContacts/{nis}` dan hanya dapat diakses oleh `admin`.
4. ID dokumen absensi wajib deterministik `{dateKey}_{nis}` dan merujuk ke `students/{nis}` yang benar-benar ada, mencegah scan ganda dan record yatim (orphan).
5. `recordedByUid`, `createdBy`, `updatedBy`, dan timestamp (`request.time`) divalidasi secara ketat di sisi server.
6. Field tambahan (shadow fields) dan string berlebih diblokir dengan `keys().hasAll()`, `keys().hasOnly()`, batas `.size()`, serta regex pola.

## 2. The "Dirty Dozen" Attack Payloads (Wajib PERMISSION_DENIED)
1. **Unverified Admin Spoof**: Token dengan email admin namun `email_verified: false` mencoba membaca `/students`.
2. **Unauthorized Google User**: Akun Google terverifikasi yang tidak ada di `authorizedUsers` mencoba `list /attendance`.
3. **Piket Privilege Escalation**: User `piket` mencoba menulis `role: "admin"` pada `/authorizedUsers/{selfKey}`.
4. **Piket PII Scrape**: User `piket` mencoba `get` atau `list` pada `/studentContacts`.
5. **Piket Manual Admin Bypass**: User `piket` mencoba `create /attendance/{id}` dengan `method: "manual_admin"`.
6. **Piket Tamper Settings**: User `piket` mencoba mengubah `entryDeadline` pada `/settings/school`.
7. **Piket Access Wali Kelas**: User `piket` mencoba `list` atau `create` pada `/waliKelasOverrides`.
8. **Shadow Field Injection**: Admin mencoba `create /students/2026999` dengan field liar `isBypassed: true`.
9. **Client Timestamp Forgery**: User mencoba `create /attendance/2026-12-27_2026001` dengan `scannedAt` mundur 1 jam dari `request.time`.
10. **Orphan Attendance Record**: User mencoba `create /attendance/2026-12-27_9999999` untuk NIS yang tidak ada di `/students`.
11. **ID Poisoning**: User mencoba membuat dokumen dengan ID 200 karakter atau simbol ilegal (`../admin`).
12. **Impersonated Author**: User mencoba `create /attendance/{id}` dengan `recordedByUid` milik pengguna lain.
