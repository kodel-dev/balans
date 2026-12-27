---
title: Spesifikasi formal
description: Referensi spesifikasi bahasa Balans dalam Bahasa Indonesia, tata bahasa, diagnostik, aturan runtime, dan kontrak CLI.
---
Halaman ini merangkum kontrak formal dalam Bahasa Indonesia. Untuk implementasi yang membutuhkan tata bahasa EBNF, definisi tipe, dan katalog diagnostik kata demi kata, gunakan [spesifikasi normatif lengkap (English)](/docs/spec/) yang dihasilkan langsung dari [SPEC.md](https://github.com/kodel-dev/balans/blob/main/SPEC.md). Bahasa dan skema report tetap versi 0.1.0.

## 1. Encoding dan leksikal

Sumber berformat UTF-8, CRLF dinormalisasi ke LF. Komentar dimulai dengan `#`, hingga baris berakhir. Blok menggunakan spasi, bukan tab. Lexer memakai stack indentasi serta menghasilkan token INDENT, DEDENT, NEWLINE dan EOF. Newline di dalam tanda kurung diabaikan. Semua token dan AST menyimpan posisi sumber 1-indexed.

## 2. Grammar dan tipe

Deklarasi tingkat atas: `resource`, `param`, `faucet`, `sink`, `rule`, `simulate`, `assert`. Resource menyimpan nilai awal dengan batas opsional. Parameter adalah angka tetap, flow mempunyai interval dan unit; rule memuat aksi dengan operator assignment. Ekspresi mendukung literal angka, identifier, pemanggilan fungsi, operator aritmetika, perbandingan dan logika.

Prioritas dari rendah ke tinggi: `or`, `and`, perbandingan, tambah/kurang, kali/bagi, unary, lalu primary. AST terdiri dari Program, deklarasi, action, serta node ekspresi.

## 3. Diagnostik

E1xx adalah lexer, E2xx parser, E3xx validator, E4xx runtime. W301 dan W302 adalah warning nonfatal untuk parameter tidak digunakan atau flow yang tidak pernah jatuh tempo. Struktur diagnostik memiliki code, severity, message, span dan hint opsional. Pesan diagnostik mentah tetap dalam bahasa Inggris agar kontrak API tidak berubah.

## 4. Validasi semantik

Nama deklarasi unik dalam namespace global. Resource dan parameter bernilai number; perbandingan dan chance menghasilkan boolean. Kondisi harus boolean, sedangkan jumlah flow dan aksi harus number. Target mutasi hanya resource. Fungsi bawaan: rand, chance, min, max, floor, ceil.

Simulasi memerlukan durasi bilangan bulat positif; run 1 hingga 100.000, seed bilangan bulat aman nonnegatif. Keluarga tick tidak boleh bercampur dengan jam/hari/minggu. Kalender dinormalisasi ke jam. Maksimal satu simulate; assertion hanya valid jika simulate ada.

## 5. Eksekusi dan laporan

Core wajib memvalidasi model sebelum menghitung. Mulberry32 dan derivasi seed per-run membuat hasil deterministik. Setiap langkah menjalankan faucet, sink, rule, lalu memeriksa kebangkrutan. Clamp diterapkan setelah setiap mutasi. Pembagian nol atau hasil nonfinite menghentikan eksekusi. Work budget bawaan adalah 10 juta run-step.

Ringkasan terminal: min, max, avg, p50, p95 dan bankrupt_rate. Persentil menggunakan R-7, kebangkrutan mendeteksi saldo ≤ 0 pada akhir langkah apa pun. Assertion dievaluasi berurutan; laporan JSON mempertahankan skema 0.1.0 dan timeline opsional.

## 6. CLI

`balans check` memvalidasi, `balans run` menjalankan simulasi, `balans init` membuat starter. Exit code 0 berarti berhasil, 1 berarti kesalahan bahasa atau assertion gagal, 2 berarti penggunaan CLI atau file salah. Laporan JSON lengkap tetap tersedia saat assertion gagal.

[Baca semua aturan dan grammar EBNF normatif](/docs/spec/) atau buka [referensi CLI dan API](/id/docs/cli-and-api/).
