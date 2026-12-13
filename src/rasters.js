// Memuat raster GeoTIFF, klasifikasi nilai, sampling piksel, dan statistik region.
import { fromUrl } from 'geotiff';
import proj4 from 'proj4';
import { fmtRange, hexToRgb } from './format.js';

const WGS84 = 'WGS84';
const LST_CLASS_COUNT = 8;

// Batas kelas NDVI dan NDBI: kelas i mencakup [bounds[i], bounds[i + 1]).
// LST tidak memakai batas tetap; rentangnya dihitung dari piksel valid saat raster dimuat.
export const LAYER_DEFS = [
  {
    id: 'lst',
    title: 'Suhu permukaan',
    subtitle: 'Land Surface Temperature',
    legendTitle: 'SUHU PERMUKAAN',
    unit: '°C',
    decimals: 2,
    file: 'UGM_LST_Oktober.tif',
    icon: 'thermometer',
    tone: 'warm',
    colors: ['#ffffcc', '#ffeda0', '#fed976', '#feb24c', '#fd8d3c', '#fc4e2a', '#e31a1c', '#b10026'],
  },
  {
    id: 'ndvi',
    title: 'Indeks vegetasi',
    subtitle: 'Normalized Difference Vegetation Index',
    legendTitle: 'INDEKS VEGETASI',
    unit: 'NDVI',
    decimals: 3,
    file: 'UGM_NDVI_Oktober.tif',
    icon: 'sprout',
    tone: 'green',
    bounds: [-0.15, 0.0, 0.1, 0.15, 0.25, 0.35, 0.5, 0.7, 1.0],
    labels: [
      'Nonvegetasi',
      'Nonvegetasi / sangat minim vegetasi',
      'Vegetasi sangat jarang',
      'Vegetasi jarang',
      'Vegetasi rendah',
      'Vegetasi sedang',
      'Vegetasi rapat',
      'Vegetasi sangat rapat',
    ],
    colors: ['#9aa3a8', '#c9b79c', '#d9d08a', '#b9cf7a', '#8fbf62', '#5fa84a', '#2f8a3c', '#0f5f2a'],
  },
  {
    id: 'ndbi',
    title: 'Indeks terbangun',
    subtitle: 'Normalized Difference Built-up Index',
    legendTitle: 'INDEKS TERBANGUN',
    unit: 'NDBI',
    decimals: 3,
    file: 'UGM_NDBI_Oktober.tif',
    icon: 'building-2',
    tone: 'stone',
    bounds: [-1.0, -0.2, 0.0, 0.1, 0.3, 1.0],
    labels: [
      'Dominasi nonterbangun',
      'Indikasi terbangun rendah',
      'Transisi / mendekati netral',
      'Indikasi terbangun sedang',
      'Indikasi terbangun tinggi',
    ],
    colors: ['#3f8f6b', '#a8c9a0', '#e8dfa8', '#d99a5b', '#8a3b2a'],
  },
];

function projForEpsg(code) {
  const match = /^(326|327)(\d{2})$/.exec(String(code ?? ''));
  if (!match) return WGS84;
  const hemisphere = match[1] === '327' ? '+south' : '+north';
  return `+proj=utm +zone=${Number(match[2])} ${hemisphere} +datum=WGS84 +units=m +no_defs`;
}

/** np.linspace: count nilai sama jarak dari min sampai max. */
export function linspace(min, max, count) {
  const step = (max - min) / (count - 1);
  const out = Array.from({ length: count }, (_, i) => min + step * i);
  out[count - 1] = max;
  return out;
}

/** Indeks kelas untuk sebuah nilai. Di luar rentang masuk kelas pertama atau terakhir. */
export function classify(bounds, value) {
  const last = bounds.length - 2;
  if (value < bounds[0]) return 0;
  for (let i = 0; i <= last; i++) {
    if (value < bounds[i + 1]) return i;
  }
  return last;
}

/** Membangun objek layer dari nilai piksel dan metadata GeoTIFF. */
export function createLayer(def, values, meta) {
  const [minX, minY, maxX, maxY] = meta.bbox;
  const projection = projForEpsg(meta.epsg);

  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
    sum += value;
    count++;
  }
  if (!count) throw new Error(`Raster ${def.file} tidak memiliki piksel valid.`);

  const bounds = def.bounds ?? linspace(min, max, LST_CLASS_COUNT + 1);
  const classes = bounds.slice(0, -1).map((lower, i) => {
    const upper = bounds[i + 1];
    const hex = def.colors[i];
    const range = fmtRange(lower, upper, def.decimals);
    return {
      number: i + 1,
      lower,
      upper,
      hex,
      rgb: hexToRgb(hex),
      label: `Kelas ${i + 1} | ${range}${def.unit === '°C' ? ' °C' : ''}`,
      description: def.labels?.[i] ?? '',
    };
  });

  return {
    id: def.id,
    def,
    values,
    width: meta.width,
    height: meta.height,
    bbox: meta.bbox,
    epsg: meta.epsg ?? null,
    pixelX: (maxX - minX) / meta.width,
    pixelY: (maxY - minY) / meta.height,
    min,
    max,
    mean: sum / count,
    validCount: count,
    bounds,
    classes,
    toCRS: (lat, lng) => proj4(WGS84, projection, [lng, lat]),
    fromCRS: (x, y) => {
      const [lng, lat] = proj4(projection, WGS84, [x, y]);
      return [lat, lng];
    },
  };
}

export async function loadLayers(baseUrl = '/data/') {
  return Promise.all(LAYER_DEFS.map(async def => {
    const tiff = await fromUrl(baseUrl + def.file);
    const image = await tiff.getImage();
    const [values] = await image.readRasters();
    return createLayer(def, values, {
      width: image.getWidth(),
      height: image.getHeight(),
      bbox: image.getBoundingBox(),
      epsg: image.getGeoKeys()?.ProjectedCSTypeGeoKey,
    });
  }));
}

/** Kolom dan baris piksel yang memuat titik, atau null bila di luar raster. */
export function locate(layer, lat, lng) {
  const [x, y] = layer.toCRS(lat, lng);
  const col = Math.floor((x - layer.bbox[0]) / layer.pixelX);
  const row = Math.floor((layer.bbox[3] - y) / layer.pixelY);
  if (col < 0 || row < 0 || col >= layer.width || row >= layer.height) return null;
  return { col, row, index: row * layer.width + col };
}

export function sample(layer, lat, lng) {
  const cell = locate(layer, lat, lng);
  if (!cell) return null;
  const value = layer.values[cell.index];
  return Number.isFinite(value) ? value : null;
}

/** Empat sudut piksel 30 m di lokasi titik, untuk highlight. */
export function cellCorners(layer, lat, lng) {
  const cell = locate(layer, lat, lng);
  if (!cell) return null;
  const left = layer.bbox[0] + cell.col * layer.pixelX;
  const right = left + layer.pixelX;
  const top = layer.bbox[3] - cell.row * layer.pixelY;
  const bottom = top - layer.pixelY;
  return [
    layer.fromCRS(left, top),
    layer.fromCRS(right, top),
    layer.fromCRS(right, bottom),
    layer.fromCRS(left, bottom),
  ];
}

/** Lokasi piksel valid dengan nilai tertinggi. */
export function extremePoint(layer) {
  let best = -1;
  let value = -Infinity;
  for (let i = 0; i < layer.values.length; i++) {
    const candidate = layer.values[i];
    if (Number.isFinite(candidate) && candidate > value) {
      value = candidate;
      best = i;
    }
  }
  if (best < 0) return null;
  const col = best % layer.width;
  const row = Math.floor(best / layer.width);
  const [lat, lng] = layer.fromCRS(
    layer.bbox[0] + (col + 0.5) * layer.pixelX,
    layer.bbox[3] - (row + 0.5) * layer.pixelY,
  );
  return { lat, lng, value };
}

/** Sudut barat laut dan tenggara raster dalam latitude/longitude. */
export function rasterBounds(layer) {
  return [layer.fromCRS(layer.bbox[0], layer.bbox[3]), layer.fromCRS(layer.bbox[2], layer.bbox[1])];
}

export function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Rata-rata, minimum, dan maksimum tiap layer untuk pusat piksel yang berada di dalam poligon.
 * Perhitungan dilakukan di sistem koordinat raster, jadi tidak perlu transformasi per piksel.
 */
export function regionStats(layers, latLngs) {
  const perLayer = layers.map(layer => {
    const ring = latLngs.map(point => layer.toCRS(point.lat, point.lng));
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const [x, y] of ring) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    const colStart = Math.max(0, Math.floor((x0 - layer.bbox[0]) / layer.pixelX));
    const colEnd = Math.min(layer.width - 1, Math.floor((x1 - layer.bbox[0]) / layer.pixelX));
    const rowStart = Math.max(0, Math.floor((layer.bbox[3] - y1) / layer.pixelY));
    const rowEnd = Math.min(layer.height - 1, Math.floor((layer.bbox[3] - y0) / layer.pixelY));

    let sum = 0;
    let count = 0;
    let min = Infinity;
    let max = -Infinity;
    for (let row = rowStart; row <= rowEnd; row++) {
      const y = layer.bbox[3] - (row + 0.5) * layer.pixelY;
      for (let col = colStart; col <= colEnd; col++) {
        const x = layer.bbox[0] + (col + 0.5) * layer.pixelX;
        if (!pointInRing(x, y, ring)) continue;
        const value = layer.values[row * layer.width + col];
        if (!Number.isFinite(value)) continue;
        sum += value;
        count++;
        if (value < min) min = value;
        if (value > max) max = value;
      }
    }
    return count ? { mean: sum / count, min, max, count } : null;
  });

  const counts = perLayer.filter(Boolean).map(stat => stat.count);
  return {
    pixels: counts.length ? Math.max(...counts) : 0,
    layers: Object.fromEntries(layers.map((layer, i) => [layer.id, perLayer[i]])),
  };
}

/** Ringkasan kategori area dari NDVI dan NDBI. Aturan dicek berurutan. */
export function summarize(ndvi, ndbi) {
  if (ndvi === null || ndbi === null || ndvi === undefined || ndbi === undefined) return null;
  if (ndvi >= 0.5) return { id: 'vegetasi-tinggi', label: 'Area vegetasi tinggi', tone: 'green' };
  if (ndbi >= 0.3) return { id: 'terbangun-tinggi', label: 'Area keterbangunan tinggi', tone: 'red' };
  if (ndbi >= 0.1) return { id: 'terbangun-sedang', label: 'Area keterbangunan sedang', tone: 'orange' };
  if (ndvi < 0.1) return { id: 'terbuka', label: 'Area terbuka / minim vegetasi', tone: 'sand' };
  return { id: 'transisi', label: 'Area transisi / campuran', tone: 'yellow' };
}

/** Kanvas PNG berwarna kelas untuk dipakai sebagai image overlay. */
export function renderOverlay(layer) {
  const canvas = document.createElement('canvas');
  canvas.width = layer.width;
  canvas.height = layer.height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(layer.width, layer.height);

  const lookup = new Uint8Array(layer.classes.length * 3);
  layer.classes.forEach((item, i) => lookup.set(item.rgb, i * 3));

  const { values, bounds } = layer;
  for (let i = 0, p = 0; i < values.length; i++, p += 4) {
    const value = values[i];
    if (!Number.isFinite(value)) continue;
    const offset = classify(bounds, value) * 3;
    image.data[p] = lookup[offset];
    image.data[p + 1] = lookup[offset + 1];
    image.data[p + 2] = lookup[offset + 2];
    image.data[p + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}
