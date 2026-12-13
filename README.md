# Ruang Panas UGM

Peta interaktif suhu permukaan (LST), indeks vegetasi (NDVI), dan indeks terbangun (NDBI) untuk kawasan Universitas Gadjah Mada dan sekitarnya.

## Menjalankan

```bash
npm install
npm run dev      # server pengembangan
npm run build    # hasil build di dist/
npm run check    # uji logika raster dan region di atas file TIFF asli (tanpa browser)
```

## Data

Raster berada di `raster-data/` dan disalin ke `public/data/` (folder yang dimuat aplikasi):

| File | Isi | Rentang piksel valid |
|---|---|---|
| `UGM_LST_Oktober.tif` | Land Surface Temperature (°C) | 37,22 – 64,23 |
| `UGM_NDVI_Oktober.tif` | Normalized Difference Vegetation Index | −0,128 – 0,845 |
| `UGM_NDBI_Oktober.tif` | Normalized Difference Built-up Index | −0,534 – 0,425 |

Ketiganya berada pada satu grid: 333 × 332 piksel, resolusi 30 m, sistem koordinat WGS 84 / UTM zona 49S (EPSG:32749), mencakup ±10 × 10 km. Raster dibaca langsung di browser dengan geotiff.js; sistem koordinat, extent, dan ukuran piksel diambil dari file, bukan angka tetap.

Untuk mengganti data, cukup ganti file di kedua folder dengan nama yang sama. Kalau namanya berubah, perbarui `file` di `LAYER_DEFS` (`src/rasters.js`). Kelas LST dihitung ulang otomatis dari data baru.

## Klasifikasi

Kelas i mencakup [batas bawah, batas atas); kelas terakhir termasuk batas atas. Nilai di luar rentang masuk kelas pertama atau terakhir.

**LST** — rentang dihitung dari piksel valid: minimum sampai maksimum aktual, dibagi 8 interval sama besar. Dengan data sekarang lebar tiap kelas 3,38 °C.

| Kelas | Rentang (°C) |
|---|---|
| 1 | 37,22 – 40,59 |
| 2 | 40,59 – 43,97 |
| 3 | 43,97 – 47,35 |
| 4 | 47,35 – 50,72 |
| 5 | 50,72 – 54,10 |
| 6 | 54,10 – 57,48 |
| 7 | 57,48 – 60,85 |
| 8 | 60,85 – 64,23 |

**NDVI** — 8 kelas: −0,15–0,00 Nonvegetasi · 0,00–0,10 Nonvegetasi / sangat minim vegetasi · 0,10–0,15 Vegetasi sangat jarang · 0,15–0,25 Vegetasi jarang · 0,25–0,35 Vegetasi rendah · 0,35–0,50 Vegetasi sedang · 0,50–0,70 Vegetasi rapat · 0,70–1,00 Vegetasi sangat rapat.

**NDBI** — 5 kelas: −1,00–(−0,20) Dominasi nonterbangun · −0,20–0,00 Indikasi terbangun rendah · 0,00–0,10 Transisi / mendekati netral · 0,10–0,30 Indikasi terbangun sedang · 0,30–1,00 Indikasi terbangun tinggi.

## Peta

- **Peta dasar**: Google Satellite Hybrid (QMS 1135) sebagai default, Esri World Imagery, dan CARTO Voyager. Semuanya memerlukan koneksi internet. Endpoint tile Google bukan API publik resmi; untuk penggunaan produksi skala besar perlu diperhatikan ketentuan Google.
- **Lapisan data**: centang LST, NDVI, atau NDBI di sidebar untuk menampilkan atau menyembunyikannya. Lebih dari satu lapisan bisa tampil bersamaan, masing-masing dengan slider opasitas dan legenda kelasnya.
- **Hover**: piksel 30 m di bawah kursor menyala. Panel info di kanan atas menampilkan nilai LST, NDVI, dan NDBI beserta kelasnya, dan satu ringkasan kategori yang dicek berurutan:
  1. NDVI ≥ 0,50 → Area vegetasi tinggi
  2. NDBI ≥ 0,30 → Area keterbangunan tinggi
  3. NDBI ≥ 0,10 → Area keterbangunan sedang
  4. NDVI < 0,10 → Area terbuka / minim vegetasi
  5. selain itu → Area transisi / campuran
- **Titik pengamatan**: tiga titik diambil dari data (piksel dengan LST, NDVI, dan NDBI tertinggi), bukan koordinat tetap.

## Region

1. Klik **Tambah region**, lalu klik kiri untuk menambah titik sudut. Klik kanan menghapus titik terakhir; Esc atau **Batal** membatalkan semuanya.
2. Klik **Selesai** (aktif mulai 3 titik), lalu beri nama region.
3. Region tampil di peta dengan warna dan label namanya, dan di daftar sidebar beserta rata-rata LST, NDVI, dan NDBI.

Rata-rata dihitung dari pusat piksel 30 m yang berada di dalam poligon. Region yang terlalu kecil atau berada di luar raster menampilkan "tidak ada data".

Region bisa dipilih (klik di peta atau di daftar), diubah namanya, dihapus, dan diubah bentuknya dengan **Edit bentuk**. Pilihan tersimpan di localStorage browser, bukan di server atau repository; **Ekspor GeoJSON** menyimpan ke file dan **Impor GeoJSON** memuatnya kembali (impor mengganti daftar yang ada).

## Catatan

- Nilai LST ditampilkan apa adanya. Rata-ratanya 50,5 °C dan nilai maksimum 64,2 °C adalah pencilan, sehingga kelas 7–8 hampir tidak terlihat di peta (86 piksel dari 86.391).
- Kategori merupakan interpretasi nilai indeks, bukan klasifikasi tutupan lahan yang tervalidasi.
- **Edit bentuk** memakai leaflet-draw 1.0.4. Di konsol browser muncul peringatan `Deprecated use of _flat` dari pustaka itu saat dipakai; tidak memengaruhi fungsi.

## Struktur kode

| File | Isi |
|---|---|
| `src/main.js` | Peta, basemap, layer, hover, penghubung antar bagian |
| `src/rasters.js` | Muat GeoTIFF, klasifikasi, sampling piksel, statistik region |
| `src/regions.js` | Alat gambar region, penyimpanan, GeoJSON |
| `src/ui.js` | Sidebar, legenda, panel info, dialog nama |
| `src/format.js` | Pemformatan angka dan koordinat |
| `scripts/check-rasters.mjs` | Uji logika di atas file TIFF asli |

## Asisten AI

Buka **Tanya AI** di peta dan pilih Gemini atau endpoint custom yang kompatibel dengan OpenAI Chat Completions. Masukkan model dan API key; untuk endpoint custom masukkan URL lengkap (HTTPS, atau HTTP localhost untuk pengembangan). Endpoint harus mendukung CORS dari origin aplikasi. Kunci hanya disimpan dalam memori halaman dan dikirim langsung dari browser ke penyedia, bukan disimpan dalam repository atau localStorage. Jangan gunakan kunci bersama pada perangkat publik.

Saat mengirim, pertanyaan, riwayat chat, statistik raster Oktober, lapisan aktif, pengamatan terakhir dan statistik region yang dipilih dikirim ke penyedia. Pilih **Tanpa region** jika tidak ingin mengirim daftar statistik region; pengamatan terakhir tetap disertakan. Statistik region menggunakan pusat piksel valid dan jumlah piksel dapat berbeda per raster. Jangan kirim data sensitif ke penyedia yang tidak dipercaya. Jawaban AI dapat keliru; LST bukan suhu udara dan indeks bukan klasifikasi lahan tervalidasi.
