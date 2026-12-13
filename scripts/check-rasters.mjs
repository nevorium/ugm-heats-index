// Uji logika raster dan region di atas file GeoTIFF asli, tanpa browser.
// Jalankan dengan: npm run check
import assert from 'node:assert/strict';
import { fromFile } from 'geotiff';
import { fileURLToPath } from 'node:url';
import {
  LAYER_DEFS,
  createLayer,
  classify,
  linspace,
  sample,
  locate,
  cellCorners,
  extremePoint,
  regionStats,
  summarize,
} from '../src/rasters.js';
import { parseCollection, selfIntersects } from '../src/regions.js';

const dataDir = fileURLToPath(new URL('../public/data/', import.meta.url));
const layers = [];
for (const def of LAYER_DEFS) {
  const tiff = await fromFile(dataDir + def.file);
  const image = await tiff.getImage();
  const [values] = await image.readRasters();
  layers.push(createLayer(def, values, {
    width: image.getWidth(),
    height: image.getHeight(),
    bbox: image.getBoundingBox(),
    epsg: image.getGeoKeys()?.ProjectedCSTypeGeoKey,
  }));
}
const [lst, ndvi, ndbi] = layers;
const checks = [];
const check = (name, fn) => {
  fn();
  checks.push(name);
};

// 1. Semua raster berada pada grid yang sama
check('grid sama pada ketiga raster', () => {
  for (const layer of layers.slice(1)) {
    assert.equal(layer.width, lst.width);
    assert.equal(layer.height, lst.height);
    assert.deepEqual(layer.bbox, lst.bbox);
  }
  assert.equal(lst.pixelX, 30);
  assert.equal(lst.pixelY, 30);
});

// 2. Klasifikasi LST: 8 interval sama besar dari min–max piksel valid
check('LST memakai 8 interval sama besar dari min–max aktual', () => {
  assert.equal(lst.bounds.length, 9);
  assert.equal(lst.classes.length, 8);
  assert.equal(lst.bounds[0], lst.min);
  assert.equal(lst.bounds[8], lst.max);
  const width = (lst.max - lst.min) / 8;
  for (let i = 0; i < 8; i++) {
    assert.ok(Math.abs(lst.bounds[i + 1] - lst.bounds[i] - width) < 1e-9);
  }
  assert.deepEqual(linspace(2, 10, 5), [2, 4, 6, 8, 10]);
});

// 3. Aturan batas kelas: [bawah, atas), kelas terakhir termasuk batas atas
check('aturan batas kelas', () => {
  assert.equal(classify([0, 1, 2], 0), 0);
  assert.equal(classify([0, 1, 2], 0.5), 0);
  assert.equal(classify([0, 1, 2], 1), 1);
  assert.equal(classify([0, 1, 2], 2), 1);
  assert.equal(classify([0, 1, 2], 5), 1);
  assert.equal(classify([0, 1, 2], -3), 0);
  assert.equal(classify(lst.bounds, lst.min), 0);
  assert.equal(classify(lst.bounds, lst.max), 7);
});

// 4. Jumlah piksel per kelas konsisten dengan classify()
check('jumlah piksel per kelas', () => {
  for (const layer of layers) {
    const counts = new Array(layer.classes.length).fill(0);
    for (const value of layer.values) {
      if (Number.isFinite(value)) counts[classify(layer.bounds, value)]++;
    }
    assert.equal(counts.reduce((a, b) => a + b, 0), layer.validCount);
    layer.classCounts = counts;
  }
});

// 5. Sampling: titik tengah piksel mengembalikan nilai piksel itu; di luar raster null
check('sampling piksel', () => {
  const layer = ndvi;
  for (const index of [0, 1234, 55_000, layer.values.length - 1]) {
    const col = index % layer.width;
    const row = Math.floor(index / layer.width);
    const [lat, lng] = layer.fromCRS(
      layer.bbox[0] + (col + 0.5) * layer.pixelX,
      layer.bbox[3] - (row + 0.5) * layer.pixelY,
    );
    const cell = locate(layer, lat, lng);
    assert.deepEqual([cell.col, cell.row], [col, row]);
    assert.equal(sample(layer, lat, lng), Number.isFinite(layer.values[index]) ? layer.values[index] : null);
    const corners = cellCorners(layer, lat, lng);
    assert.equal(corners.length, 4);
    const midLat = (corners[0][0] + corners[2][0]) / 2;
    const midLng = (corners[0][1] + corners[2][1]) / 2;
    assert.ok(Math.abs(midLat - lat) < 1e-9 && Math.abs(midLng - lng) < 1e-9);
  }
  const [outsideLat, outsideLng] = layer.fromCRS(layer.bbox[0] - 500, layer.bbox[3] + 500);
  assert.equal(sample(layer, outsideLat, outsideLng), null);
  assert.equal(cellCorners(layer, outsideLat, outsideLng), null);
});

// 6. Titik ekstrem
check('titik ekstrem', () => {
  for (const layer of layers) {
    const point = extremePoint(layer);
    assert.equal(point.value, layer.max);
    assert.equal(sample(layer, point.lat, point.lng), layer.max);
  }
});

// 7. Statistik region: poligon selebar raster sama dengan statistik layer
check('statistik region pada seluruh raster', () => {
  const corners = [
    lst.fromCRS(lst.bbox[0] - 100, lst.bbox[3] + 100),
    lst.fromCRS(lst.bbox[2] + 100, lst.bbox[3] + 100),
    lst.fromCRS(lst.bbox[2] + 100, lst.bbox[1] - 100),
    lst.fromCRS(lst.bbox[0] - 100, lst.bbox[1] - 100),
  ].map(([lat, lng]) => ({ lat, lng }));
  const stats = regionStats(layers, corners);
  assert.equal(stats.pixels, lst.validCount);
  for (const layer of layers) {
    const stat = stats.layers[layer.id];
    assert.equal(stat.count, layer.validCount);
    assert.ok(Math.abs(stat.mean - layer.mean) < 1e-9);
    assert.equal(stat.min, layer.min);
    assert.equal(stat.max, layer.max);
  }
});

// 8. Statistik region: blok 10×10 piksel dibandingkan dengan hitungan manual
check('statistik region pada blok 10×10 piksel', () => {
  const col0 = 100;
  const row0 = 100;
  const size = 10;
  const corners = [
    lst.fromCRS(lst.bbox[0] + col0 * 30, lst.bbox[3] - row0 * 30),
    lst.fromCRS(lst.bbox[0] + (col0 + size) * 30, lst.bbox[3] - row0 * 30),
    lst.fromCRS(lst.bbox[0] + (col0 + size) * 30, lst.bbox[3] - (row0 + size) * 30),
    lst.fromCRS(lst.bbox[0] + col0 * 30, lst.bbox[3] - (row0 + size) * 30),
  ].map(([lat, lng]) => ({ lat, lng }));
  const stats = regionStats(layers, corners);
  layers.forEach((layer, k) => {
    let sum = 0;
    let count = 0;
    for (let row = row0; row < row0 + size; row++) {
      for (let col = col0; col < col0 + size; col++) {
        const value = layer.values[row * layer.width + col];
        if (Number.isFinite(value)) {
          sum += value;
          count++;
        }
      }
    }
    const stat = stats.layers[layer.id];
    assert.equal(stat.count, count);
    assert.ok(Math.abs(stat.mean - sum / count) < 1e-9);
    assert.equal(stats.pixels, k === 0 ? count : stats.pixels);
  });
});

// 9. Region di luar raster dan region sangat kecil
check('region tanpa data', () => {
  const far = [
    lst.fromCRS(lst.bbox[2] + 500, lst.bbox[3] + 500),
    lst.fromCRS(lst.bbox[2] + 600, lst.bbox[3] + 500),
    lst.fromCRS(lst.bbox[2] + 600, lst.bbox[3] + 600),
  ].map(([lat, lng]) => ({ lat, lng }));
  const stats = regionStats(layers, far);
  assert.equal(stats.pixels, 0);
  assert.equal(stats.layers.lst, null);
});

// 10. Ringkasan kategori
check('ringkasan kategori', () => {
  assert.equal(summarize(0.6, -0.3).label, 'Area vegetasi tinggi');
  assert.equal(summarize(0.2, 0.35).label, 'Area keterbangunan tinggi');
  assert.equal(summarize(0.2, 0.15).label, 'Area keterbangunan sedang');
  assert.equal(summarize(0.05, -0.1).label, 'Area terbuka / minim vegetasi');
  assert.equal(summarize(0.3, 0.05).label, 'Area transisi / campuran');
  assert.equal(summarize(null, 0.1), null);
});

// 11. Validasi GeoJSON
check('validasi GeoJSON', () => {
  const collection = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { name: '  Blok A  ', color: '#ffb703' },
      geometry: { type: 'Polygon', coordinates: [[[110.37, -7.77], [110.38, -7.77], [110.38, -7.78], [110.37, -7.78], [110.37, -7.77]]] },
    }],
  };
  const parsed = parseCollection(collection);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'Blok A');
  assert.equal(parsed[0].color, '#ffb703');
  assert.equal(parsed[0].rings[0].length, 4); // titik penutup dibuang
  assert.throws(() => parseCollection({ type: 'Feature', geometry: null }));
  assert.throws(() => parseCollection({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] } }] }));
  const open = structuredClone(collection);
  open.features[0].geometry.coordinates[0].pop();
  assert.throws(() => parseCollection(open));
  const bad = structuredClone(collection);
  bad.features[0].geometry.coordinates[0][1][0] = 999;
  assert.throws(() => parseCollection(bad));
});

// 12. Poligon berpotongan sendiri
check('deteksi poligon berpotongan sendiri', () => {
  const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const bowtie = [[0, 0], [1, 1], [1, 0], [0, 1]];
  assert.equal(selfIntersects(square), false);
  assert.equal(selfIntersects(bowtie), true);
});

const fmt = (value, digits = 2) => value.toFixed(digits);
console.log(`Raster: ${lst.width} × ${lst.height} piksel, ${lst.pixelX} m, EPSG:${lst.epsg}`);
for (const layer of layers) {
  console.log(`\n${layer.id.toUpperCase()}  min ${fmt(layer.min, 3)}  max ${fmt(layer.max, 3)}  rata-rata ${fmt(layer.mean, 3)}  piksel valid ${layer.validCount}`);
  layer.classes.forEach((item, i) => {
    console.log(`  ${item.label.padEnd(34)} ${item.description.padEnd(36)} ${String(layer.classCounts[i]).padStart(6)} piksel`);
  });
}
console.log(`\n${checks.length} kelompok uji lolos.`);
