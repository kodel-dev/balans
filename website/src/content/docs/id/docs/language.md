---
title: Panduan bahasa
description: Pelajari sintaks Balans untuk resource, faucet, sink, rule, keacakan berbasis seed, dan assertion ekonomi game.
---
Ekonomi adalah berkas teks biasa berekstensi `.econ`. Deklarasi memberi nama pada nilai dan aksi. Blok rule menggunakan spasi untuk indentasi; komentar dimulai dengan `#`. Keyword peka huruf besar-kecil dan tetap berbahasa Inggris.

## Resource dan parameter

Resource dapat berubah dan mempunyai batas minimum atau maksimum. Parameter adalah nilai tuning tetap.

```text
resource gold = 100 min 0
resource shop_level = 1 min 1 max 10
param base_income = 35
```

Batas diterapkan segera setelah setiap perubahan. Parameter tidak dapat diubah oleh rule. Semua nama deklarasi harus unik.

## Faucet dan sink

Faucet menambahkan nilai ke resource; sink menguranginya. Jumlah dapat menggunakan resource, parameter, dan fungsi. Tiap aliran memiliki jadwal dan kondisi opsional.

```text
faucet daily_sales: +(base_income + shop_level * 15) gold every 1 day
sink daily_rent: -25 gold every 1 day when shop_level > 1
```

## Rule bersyarat

Rule berjalan sesuai urutan deklarasi, maksimal sekali tiap langkah simulasi. Aksi dijalankan berurutan.

```text
rule upgrade_shop when gold >= shop_level * 150 and shop_level < 10:
    gold -= shop_level * 150
    shop_level += 1
```

Operator assignment: `=`, `+=`, `-=`, `*=`, dan `/=`. Perbandingan angka menghasilkan boolean; gunakan `and`, `or`, `not` untuk kondisi.

## Fungsi bawaan

| Fungsi | Hasil |
| --- | --- |
| `rand(a, b)` | Angka pecahan acak berbasis seed dalam rentang a hingga b |
| `chance(p)` | Boolean acak, true dengan peluang p dalam [0, 1] |
| `min(a, b)`, `max(a, b)` | Angka terkecil atau terbesar |
| `floor(x)`, `ceil(x)` | Pembulatan ke bawah atau ke atas |

Versi 0.1 hanya mendukung enam fungsi ini. Domain tidak valid dan pembagian dengan nol menghasilkan diagnostik.

## Simulasi dan assertion

```text
simulate 60 days runs 500 seed 42
assert gold.bankrupt_rate <= 0.05
assert shop_level.avg >= 3
```

Satu program boleh mempunyai satu deklarasi simulasi. Metrik: `min`, `max`, `avg`, `p50`, `p95`, dan `bankrupt_rate`. Detail ada di [panduan simulasi](/id/docs/simulation/).

## Satuan waktu

Gunakan keluarga `tick/ticks` atau kalender (`hour/hours`, `day/days`, `week/weeks`). Satuan kalender dikonversi ke jam. Jangan mencampur dua keluarga dalam satu program.

Lihat [spesifikasi formal](/id/docs/spec/) untuk tata bahasa, diagnostik, tipe, dan aturan runtime.
