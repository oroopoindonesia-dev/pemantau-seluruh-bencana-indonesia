const API_URL = 'https://pemantau-seluruh-bencana-indonesia.oroopoindonesia.workers.dev/api/bencana';


const COLORS = {
  gempa: '#dc2626',
  flood: '#2563eb',
  wind: '#0891b2',
  fire: '#ea580c',
  haze: '#6b7280',
  volcano: '#7f1d1d',
  other: '#374151',
};

const map = L.map('map').setView([-2.5489, 118.0149], 5);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; OpenStreetMap | Data: BMKG & PetaBencana.id',
}).addTo(map);

const clusterGroup = L.markerClusterGroup();
map.addLayer(clusterGroup);

let allEvents = [];
let activeCat = 'all';

const statusBar = document.getElementById('status-bar');
const countEl = document.getElementById('count');
const listEl = document.getElementById('event-list');

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[m]));
}

function render() {
  const filtered = activeCat === 'all'
    ? allEvents
    : allEvents.filter((e) => e.kategori === activeCat);

  countEl.textContent = String(filtered.length);
  clusterGroup.clearLayers();
  listEl.innerHTML = '';

  const frag = document.createDocumentFragment();

  for (const ev of filtered) {
    const color = COLORS[ev.kategori] || COLORS.other;
    const marker = L.circleMarker([ev.lat, ev.lng], {
      radius: 8,
      color,
      fillColor: color,
      fillOpacity: 0.85,
      weight: 2,
    });

    const popupHtml = `
      <div style="min-width:190px">
        <strong>${escapeHtml(ev.judul)}</strong><br/>
        <span>${escapeHtml(ev.lokasi)}</span><br/>
        <small>${escapeHtml(ev.detail)}</small><br/>
        <small>${escapeHtml(ev.waktu)} · <em>${escapeHtml(ev.sumber)}</em></small>
        ${ev.shakemap ? `<br/><img src="${escapeHtml(ev.shakemap)}" alt="Lampiran" style="width:100%;margin-top:6px;border-radius:6px;" />` : ''}
      </div>
    `;
    marker.bindPopup(popupHtml);
    clusterGroup.addLayer(marker);

    const li = document.createElement('li');
    li.className = 'event-item';
    li.innerHTML = `
      <strong>${escapeHtml(ev.judul)}</strong>
      <small>${escapeHtml(ev.lokasi)}</small>
      <small>${escapeHtml(ev.sumber)} · ${escapeHtml(ev.waktu)}</small>
    `;
    li.addEventListener('click', () => {
      map.setView([ev.lat, ev.lng], 9);
      marker.openPopup();
    });
    frag.appendChild(li);
  }

  listEl.appendChild(frag);
}

async function loadData(force = false) {
  statusBar.textContent = 'Memperbarui data...';
  try {
    const endpoint = force ? `${API_URL}?t=${Date.now()}` : API_URL;
    const res = await fetch(endpoint);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    allEvents = Array.isArray(data.events) ? data.events : [];
    const timeLabel = data.updatedAt ? new Date(data.updatedAt).toLocaleTimeString('id-ID') : '-';
    statusBar.textContent = `Update ${timeLabel} · BMKG: ${data.sources?.bmkg ?? '-'} · PB: ${data.sources?.petabencana ?? '-'}`;
    render();
  } catch (err) {
    statusBar.textContent = `Gagal memuat (${err.message}). Menampilkan cache bila ada.`;
  }
}

document.querySelectorAll('#filters .chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#filters .chip').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeCat = btn.dataset.cat;
    render();
  });
});

document.getElementById('btn-refresh').addEventListener('click', () => loadData(true));

let deferredPrompt = null;
const installBtn = document.getElementById('btn-install');
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.hidden = false;
});
installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.hidden = true;
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js'));
}

loadData(false);
