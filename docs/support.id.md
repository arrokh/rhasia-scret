# Dukungan project

## Pilih jalur yang tepat

- **Panduan dan self-hosting:** mulai dari [indeks dokumentasi](README.md) dan
  [panduan self-hosting](self-hosting.md). Operator self-hosted bertanggung
  jawab atas provider, deployment, database, backup, dan dukungan retensinya.
- **Bug yang dapat direproduksi:** gunakan [template laporan bug](../.github/ISSUE_TEMPLATE/bug_report.yml).
  Sertakan commit atau release, browser serta kelas perangkat (desktop atau
  mobile), dan langkah reproduksi sintetis. Jangan sertakan konten Vault atau credential.
- **Permintaan fitur atau dokumentasi:** gunakan template publik yang sesuai.
  Fokuskan usulan pada perilaku produk, dokumentasi, atau pemeliharaan.
- **Kerentanan keamanan:** jangan membuka issue publik. Gunakan [formulir
  GitHub Security Advisory privat](https://github.com/arrokh/rhasia-scret/security/advisories/new)
  dan ikuti [`SECURITY.md`](../SECURITY.md).
- **Akun demo hosted atau permintaan penghapusan:** hubungi operator
  deployment. Maintainer repository tidak dapat memeriksa database operator
  self-hosted atau memulihkan konten Vault. Pengguna hosted juga dapat
  memulai alur Account Deletion khusus web dari menu akun setelah masuk. Alur
  ini segera dan permanen: ekspor setiap Vault beserta kunci terpisah yang
  hanya ada di client, atau nyatakan secara eksplisit bahwa backup dilewati.
  Email selesai hanya berisi ID receipt buram dan tidak dapat memulihkan data.

## Laporan dukungan yang aman

Laporan boleh berisi kode error yang direduksi, timestamp, nama route,
identifier release/commit, dan ID sintetis. Jangan pernah menyertakan password,
passphrase, OTP, secret TOTP, data QR, fragment Secure Share Link, cookie,
authorization header, token provider, URL database, kunci arsip, atau konten
Vault terdekripsi. Redaksi screenshot sebelum mengunggahnya.

## Pemulihan undangan Brankas Bersama

Pemilik sebaiknya menggunakan tautan undangan terbaru setelah mengundang
kembali penerima yang tautannya kedaluwarsa. Server tidak dapat memulihkan
tautan sebelumnya. Jika undangan kedaluwarsa, gunakan tindakan undang kembali
di sisi pemilik untuk membuat tautan baru.

Penerima harus masuk dengan email terverifikasi yang tepat, sesuai dengan
undangan pemilik. Setelah gangguan layanan atau jaringan sementara, coba
kembali tautan yang sama; undangan baru tidak diperlukan. Jika penerimaan
waktunya habis atau hasilnya belum pasti, periksa akses ke Brankas Bersama
yang tepat dari akun penerima yang dimaksud. Akses ke Vault lain tidak
membuktikan bahwa undangan ini telah diterima. Jika sesi masuk berakhir, masuk
kembali lalu buka tautan aktif terbaru dari pemilik.

Browser menggunakan tahap alur kerja dan kategori kegagalan terbatas tanpa
menyertakan fragment tautan atau konten Vault. Referensi permintaan yang
ditampilkan adalah nilai korelasi buram, bukan bukti bahwa penukaran berhasil
atau gagal; referensi hanya muncul jika server mengembalikan ID buram yang
tervalidasi. Referensi itu dapat membantu dukungan memeriksa suatu kejadian,
tetapi jangan menyimpulkan penyebab historis hanya dari error umum. Laporan dukungan boleh memuat referensi, perkiraan waktu dan
zona waktu, browser, route, serta teks error yang aman. Jangan pernah
menyertakan URL atau fragment undangan.

## Triage dan eskalasi

Maintainer memberi label bug, fitur, dokumentasi, keamanan, atau pertanyaan;
mereproduksinya dengan data sintetis; dan menautkan ADR atau issue yang
relevan. Laporan keamanan mengikuti proses embargo dan pengungkapan dalam
[`SECURITY.md`](../SECURITY.md). Perubahan yang memblokir release dieskalasikan
ke maintainer sebelum deployment atau merge.

Companion bahasa Inggris adalah [`support.md`](support.md).
