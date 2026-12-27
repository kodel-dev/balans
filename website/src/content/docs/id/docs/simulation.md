---
title: Cara kerja simulasi
description: Pahami Monte Carlo deterministik untuk game economy, seed, langkah, risiko kebangkrutan, dan persentil.
---
Satu run mengikuti salah satu urutan kejadian acak yang mungkin terjadi. Monte Carlo mengulangi model yang sama dengan seed per-run, lalu merangkum hasil akhir dan risiko.

## Eksperimen yang dapat diulang

Core menggunakan Mulberry32 dengan derivasi seed per-run melalui pencampur SplitMix 32-bit. Model valid, seed dan aturan runtime yang sama menghasilkan laporan yang sama. Seed berbeda mengubah sampel acak, bukan aturan ekonominya.

## Resolusi langkah

Simulasi tick menggunakan langkah satu tick. Simulasi kalender dikonversi ke jam, kemudian menggunakan FPB dari pengali satuan simulasi dan seluruh interval flow.

Misalnya, simulasi dua hari dengan flow setiap dua belas jam berjalan empat langkah. Rule berjalan setiap langkah, bukan hanya sekali per hari kalender.

Urutan setiap langkah:

1. Faucet yang jatuh tempo, sesuai urutan deklarasi.
2. Sink yang jatuh tempo, sesuai urutan deklarasi.
3. Rule yang memenuhi kondisi, sesuai urutan deklarasi.
4. Pemeriksaan kebangkrutan dan pengumpulan timeline opsional.

Setiap mutasi langsung dibatasi sesuai min/max resource. Kondisi memakai short-circuit; sisi kanan yang tidak dijalankan tidak mengambil angka acak.

## Ukur hasil akhir

| Metrik | Definisi |
| --- | --- |
| min dan max | Nilai akhir terkecil dan terbesar |
| avg | Rata-rata aritmetika nilai akhir |
| p50 | Median dengan interpolasi linear R-7 |
| p95 | Persentil ke-95 dengan interpolasi linear R-7 |
| bankrupt_rate | Proporsi run saat saldo resource menyentuh nol atau lebih rendah pada akhir langkah mana pun |

R-7 mengurutkan nilai, menghitung posisi p × (N − 1), lalu melakukan interpolasi linear antara dua nilai yang berdekatan. Kebangkrutan bukan hanya kondisi akhir: pulih setelah nol tetap dihitung. Gunakan metrik ini pada resource yang memang bermakna jika saldonya nol.

## Assertion dan eksperimen gagal

Assertion membandingkan metrik dengan target angka. Assertion gagal merupakan informasi mengenai model ekonomi, bukan crash engine. Program tidak valid tidak dijalankan; kesalahan numerik runtime menghentikan simulasi.

Work budget bawaan adalah 10.000.000 run-step. Untuk model kalender, total langkah dihitung dari durasi dasar dibagi ukuran langkah. Kalikan dengan jumlah run untuk menentukan pekerjaan.

`--timeline` menyimpan hingga 100 checkpoint tiap resource dengan rata-rata, median, dan p95. Timeline adalah sampel, bukan pengganti ringkasan akhir maupun pemeriksaan kebangkrutan.

Baca [spesifikasi formal](/id/docs/spec/) untuk PRNG, work budget, dan aturan laporan yang lebih presisi.
