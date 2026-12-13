// Membangun tampilan: sidebar, kontrol peta, panel info, dan dialog nama region.
import {
  createIcons,
  Layers2,
  Info,
  SlidersHorizontal,
  Thermometer,
  Sprout,
  Building2,
  Map,
  MapPin,
  LocateFixed,
  MousePointer2,
  Crosshair,
} from 'lucide';
import { LAYER_DEFS } from './rasters.js';
import { fmtNum, escapeHtml } from './format.js';

const ICONS = { Layers2, Info, SlidersHorizontal, Thermometer, Sprout, Building2, Map, MapPin, LocateFixed, MousePointer2, Crosshair };
const icon = (name, size = 18) => `<i data-lucide="${name}" style="width:${size}px;height:${size}px"></i>`;

function metricRow(def) {
  return `
    <div class="metric-row" data-row="${def.id}">
      <span class="metric-icon ${def.tone}">${icon(def.icon, 15)}</span>
      <div class="metric-main">
        <span class="metric-label">${def.legendTitle}</span>
        <span class="metric-class"><i class="swatch" data-role="swatch" hidden></i><span data-role="class">—</span></span>
        <span class="metric-desc" data-role="desc"></span>
      </div>
      <div class="metric-value"><strong data-role="value">—</strong><span class="metric-unit" data-role="unit">${def.unit === '°C' ? '°C' : ''}</span></div>
    </div>`;
}

export function mountApp(root) {
  root.innerHTML = `
<header class="topbar">
  <div class="brand"><div class="brand-mark">${icon('layers-2', 20)}</div><div><strong>RUANG PANAS</strong><span>UGM &amp; SEKITARNYA</span></div></div>
  <div class="top-center"><span class="live-dot"></span> EKSPLORASI DATA SPASIAL <span class="divider">/</span> YOGYAKARTA</div>
  <div class="header-right"><span class="year-pill">DATA OKTOBER</span><span class="header-icon">${icon('info', 17)}</span></div>
</header>
<main class="workspace">
  <aside class="sidebar">
    <div class="sidebar-scroll">
      <div class="eyebrow"><span></span> URBAN HEAT ISLAND STUDY</div>
      <h1>Melihat panas<br/>di sekitar <em>kita.</em></h1>
      <p class="intro">Jelajahi hubungan antara suhu permukaan, vegetasi, dan area terbangun di kawasan Universitas Gadjah Mada.</p>
      <div class="separator"></div>
      <div class="section-head"><div><div class="overline">EKSPLORASI PETA</div><h2>Lapisan data</h2></div>${icon('sliders-horizontal', 17)}</div>
      <p class="section-desc">Centang data yang ingin ditampilkan pada peta. Atur opasitas tiap lapisan.</p>
      <div id="layer-list" class="layer-list"></div>
      <div class="separator"></div>
      <div class="section-head places-head"><div><div class="overline">TITIK PENGAMATAN</div><h2>Jelajahi area</h2></div><span class="count">03</span></div>
      <p class="section-desc">Arahkan kursor ke titik untuk membandingkan nilai.</p>
      <div id="places" class="places"></div>
      <div class="separator"></div>
      <div class="section-head"><div><div class="overline">AREA PILIHAN</div><h2>Region saya</h2></div><span class="count" id="region-count">00</span></div>
      <p class="section-desc">Klik kiri menambah titik, klik kanan menghapus titik terakhir. Klik “Selesai”, beri nama, lalu lihat rata-ratanya.</p>
      <div class="region-actions"><button id="add-region">＋ Tambah region</button><button id="edit-region">Edit bentuk</button></div>
      <div class="region-actions" id="region-edit-actions" hidden><button id="save-edit">Simpan edit</button><button id="cancel-edit">Batal</button></div>
      <p class="region-help" id="region-help">Tambahkan region untuk melihat rata-rata LST, NDVI, dan NDBI di dalamnya.</p>
      <div id="regions-list" class="regions-list"></div>
      <div class="region-files"><button id="export-regions">↓ Ekspor GeoJSON</button><label for="import-regions">↑ Impor GeoJSON</label><input id="import-regions" type="file" accept=".json,.geojson,application/json,application/geo+json" hidden></div>
      <p class="region-note">Tersimpan di browser ini. Ekspor untuk menyimpan atau berbagi file.</p>
    </div>
    <div class="sidebar-bottom"><span class="bottom-logo">${icon('map', 16)}</span><span>SEBUAH PETA CERITA<br/><b>Lingkungan &amp; iklim perkotaan</b></span><span class="bottom-arrow">↗</span></div>
  </aside>
  <section class="map-area">
    <div id="map"></div>
    <div class="map-top">
      <div class="map-title"><span class="map-title-icon">${icon('map-pin', 17)}</span><div><b>Kawasan UGM</b><small>Yogyakarta, Indonesia</small></div><span class="map-title-sep"></span><span class="map-scale">7°46′ LS &nbsp; 110°22′ BT</span></div>
      <button class="reset-button" id="reset">${icon('locate-fixed', 16)} <span>Reset peta</span></button>
    </div>
    <div class="map-label"><span class="pulse"></span> <span id="map-layer-label">MEMUAT RASTER</span></div>
    <div class="basemap-control"><span>PETA DASAR</span><div><button class="base-btn active" data-base="hybrid">Google</button><button class="base-btn" data-base="satellite">Satelit</button><button class="base-btn" data-base="street">Peta</button></div></div>
    <div class="draw-toolbar" id="draw-toolbar" hidden>
      <span class="draw-count" id="draw-count">0 titik</span>
      <span class="draw-tip">Klik kiri: tambah titik · Klik kanan: hapus titik terakhir</span>
      <button id="draw-finish" class="primary" disabled>Selesai</button>
      <button id="draw-cancel">Batal</button>
    </div>
    <div class="info-card" id="info-card" data-kind="idle">
      <div class="card-top">
        <div><div class="overline" id="info-overline">DATA DI LOKASI</div><h3 id="info-title">Arahkan ke peta</h3><p id="info-subtitle">Pilih titik atau jelajahi area raster</p></div>
        <div class="card-symbol">${icon('crosshair', 20)}</div>
      </div>
      <div class="summary" id="info-summary" hidden><span class="summary-dot"></span><span id="info-summary-text"></span></div>
      <div class="card-line"></div>
      <div class="metrics" id="info-rows">${LAYER_DEFS.map(metricRow).join('')}</div>
      <div class="card-footer"><span class="status-dot"></span><span id="info-status">MENUNGGU LOKASI</span><span class="coordinates" id="info-coords">—</span></div>
    </div>
    <div class="map-hint" id="map-hint">${icon('mouse-pointer-2', 15)} Arahkan kursor pada raster untuk melihat data</div>
    <div class="map-credit">SUMBER DATA: RASTER LST, NDVI &amp; NDBI OKTOBER <span> / </span> RESOLUSI 30 M</div>
    <div class="map-loading" id="map-loading"><span class="spinner"></span> Memuat raster…</div>
    <div class="map-error" id="map-error" hidden><strong>Raster gagal dimuat</strong><p id="map-error-text"></p></div>
  </section>
</main>
<div class="modal" id="name-modal" hidden>
  <form class="modal-card" id="name-form">
    <div class="overline" id="name-overline">REGION BARU</div>
    <h3 id="name-title">Beri nama region</h3>
    <input id="name-input" type="text" maxlength="100" autocomplete="off" spellcheck="false" aria-label="Nama region">
    <div class="modal-actions"><button type="button" id="name-cancel">Batal</button><button type="submit" class="primary" id="name-submit">Simpan</button></div>
  </form>
</div>`;

  const $ = selector => root.querySelector(selector);
  const els = {
    map: $('#map'),
    layerList: $('#layer-list'),
    places: $('#places'),
    mapLabel: $('#map-layer-label'),
    reset: $('#reset'),
    addRegion: $('#add-region'),
    editRegion: $('#edit-region'),
    editActions: $('#region-edit-actions'),
    saveEdit: $('#save-edit'),
    cancelEdit: $('#cancel-edit'),
    regionHelp: $('#region-help'),
    regionCount: $('#region-count'),
    regions: $('#regions-list'),
    exportRegions: $('#export-regions'),
    importRegions: $('#import-regions'),
    drawToolbar: $('#draw-toolbar'),
    drawCount: $('#draw-count'),
    drawFinish: $('#draw-finish'),
    drawCancel: $('#draw-cancel'),
    infoCard: $('#info-card'),
    infoOverline: $('#info-overline'),
    infoTitle: $('#info-title'),
    infoSubtitle: $('#info-subtitle'),
    infoSummary: $('#info-summary'),
    infoSummaryText: $('#info-summary-text'),
    infoStatus: $('#info-status'),
    infoCoords: $('#info-coords'),
    mapHint: $('#map-hint'),
    loading: $('#map-loading'),
    error: $('#map-error'),
    errorText: $('#map-error-text'),
    modal: $('#name-modal'),
    nameForm: $('#name-form'),
    nameOverline: $('#name-overline'),
    nameTitle: $('#name-title'),
    nameInput: $('#name-input'),
    nameCancel: $('#name-cancel'),
    nameSubmit: $('#name-submit'),
  };

  const uiState = { drawing: false, editing: false };

  function syncButtons() {
    els.addRegion.disabled = uiState.drawing || uiState.editing;
    els.addRegion.textContent = uiState.drawing ? 'Sedang menggambar…' : '＋ Tambah region';
    els.editRegion.disabled = uiState.drawing || uiState.editing;
    els.editActions.hidden = !uiState.editing;
    els.drawToolbar.hidden = !uiState.drawing;
    els.mapHint.hidden = uiState.drawing;
  }

  function renderLayers(layers, state, handlers) {
    els.layerList.innerHTML = layers.map(layer => {
      const percent = Math.round(state[layer.id].opacity * 100);
      const rows = layer.classes.map(item => `
        <div class="legend-row"><span class="legend-swatch" style="background:${item.hex}"></span><span class="legend-text"><b>${escapeHtml(item.label)}</b>${item.description ? `<small>${escapeHtml(item.description)}</small>` : ''}</span></div>`).join('');
      return `
      <div class="layer-card${state[layer.id].on ? ' is-on' : ''}" data-layer="${layer.id}">
        <div class="layer-head">
          <span class="layer-icon ${layer.def.tone}">${icon(layer.def.icon, 18)}</span>
          <span class="layer-title"><b>${escapeHtml(layer.def.title)}</b><small>${escapeHtml(layer.def.subtitle)}</small></span>
          <label class="switch"><input type="checkbox" data-role="toggle"${state[layer.id].on ? ' checked' : ''} aria-label="Tampilkan ${escapeHtml(layer.def.title)}"><span class="switch-track"></span></label>
        </div>
        <div class="layer-body">
          <label class="opacity-row"><span>Opasitas</span><input type="range" min="0" max="100" step="1" value="${percent}" data-role="opacity" aria-label="Opasitas ${escapeHtml(layer.def.title)}"><b data-role="opacity-value">${percent}%</b></label>
          <div class="legend">
            <div class="legend-top"><span>${escapeHtml(layer.def.legendTitle)}</span><span>${escapeHtml(layer.def.unit)}</span></div>
            <div class="legend-classes">${rows}</div>
          </div>
        </div>
      </div>`;
    }).join('');

    els.layerList.querySelectorAll('.layer-card').forEach(card => {
      const id = card.dataset.layer;
      card.querySelector('[data-role="toggle"]').addEventListener('change', event => handlers.onToggle(id, event.target.checked));
      card.querySelector('[data-role="opacity"]').addEventListener('input', event => {
        const percent = Number(event.target.value);
        card.querySelector('[data-role="opacity-value"]').textContent = `${percent}%`;
        handlers.onOpacity(id, percent / 100);
      });
    });
    createIcons({ icons: ICONS });
  }

  function updateLayers(layers, state) {
    layers.forEach(layer => {
      const card = els.layerList.querySelector(`[data-layer="${layer.id}"]`);
      if (!card) return;
      const on = state[layer.id].on;
      card.classList.toggle('is-on', on);
      card.querySelector('[data-role="toggle"]').checked = on;
    });
    const active = layers.filter(layer => state[layer.id].on).map(layer => layer.id.toUpperCase());
    els.mapLabel.textContent = active.length ? active.join(' · ') : 'TANPA LAPISAN';
  }

  function renderPlaces(places) {
    els.places.replaceChildren(...places.map((place, i) => {
      const button = document.createElement('button');
      button.className = 'place';
      button.innerHTML = `<span class="place-number">0${i + 1}</span><span class="place-info"><b>${escapeHtml(place.name)}</b><small>${escapeHtml(place.desc)}</small></span><span class="place-arrow">↗</span>`;
      button.addEventListener('mouseenter', place.activate);
      button.addEventListener('focus', place.activate);
      button.addEventListener('click', place.focus);
      return button;
    }));
  }

  function setSelectedPlace(index) {
    els.places.querySelectorAll('.place').forEach((button, i) => button.classList.toggle('selected', i === index));
  }

  function statsLine(stats) {
    if (!stats || !stats.pixels) return 'Tidak ada data raster di dalam region';
    const parts = LAYER_DEFS.map(def => {
      const stat = stats.layers[def.id];
      return stat ? `${def.id.toUpperCase()} ${fmtNum(stat.mean, def.decimals)}${def.unit === '°C' ? ' °C' : ''}` : `${def.id.toUpperCase()} —`;
    });
    return parts.join(' · ');
  }

  function renderRegions(items, handlers) {
    els.regionCount.textContent = String(items.length).padStart(2, '0');
    els.regions.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'region-empty';
      empty.textContent = 'Belum ada region yang ditandai.';
      els.regions.append(empty);
      return;
    }
    items.forEach(item => {
      const row = document.createElement('div');
      row.className = `region-row${item.selected ? ' is-selected' : ''}`;

      const chip = document.createElement('span');
      chip.className = 'region-chip';
      chip.style.background = item.color;

      const select = document.createElement('button');
      select.className = 'region-select';
      const name = document.createElement('b');
      name.textContent = item.name;
      const stats = document.createElement('small');
      stats.textContent = statsLine(item.stats);
      select.append(name, stats);
      select.addEventListener('click', () => handlers.onSelect(item.id));
      select.addEventListener('mouseenter', () => handlers.onHover(item.id));
      select.addEventListener('mouseleave', () => handlers.onHover(null));

      const rename = document.createElement('button');
      rename.className = 'region-mini';
      rename.textContent = 'Ubah';
      rename.title = 'Ubah nama region';
      rename.addEventListener('click', () => handlers.onRename(item.id));

      const remove = document.createElement('button');
      remove.className = 'region-mini danger';
      remove.textContent = 'Hapus';
      remove.title = 'Hapus region';
      remove.addEventListener('click', () => {
        if (remove.dataset.armed) {
          handlers.onRemove(item.id);
          return;
        }
        remove.dataset.armed = '1';
        remove.textContent = 'Yakin?';
        setTimeout(() => {
          delete remove.dataset.armed;
          remove.textContent = 'Hapus';
        }, 2500);
      });

      row.append(chip, select, rename, remove);
      els.regions.append(row);
    });
  }

  function setHelp(text) {
    els.regionHelp.textContent = text;
  }

  function setDrawState({ drawing, count, canFinish }) {
    uiState.drawing = drawing;
    els.drawCount.textContent = `${count} titik`;
    els.drawFinish.disabled = !canFinish;
    syncButtons();
  }

  function setEditing(editing) {
    uiState.editing = editing;
    syncButtons();
  }

  function showInfo(info) {
    els.infoCard.dataset.kind = info.kind;
    els.infoOverline.textContent = info.overline;
    els.infoTitle.textContent = info.title;
    els.infoSubtitle.textContent = info.subtitle;
    els.infoStatus.textContent = info.status;
    els.infoCoords.textContent = info.coords;

    info.rows.forEach(row => {
      const element = els.infoCard.querySelector(`[data-row="${row.id}"]`);
      element.querySelector('[data-role="value"]').textContent = fmtNum(row.value, row.decimals);
      element.querySelector('[data-role="unit"]').textContent = row.unit;
      element.querySelector('[data-role="class"]').textContent = row.classLabel || '—';
      element.querySelector('[data-role="desc"]').textContent = row.description || '';
      const swatch = element.querySelector('[data-role="swatch"]');
      swatch.hidden = !row.color;
      if (row.color) swatch.style.background = row.color;
    });

    els.infoSummary.hidden = !info.summary;
    if (info.summary) {
      els.infoSummary.dataset.tone = info.summary.tone;
      els.infoSummaryText.textContent = info.summary.label;
    }
  }

  function askName(defaultName, { overline = 'REGION BARU', title = 'Beri nama region', confirm = 'Simpan' } = {}) {
    return new Promise(resolve => {
      els.nameOverline.textContent = overline;
      els.nameTitle.textContent = title;
      els.nameSubmit.textContent = confirm;
      els.nameInput.value = defaultName;
      els.modal.hidden = false;
      els.nameInput.focus();
      els.nameInput.select();

      const close = value => {
        els.modal.hidden = true;
        els.nameForm.removeEventListener('submit', onSubmit);
        els.nameCancel.removeEventListener('click', onCancel);
        els.modal.removeEventListener('keydown', onKey);
        els.modal.removeEventListener('mousedown', onBackdrop);
        resolve(value);
      };
      const onSubmit = event => {
        event.preventDefault();
        const value = els.nameInput.value.trim();
        close(value ? value.slice(0, 100) : null);
      };
      const onCancel = () => close(null);
      const onKey = event => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onCancel();
        }
      };
      const onBackdrop = event => {
        if (event.target === els.modal) onCancel();
      };
      els.nameForm.addEventListener('submit', onSubmit);
      els.nameCancel.addEventListener('click', onCancel);
      els.modal.addEventListener('keydown', onKey);
      els.modal.addEventListener('mousedown', onBackdrop);
    });
  }

  function setBasemap(id) {
    root.querySelectorAll('.base-btn').forEach(button => button.classList.toggle('active', button.dataset.base === id));
  }

  function setLoading(loading) {
    els.loading.hidden = !loading;
  }

  function showError(message) {
    els.loading.hidden = true;
    els.error.hidden = false;
    els.errorText.textContent = message;
  }

  createIcons({ icons: ICONS });
  syncButtons();

  return {
    els,
    renderLayers,
    updateLayers,
    renderPlaces,
    setSelectedPlace,
    renderRegions,
    setHelp,
    setDrawState,
    setEditing,
    showInfo,
    askName,
    setBasemap,
    setLoading,
    showError,
  };
}
