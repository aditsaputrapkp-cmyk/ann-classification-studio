# Klasifikasi ANN

Aplikasi untuk memilih model, mengisi fitur, dan melihat hasil klasifikasi dari dua model *multilayer perceptron*.

| Model | Input | Output |
| --- | --- | --- |
| CDC Diabetes | 21 indikator kesehatan dan kebiasaan responden | 2 kelas |
| Dry Bean | 16 pengukuran ukuran dan bentuk biji | 7 varietas |

## Menjalankan aplikasi

Butuh Python 3.8 atau lebih baru. Bobot sudah tersedia di repo, jadi aplikasi dapat dijalankan secara lokal tanpa pemasangan paket tambahan atau pengunduhan dataset.

Di Windows, klik dua kali `Mulai_Aplikasi.bat`. Dari terminal, jalankan perintah berikut.

```shell
python app.py --open
```

Pilih model di beranda. Klik **Isi contoh** atau masukkan data, lalu klik **Prediksi**. Alamat aplikasi ditampilkan di terminal.

## Menjalankan di hosting

Gunakan layanan Python seperti Render. Repo ini menyertakan konfigurasi Blueprint.
Jika mengatur Web Service secara manual, gunakan perintah berikut.

| Pengaturan | Nilai |
| --- | --- |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `python deploy.py` |
| Health Check Path | `/healthz` |

Server membaca variabel `PORT` dari platform hosting. Versi hosting memuat
bobot bawaan repo untuk prediksi. Penggantian bobot lewat unggah tersedia saat
aplikasi dijalankan secara lokal.

## Struktur proyek

- `app.py` menjalankan server lokal dan inferensi.
- `deploy.py` menjalankan server WSGI untuk hosting.
- `web/` memuat antarmuka, ilustrasi 3D, dan aset.
- `models/` memuat bobot JSON dan definisi fitur.
- `notebooks/` memuat notebook pelatihan dan skrip ekspor bobot.

Petunjuk ekspor dan catatan versi bobot tersedia di [Panduan Aplikasi](Panduan_Aplikasi.txt).
