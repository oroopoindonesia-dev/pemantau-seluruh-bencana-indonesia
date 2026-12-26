const CACHE_TTL_SEC = 300;

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });
    }

    if (url.pathname !== '/api/bencana') {
      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }

    const cache = caches.default;
    const cacheKey = new Request(url.toString(), request);
    const cached = await cache.match(cacheKey);
    if (cached) return cached;

    const events = [];
    const sources = { bmkg: 'ok', petabencana: 'ok' };

    try {
      const [latestRes, m5Res] = await Promise.all([
        fetch('https://www.bmkg.go.id/publik/gempa', { cf: { cacheTtl: 180 } }),
        fetch('https://www.bmkg.go.id/publik/gempa/m5', { cf: { cacheTtl: 300 } }),
      ]);

      if (latestRes.ok) {
        const latestJson = await latestRes.json();
        const g = latestJson?.Infogempa?.gempa;
        if (g?.Coordinates) {
          const [lat, lng] = g.Coordinates.split(',').map(toNum);
          if (lat !== null && lng !== null) {
            events.push({
              id: `bmkg-latest-${g.DateTime || g.Jam}`,
              kategori: 'gempa',
              judul: `Gempa M ${g.Magnitude} (Terbaru)`,
              lokasi: g.Wilayah || 'Indonesia',
              waktu: `${g.Tanggal || ''} ${g.Jam || ''}`.trim(),
              detail: `Kedalaman ${g.Kedalaman || '-'} · ${g.Potensi || ''}`,
              shakemap: g.Shakemap ? `https://cdn.bmkg.go.id/${g.Shakemap}` : null,
              lat,
              lng,
              sumber: 'BMKG',
            });
          }
        }
      }

      if (m5Res.ok) {
        const m5Json = await m5Res.json();
        const list = m5Json?.Infogempa?.gempa;
        const arr = Array.isArray(list) ? list : list ? [list] : [];
        for (const g of arr) {
          if (!g?.Coordinates) continue;
          const [lat, lng] = g.Coordinates.split(',').map(toNum);
          if (lat === null || lng === null) continue;
          const id = `bmkg-m5-${g.DateTime || `${g.Tanggal}-${g.Jam}`}`;
          if (events.some((e) => e.id === id)) continue;
          events.push({
            id,
            kategori: 'gempa',
            judul: `Gempa M ${g.Magnitude}`,
            lokasi: g.Wilayah || 'Indonesia',
            waktu: `${g.Tanggal || ''} ${g.Jam || ''}`.trim(),
            detail: `Kedalaman ${g.Kedalaman || '-'} · ${g.Potensi || ''}`,
            shakemap: null,
            lat,
            lng,
            sumber: 'BMKG',
          });
        }
      }
    } catch {
      sources.bmkg = 'error';
    }

    try {
      const pbRes = await fetch('https://data.petabencana.id/reports?timeperiod=86400', {
        cf: { cacheTtl: 240 },
      });
      if (pbRes.ok) {
        const pbJson = await pbRes.json();
        const geometries = pbJson?.result?.objects?.output?.geometries || [];
        for (const item of geometries) {
          const coords = item?.coordinates;
          const p = item?.properties;
          if (!Array.isArray(coords) || coords.length < 2 || !p) continue;
          const lng = toNum(coords[0]);
          const lat = toNum(coords[1]);
          if (lat === null || lng === null) continue;

          const rawType = String(p.disaster_type || 'other').toLowerCase();
          const kategori = ['flood', 'wind', 'fire', 'haze', 'volcano', 'earthquake'].includes(rawType)
            ? (rawType === 'earthquake' ? 'gempa' : rawType)
            : 'other';

          events.push({
            id: `pb-${p.pkey || `${lat}-${lng}-${p.created_at}`}`,
            kategori,
            judul: `Laporan ${kategori.toUpperCase()}`,
            lokasi: p.text || p.title || 'Laporan wilayah terdampak',
            waktu: p.created_at || '',
            detail: `Status: ${p.status || 'tercatat'}`,
            shakemap: p.image_url || null,
            lat,
            lng,
            sumber: 'PetaBencana.id',
          });
        }
      }
    } catch {
      sources.petabencana = 'error';
    }

    const payload = JSON.stringify({
      updatedAt: new Date().toISOString(),
      total: events.length,
      sources,
      events,
    });

    const response = new Response(payload, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': `public, max-age=${CACHE_TTL_SEC}`,
      },
    });

    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  },
};
