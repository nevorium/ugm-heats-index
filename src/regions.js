// Region buatan pengguna: alat gambar, statistik, penyimpanan di browser, dan GeoJSON.
import { regionStats } from './rasters.js';

const STORAGE_KEY = 'ugm-heat-regions-v1';
export const REGION_COLORS = ['#ffb703', '#3a86ff', '#fb5607', '#8338ec', '#06d6a0', '#e63946', '#00b4d8', '#f15bb5'];

const isHex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

function orient(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/** Dua ruas garis [a, b] dan [c, d] berpotongan di bagian dalamnya. */
export function segmentsIntersect(a, b, c, d) {
  const d1 = orient(c, d, a);
  const d2 = orient(c, d, b);
  const d3 = orient(a, b, c);
  const d4 = orient(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Poligon tertutup (tanpa titik penutup) memotong dirinya sendiri. */
export function selfIntersects(points) {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // sisi pertama dan terakhir bertemu di titik awal
      if (segmentsIntersect(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return true;
    }
  }
  return false;
}

function validPolygon(geometry) {
  return geometry?.type === 'Polygon'
    && Array.isArray(geometry.coordinates)
    && geometry.coordinates.length > 0
    && geometry.coordinates.every(ring => Array.isArray(ring)
      && ring.length >= 4
      && ring.every(point => Array.isArray(point)
        && point.length >= 2
        && Number.isFinite(point[0])
        && Number.isFinite(point[1])
        && Math.abs(point[0]) <= 180
        && Math.abs(point[1]) <= 90)
      && ring[0][0] === ring[ring.length - 1][0]
      && ring[0][1] === ring[ring.length - 1][1]);
}

/** Mengubah FeatureCollection GeoJSON menjadi poligon Leaflet. Melempar Error bila tidak valid. */
export function parseCollection(data) {
  const valid = data?.type === 'FeatureCollection'
    && Array.isArray(data.features)
    && data.features.every(feature => feature?.type === 'Feature' && validPolygon(feature.geometry));
  if (!valid) throw new Error('Format harus berupa GeoJSON FeatureCollection berisi Polygon yang valid.');

  return data.features.map(feature => {
    const rings = feature.geometry.coordinates.map(ring => ring.slice(0, -1).map(([lng, lat]) => [lat, lng]));
    const rawName = typeof feature.properties?.name === 'string' ? feature.properties.name.trim() : '';
    return {
      rings,
      name: rawName ? rawName.slice(0, 100) : 'Region tanpa nama',
      color: isHex(feature.properties?.color) ? feature.properties.color : null,
    };
  });
}

export function createRegionManager({
  L,
  map,
  layers,
  onChange = () => {},
  onHover = () => {},
  onSelect = () => {},
  onHelp = () => {},
  onDrawState = () => {},
  requestName = async () => null,
}) {
  const group = L.featureGroup().addTo(map);
  const preview = L.layerGroup().addTo(map);
  const container = map.getContainer();

  let line = null;
  let fill = null;
  let band = null;
  let vertices = null;
  let drawing = false;
  let naming = false;
  let points = [];
  let editHandler = null;
  let hovered = null;
  let selected = null;

  const busy = () => drawing || editHandler !== null;

  // bubblingMouseEvents: false supaya klik pada poligon tidak ikut ditangani peta
  // (klik peta dipakai untuk membatalkan pilihan).
  const polygon = latLngs => L.polygon(latLngs, { className: 'region-shape', bubblingMouseEvents: false });

  function setClass(shape, name, on) {
    const element = shape.getElement();
    if (element) element.classList.toggle(name, on);
  }

  function bindLabel(shape) {
    const label = document.createElement('span');
    label.textContent = shape.feature.properties.name;
    shape.bindTooltip(label, {
      permanent: true,
      direction: 'center',
      className: 'region-label',
      opacity: 1,
      interactive: false,
    });
  }

  function applyState(shape) {
    const isHovered = shape === hovered;
    const isSelected = shape === selected;
    const color = shape.feature.properties.color;
    shape.setStyle({
      color,
      fillColor: color,
      weight: isHovered || isSelected ? 5 : 3,
      fillOpacity: isHovered ? 0.42 : isSelected ? 0.3 : 0.2,
    });
    setClass(shape, 'region-glow', isHovered || isSelected);
    setClass(shape, 'is-selected', isSelected);
  }

  function applyAll() {
    group.eachLayer(applyState);
  }

  function setHovered(shape) {
    if (hovered === shape) return;
    hovered = shape;
    applyAll();
    if (hovered) hovered.bringToFront();
    onHover(hovered);
  }

  function setSelected(shape) {
    if (selected === shape) return;
    selected = shape;
    applyAll();
    if (selected) selected.bringToFront();
    onSelect(selected);
    onChange();
  }

  function addRegion(shape, name, color) {
    const used = group.getLayers().map(item => item.feature.properties.color);
    const fallback = REGION_COLORS.find(item => !used.includes(item))
      ?? REGION_COLORS[group.getLayers().length % REGION_COLORS.length];
    shape.feature = { type: 'Feature', properties: { name, color: color ?? fallback }, geometry: null };
    shape.on('mouseover', () => { if (!busy()) setHovered(shape); });
    shape.on('mouseout', () => { if (!busy() && hovered === shape) setHovered(null); });
    shape.on('click', () => { if (!busy()) setSelected(shape); });
    bindLabel(shape);
    group.addLayer(shape);
    applyState(shape);
    return shape;
  }

  function getStats(shape) {
    if (!shape._stats) shape._stats = regionStats(layers, shape.getLatLngs()[0]);
    return shape._stats;
  }

  function refresh(shape) {
    shape._stats = null;
    shape.unbindTooltip();
    bindLabel(shape);
  }

  // --- Penyimpanan dan GeoJSON ---

  function collection() {
    const features = group.getLayers().map(shape => {
      const rings = shape.getLatLngs().map(ring => ring.map(point => [point.lng, point.lat]));
      rings.forEach(ring => {
        const first = ring[0];
        const last = ring[ring.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
      });
      return {
        type: 'Feature',
        properties: { name: shape.feature.properties.name, color: shape.feature.properties.color },
        geometry: { type: 'Polygon', coordinates: rings },
      };
    });
    return { type: 'FeatureCollection', features };
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(collection()));
    } catch {
      onHelp('Gagal menyimpan di browser. Ekspor GeoJSON agar region tidak hilang.');
    }
    onChange();
  }

  function load() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return;
      parseCollection(JSON.parse(saved)).forEach(item => {
        addRegion(polygon(item.rings), item.name, item.color);
      });
    } catch {
      onHelp('Data region tersimpan tidak dapat dibaca. Impor kembali dari GeoJSON.');
    }
  }

  function importGeoJSON(data) {
    const items = parseCollection(data); // melempar Error sebelum region yang ada disentuh
    if (drawing) cancelDrawing();
    if (editHandler) cancelEdit();
    setHovered(null);
    setSelected(null);
    group.clearLayers();
    items.forEach(item => addRegion(polygon(item.rings), item.name, item.color));
    persist();
    return items.length;
  }

  // --- Alat gambar ---

  function redraw() {
    if (!line) {
      line = L.polyline([], { color: '#ffffff', weight: 3, dashArray: '6 6', interactive: false }).addTo(preview);
      fill = L.polygon([], { stroke: false, fillColor: '#ffffff', fillOpacity: 0.18, interactive: false }).addTo(preview);
      band = L.polyline([], { color: '#ffffff', weight: 2, dashArray: '2 6', opacity: 0.8, interactive: false }).addTo(preview);
      vertices = L.layerGroup().addTo(preview);
    }
    line.setLatLngs(points);
    fill.setLatLngs(points.length >= 3 ? points : []);
    band.setLatLngs([]);
    vertices.clearLayers();
    points.forEach((point, i) => {
      L.circleMarker(point, {
        radius: i === 0 ? 7 : 5,
        color: '#315e45',
        weight: 2,
        fillColor: '#ffffff',
        fillOpacity: 1,
        interactive: false,
      }).addTo(vertices);
    });
    onDrawState({ drawing, count: points.length, canFinish: points.length >= 3 });
  }

  function startDrawing() {
    if (editHandler) cancelEdit();
    if (drawing) return;
    setSelected(null);
    drawing = true;
    points = [];
    container.classList.add('is-drawing');
    map.doubleClickZoom.disable();
    redraw();
    onHelp('Klik kiri menambah titik · klik kanan menghapus titik terakhir · Esc atau “Batal” membatalkan.');
  }

  function cancelDrawing(message) {
    drawing = false;
    points = [];
    preview.clearLayers();
    line = fill = band = vertices = null;
    container.classList.remove('is-drawing');
    map.doubleClickZoom.enable();
    onDrawState({ drawing: false, count: 0, canFinish: false });
    if (message) onHelp(message);
  }

  async function finishDrawing() {
    if (!drawing || naming) return;
    if (points.length < 3) {
      onHelp('Region butuh minimal 3 titik.');
      return;
    }
    if (selfIntersects(points.map(point => [point.lng, point.lat]))) {
      onHelp('Garis region tidak boleh berpotongan sendiri. Klik kanan untuk menghapus titik yang salah.');
      return;
    }
    naming = true;
    let name = null;
    try {
      name = await requestName(`Region ${group.getLayers().length + 1}`, {
        overline: 'REGION BARU',
        title: 'Beri nama region',
        confirm: 'Simpan',
      });
    } finally {
      naming = false;
    }
    if (!name) {
      onHelp('Pemberian nama dibatalkan, region belum disimpan. Lanjutkan menggambar atau klik “Batal”.');
      return;
    }
    const shape = addRegion(polygon(points), name, null);
    cancelDrawing();
    persist();
    setSelected(shape);
    onHelp(`Region “${name}” tersimpan. Arahkan kursor ke region untuk melihat rata-ratanya.`);
  }

  map.on('click', event => {
    if (naming) return;
    if (drawing) {
      const last = points[points.length - 1];
      if (last && map.distance(last, event.latlng) < 1) return; // abaikan klik ganda
      points.push(event.latlng);
      redraw();
      return;
    }
    if (!busy() && selected) setSelected(null);
  });

  map.on('mousemove', event => {
    if (drawing && points.length) band.setLatLngs([points[points.length - 1], event.latlng]);
  });

  map.on('contextmenu', event => {
    if (!drawing || naming) return;
    L.DomEvent.preventDefault(event);
    if (!points.length) {
      onHelp('Belum ada titik untuk dihapus. Klik “Batal” atau tekan Esc untuk membatalkan.');
      return;
    }
    points.pop();
    redraw();
  });

  container.addEventListener('contextmenu', event => event.preventDefault());

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || naming) return;
    if (drawing) cancelDrawing('Penggambaran region dibatalkan.');
    else if (editHandler) cancelEdit();
  });

  // --- Edit bentuk (leaflet-draw) ---

  function startEdit() {
    if (!L.EditToolbar) {
      onHelp('Fitur edit bentuk tidak tersedia.');
      return;
    }
    if (!group.getLayers().length) {
      onHelp('Belum ada region untuk diedit.');
      return;
    }
    if (drawing) cancelDrawing();
    setHovered(null);
    setSelected(null);
    editHandler = new L.EditToolbar.Edit(map, { featureGroup: group });
    editHandler.enable();
    onHelp('Geser titik sudut region. Klik “Simpan edit” untuk menyimpan atau “Batal” untuk membatalkan.');
    onChange();
  }

  function saveEdit() {
    if (!editHandler) return;
    editHandler.save();
    editHandler.disable();
    editHandler = null;
    group.eachLayer(refresh);
    persist();
    onHelp('Perubahan bentuk region disimpan.');
  }

  function cancelEdit() {
    if (!editHandler) return;
    editHandler.revertLayers();
    editHandler.disable();
    editHandler = null;
    group.eachLayer(refresh);
    onChange();
    onHelp('Perubahan bentuk dibatalkan.');
  }

  function remove(shape) {
    if (hovered === shape) setHovered(null);
    if (selected === shape) setSelected(null);
    group.removeLayer(shape);
    persist();
  }

  function rename(shape, name) {
    shape.feature.properties.name = name;
    shape.unbindTooltip();
    bindLabel(shape);
    persist();
  }

  return {
    group,
    load,
    getAll: () => group.getLayers(),
    getHovered: () => hovered,
    getSelected: () => selected,
    setHovered,
    setSelected,
    getStats,
    isBusy: busy,
    isDrawing: () => drawing,
    isEditing: () => editHandler !== null,
    startDrawing,
    cancelDrawing,
    finishDrawing,
    startEdit,
    saveEdit,
    cancelEdit,
    remove,
    rename,
    exportGeoJSON: () => JSON.stringify(collection(), null, 2),
    importGeoJSON,
  };
}
