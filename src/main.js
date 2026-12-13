import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-draw/dist/leaflet.draw.css';
import './style.css';
import {
  LAYER_DEFS,
  loadLayers,
  sample,
  cellCorners,
  extremePoint,
  rasterBounds,
  renderOverlay,
  classify,
  summarize,
} from './rasters.js';
import { createRegionManager } from './regions.js';
import { mountApp } from './ui.js';
import { fmtNum, fmtLatLng } from './format.js';
import { mountAssistant } from './assistant.js';

const DEFAULT_OPACITY = 0.7;
const PIXELATED_ZOOM = 14; // di atas zoom ini tepi piksel 30 m digambar tegas

const ui = mountApp(document.querySelector('#app'));
const { els } = ui;

// --- Peta dan basemap ---

const map = L.map(els.map, { zoomControl: false, attributionControl: false }).setView([-7.7713, 110.3777], 13);
map.createPane('placeLabels');
map.getPane('placeLabels').style.zIndex = 450;
map.getPane('placeLabels').style.pointerEvents = 'none';
L.control.attribution({ position: 'bottomright', prefix: false }).addTo(map);
L.control.zoom({ position: 'bottomright' }).addTo(map);

const basemaps = {
  // QMS 1135 — Google Satellite Hybrid (XYZ, EPSG:3857, z 0–19)
  hybrid: L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
    minZoom: 0,
    maxZoom: 19,
    attribution: '© Google',
  }),
  satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
  }),
  street: L.tileLayer('https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=cb1_5fkg_1_683d6727d9f52a4aa51dcaef', {
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors © CARTO',
  }),
};
const satelliteLabels = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
  pane: 'placeLabels',
  maxZoom: 19,
  attribution: 'Labels © Esri and contributors',
});

let base = 'hybrid';
basemaps[base].addTo(map);

function setBasemap(id) {
  if (id === base || !basemaps[id]) return;
  map.removeLayer(basemaps[base]);
  if (map.hasLayer(satelliteLabels)) map.removeLayer(satelliteLabels);
  base = id;
  basemaps[base].addTo(map);
  if (base === 'satellite') satelliteLabels.addTo(map);
  ui.setBasemap(base);
}

document.querySelectorAll('.base-btn').forEach(button => {
  button.addEventListener('click', () => setBasemap(button.dataset.base));
});

// --- Raster ---

let layers;
try {
  layers = await loadLayers();
} catch (error) {
  ui.showError(error.message);
  throw error;
}
ui.setLoading(false);

const byId = Object.fromEntries(layers.map(layer => [layer.id, layer]));
const extent = L.latLngBounds(rasterBounds(layers[0]));
const layerState = Object.fromEntries(LAYER_DEFS.map(def => [def.id, { on: def.id === 'lst', opacity: DEFAULT_OPACITY }]));

// Overlay ditambahkan sekali sesuai urutan LAYER_DEFS; yang tidak tampil disembunyikan,
// sehingga urutan tumpukan tidak berubah ketika layer dinyalakan atau dimatikan.
const overlays = {};
layers.forEach(layer => {
  overlays[layer.id] = L.imageOverlay(renderOverlay(layer), rasterBounds(layer), {
    opacity: 0,
    interactive: false,
    className: 'raster-overlay',
  }).addTo(map);
});

function applyLayerStyle(layer) {
  const element = overlays[layer.id].getElement();
  const { on, opacity } = layerState[layer.id];
  element.style.visibility = on ? 'visible' : 'hidden';
  element.style.opacity = String(opacity);
}
layers.forEach(applyLayerStyle);

ui.renderLayers(layers, layerState, {
  onToggle(id, on) {
    layerState[id].on = on;
    applyLayerStyle(byId[id]);
    ui.updateLayers(layers, layerState);
  },
  onOpacity(id, opacity) {
    layerState[id].opacity = opacity;
    applyLayerStyle(byId[id]);
  },
});
ui.updateLayers(layers, layerState);

// --- Highlight piksel dan panel info ---

let highlight = null;

function setHighlight(lat, lng) {
  const corners = cellCorners(byId.lst, lat, lng);
  if (!corners) {
    clearHighlight();
    return false;
  }
  if (!highlight) {
    highlight = L.polygon(corners, {
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#ffffff',
      fillOpacity: 0.28,
      interactive: false,
      className: 'cell-highlight',
    }).addTo(map);
  } else {
    highlight.setLatLngs(corners);
  }
  return true;
}

function clearHighlight() {
  if (!highlight) return;
  map.removeLayer(highlight);
  highlight = null;
}

function rowsFor(values) {
  return layers.map(layer => {
    const value = values[layer.id];
    const item = value === null || value === undefined ? null : layer.classes[classify(layer.bounds, value)];
    return {
      id: layer.id,
      value,
      decimals: layer.def.decimals,
      unit: layer.def.unit === '°C' ? '°C' : '',
      color: item?.hex ?? null,
      classLabel: item?.label ?? '',
      description: item?.description ?? '',
    };
  });
}

let lastObservation = null;
function pointInfo(lat, lng, title = 'Titik pada peta', subtitle = 'Nilai piksel raster di lokasi kursor') {
  const values = Object.fromEntries(layers.map(layer => [layer.id, sample(layer, lat, lng)]));
  lastObservation = { kind: 'point', name: title, lat, lng, values };
  return {
    kind: 'point',
    overline: 'DATA DI LOKASI',
    title,
    subtitle,
    status: 'DATA TERSEDIA',
    coords: fmtLatLng(lat, lng),
    rows: rowsFor(values),
    summary: summarize(values.ndvi, values.ndbi),
  };
}

function regionInfo(shape) {
  const stats = regions.getStats(shape);
  lastObservation = { kind: 'region', name: shape.feature.properties.name, statistics: stats };
  const means = Object.fromEntries(layers.map(layer => [layer.id, stats.layers[layer.id]?.mean ?? null]));
  return {
    kind: 'region',
    overline: 'RATA-RATA REGION',
    title: shape.feature.properties.name,
    subtitle: stats.pixels
      ? `Rata-rata ${fmtNum(stats.pixels, 0)} piksel di dalam region`
      : 'Tidak ada pusat piksel raster di dalam region',
    status: stats.pixels ? 'RATA-RATA REGION' : 'TIDAK ADA DATA',
    coords: stats.pixels ? `${fmtNum(stats.pixels, 0)} PIKSEL` : '—',
    rows: rowsFor(means),
    summary: summarize(means.ndvi, means.ndbi),
  };
}

const idleInfo = () => ({
  kind: 'idle',
  overline: 'DATA DI LOKASI',
  title: 'Arahkan ke peta',
  subtitle: 'Pilih titik atau jelajahi area raster',
  status: 'MENUNGGU LOKASI',
  coords: '—',
  rows: rowsFor({}),
  summary: null,
});

const outsideInfo = () => ({
  ...idleInfo(),
  kind: 'outside',
  title: 'Di luar raster',
  subtitle: 'Arahkan ke area berwarna untuk melihat data',
  status: 'TIDAK ADA DATA',
});

function showRegion(shape) {
  clearHighlight();
  ui.setSelectedPlace(null);
  ui.showInfo(regionInfo(shape));
}

// Saat tidak ada region yang di-hover: tampilkan region terpilih, atau kosongkan panel.
function restore() {
  clearHighlight();
  const selected = regions.getSelected();
  ui.showInfo(selected ? regionInfo(selected) : idleInfo());
}

// --- Region ---

window.L = L; // leaflet-draw memasang dirinya pada global L
try {
  await import('leaflet-draw');
} catch (error) {
  console.warn('leaflet-draw gagal dimuat; fitur edit bentuk tidak tersedia.', error);
}

const regions = createRegionManager({
  L,
  map,
  layers,
  onChange: renderRegionList,
  onHover(shape) {
    if (shape) showRegion(shape);
    else restore();
  },
  onSelect(shape) {
    if (shape) showRegion(shape);
    else restore();
  },
  onHelp: text => ui.setHelp(text),
  onDrawState: state => ui.setDrawState(state),
  requestName: (defaultName, options) => ui.askName(defaultName, options),
});

function findRegion(id) {
  return regions.getAll().find(shape => shape._leaflet_id === id) ?? null;
}

function renderRegionList() {
  const items = regions.getAll().map(shape => ({
    id: shape._leaflet_id,
    name: shape.feature.properties.name,
    color: shape.feature.properties.color,
    stats: regions.getStats(shape),
    selected: shape === regions.getSelected(),
  }));
  ui.renderRegions(items, {
    onSelect(id) {
      const shape = findRegion(id);
      if (!shape) return;
      regions.setSelected(shape);
      map.fitBounds(shape.getBounds(), { padding: [60, 60], maxZoom: 17 });
    },
    onHover(id) {
      regions.setHovered(id === null ? null : findRegion(id));
    },
    async onRename(id) {
      const shape = findRegion(id);
      if (!shape) return;
      const name = await ui.askName(shape.feature.properties.name, { overline: 'UBAH NAMA', title: 'Nama region' });
      if (name) regions.rename(shape, name);
    },
    onRemove(id) {
      const shape = findRegion(id);
      if (shape) regions.remove(shape);
    },
  });
  ui.setEditing(regions.isEditing());
}

regions.load();
renderRegionList();

els.addRegion.addEventListener('click', () => regions.startDrawing());
els.drawFinish.addEventListener('click', () => regions.finishDrawing());
els.drawCancel.addEventListener('click', () => regions.cancelDrawing('Penggambaran region dibatalkan.'));
els.editRegion.addEventListener('click', () => regions.startEdit());
els.saveEdit.addEventListener('click', () => regions.saveEdit());
els.cancelEdit.addEventListener('click', () => regions.cancelEdit());

els.exportRegions.addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([regions.exportGeoJSON()], { type: 'application/geo+json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'region-ugm.geojson';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

els.importRegions.addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const total = Array.isArray(data?.features) ? data.features.length : 0;
    if (!window.confirm(`Impor ${total} region dan ganti semua region yang ada?`)) return;
    const count = regions.importGeoJSON(data);
    ui.setHelp(`${count} region berhasil diimpor.`);
  } catch (error) {
    ui.setHelp(`Impor gagal: ${error.message}`);
  } finally {
    event.target.value = '';
  }
});

// --- Titik pengamatan: diambil dari data, bukan koordinat tetap ---

const places = [
  { name: 'Titik terpanas', desc: 'LST tertinggi di raster', layer: byId.lst },
  { name: 'Vegetasi terlebat', desc: 'NDVI tertinggi di raster', layer: byId.ndvi },
  { name: 'Terbangun tertinggi', desc: 'NDBI tertinggi di raster', layer: byId.ndbi },
].map(place => ({ ...place, ...extremePoint(place.layer) }));

places.forEach((place, i) => {
  const marker = L.marker([place.lat, place.lng], {
    icon: L.divIcon({
      className: 'custom-marker',
      html: `<span>${String(i + 1).padStart(2, '0')}</span>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    }),
  }).addTo(map);
  place.activate = () => {
    setHighlight(place.lat, place.lng);
    ui.showInfo(pointInfo(place.lat, place.lng, place.name, place.desc));
    ui.setSelectedPlace(i);
  };
  place.focus = () => {
    place.activate();
    map.flyTo([place.lat, place.lng], 16, { duration: 0.7 });
  };
  marker.on('mouseover click', place.activate);
});
ui.renderPlaces(places);

// --- Interaksi peta ---

map.on('mousemove', event => {
  if (regions.isBusy() || regions.getHovered()) return;
  const { lat, lng } = event.latlng;
  ui.setSelectedPlace(null);
  if (!setHighlight(lat, lng)) {
    ui.showInfo(outsideInfo());
    return;
  }
  ui.showInfo(pointInfo(lat, lng));
});

map.on('mouseout', () => {
  if (regions.isBusy()) return;
  ui.setSelectedPlace(null);
  restore();
});

function syncZoomClass() {
  map.getContainer().classList.toggle('is-zoomed-in', map.getZoom() >= PIXELATED_ZOOM);
}
map.on('zoomend', syncZoomClass);

els.reset.addEventListener('click', () => map.flyToBounds(extent, { padding: [30, 30], duration: 0.7 }));

map.fitBounds(extent, { padding: [30, 30] });
syncZoomClass();

mountAssistant({ map, layers, layerState, regions, getObservation: () => lastObservation });
