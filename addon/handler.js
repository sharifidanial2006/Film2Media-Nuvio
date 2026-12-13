import {
  CINEMETA_BASE,
  DEFAULT_F2M_BASE,
  DEFAULT_TMDB_KEY,
  F2M_HEADERS,
  TMDB_BASE,
  decodeHtml,
  extractEnglishTitleAndYear,
  normalizeMatchText,
  scrapeFilm2MediaByPostId,
  scrapeFilm2MediaStreams,
} from '../src/film2media.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
};

const CACHE = new Map();
const MAX_CACHE_ENTRIES = 250;

function cacheGet(key) {
  const entry = CACHE.get(key);
  if (!entry) return null;
  if (Date.now() > entry.exp) {
    CACHE.delete(key);
    return null;
  }
  return entry.val;
}

function cacheSet(key, val, ttlMs) {
  if (CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = CACHE.keys().next().value;
    if (firstKey) CACHE.delete(firstKey);
  }
  CACHE.set(key, { val, exp: Date.now() + ttlMs });
}

function jsonResponse(data, status = 200, maxAgeSec = 300) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAgeSec}`,
    },
  });
}

export function getManifest() {
  return {
    id: 'com.film2media.nuvio',
    version: '1.0.0',
    name: 'Film2Media',
    description:
      'لینک‌های مستقیم فیلم و سریال از سایت Film2Media (دوبله فارسی، زیرنویس چسبیده و نسخه اصلی)',
    types: ['movie', 'series'],
    resources: [
      'catalog',
      { name: 'meta', types: ['movie', 'series'], idPrefixes: ['f2m:'] },
      { name: 'stream', types: ['movie', 'series'], idPrefixes: ['tt', 'tmdb:', 'f2m:'] },
    ],
    catalogs: [
      {
        type: 'movie',
        id: 'f2m-movies',
        name: 'Film2Media • جدیدترین فیلم‌ها',
        extra: [{ name: 'search' }, { name: 'skip' }],
      },
      {
        type: 'series',
        id: 'f2m-series',
        name: 'Film2Media • جدیدترین سریال‌ها',
        extra: [{ name: 'search' }, { name: 'skip' }],
      },
    ],
    idPrefixes: ['tt', 'tmdb:', 'f2m:'],
    behaviorHints: {
      adult: false,
      p2p: false,
    },
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveFromImdb(imdbId, type, tmdbKey) {
  const cKey = `imdb:${type}:${imdbId}`;
  const cached = cacheGet(cKey);
  if (cached) return cached;

  const cmType = type === 'series' ? 'series' : 'movie';

  const fromTmdbFind = (async () => {
    const findRes = await fetchWithTimeout(
      `${TMDB_BASE}/find/${encodeURIComponent(imdbId)}?api_key=${tmdbKey}&external_source=imdb_id`,
      {},
      6000
    );
    if (!findRes || !findRes.ok) return null;
    const fd = await findRes.json();
    const item =
      (type === 'series' ? fd.tv_results?.[0] : fd.movie_results?.[0]) ||
      fd.movie_results?.[0] ||
      fd.tv_results?.[0];
    if (!item) return null;
    const titles = [item.title || item.name, item.original_title || item.original_name].filter(Boolean);
    const year = (item.release_date || item.first_air_date || '').split('-')[0] || '';
    return titles.length ? { titles, year } : null;
  })().catch(() => null);

  const fromCinemeta = (async () => {
    const cmRes = await fetchWithTimeout(`${CINEMETA_BASE}/meta/${cmType}/${encodeURIComponent(imdbId)}.json`, {}, 8000);
    if (!cmRes || !cmRes.ok) return null;
    const d = await cmRes.json();
    if (!d?.meta?.name) return null;
    const year = d.meta.releaseInfo ? String(d.meta.releaseInfo).split('–')[0].split('-')[0] : '';
    return { titles: [d.meta.name], year };
  })().catch(() => null);

  const fast = await Promise.any([
    fromTmdbFind.then((v) => (v ? v : Promise.reject())),
    fromCinemeta.then((v) => (v ? v : Promise.reject())),
  ]).catch(() => null);

  if (fast) {
    cacheSet(cKey, fast, 3600_000);
    return fast;
  }

  return { titles: [], year: '' };
}

async function resolveFromTmdb(tmdbId, type, tmdbKey) {
  const cKey = `tmdb:${type}:${tmdbId}`;
  const cached = cacheGet(cKey);
  if (cached) return cached;

  const tType = type === 'series' ? 'tv' : 'movie';
  const res = await fetchWithTimeout(
    `${TMDB_BASE}/${tType}/${encodeURIComponent(tmdbId)}?api_key=${tmdbKey}&append_to_response=alternative_titles`
  );
  if (!res || !res.ok) return { titles: [], year: '' };

  try {
    const d = await res.json();
    const titles = [];
    for (const candidate of [d.title, d.name, d.original_title, d.original_name]) {
      if (candidate && !titles.includes(candidate)) titles.push(candidate);
    }
    const alt = d.alternative_titles?.titles || d.alternative_titles?.results || [];
    for (const a of alt) {
      if (a.title && !titles.includes(a.title)) titles.push(a.title);
    }
    const year = (d.release_date || d.first_air_date || '').split('-')[0] || '';
    const val = { titles, year };
    cacheSet(cKey, val, 3600_000);
    return val;
  } catch {
    return { titles: [], year: '' };
  }
}

async function lookupCinemetaMatch(type, enTitle, year) {
  if (!enTitle) return null;
  const cmType = type === 'series' ? 'series' : 'movie';
  const cKey = `cm_match:${cmType}:${enTitle}:${year}`;
  const cached = cacheGet(cKey);
  if (cached !== null) return cached || null;

  const res = await fetchWithTimeout(
    `${CINEMETA_BASE}/catalog/${cmType}/top/search=${encodeURIComponent(enTitle)}.json`,
    {},
    2800
  );
  if (!res || !res.ok) {
    cacheSet(cKey, false, 600_000);
    return null;
  }
  try {
    const data = await res.json();
    const metas = Array.isArray(data?.metas) ? data.metas : [];
    const targetNorm = normalizeMatchText(enTitle);
    let best = null;
    for (const m of metas.slice(0, 6)) {
      const mNorm = normalizeMatchText(m.name || '');
      const mYear = m.releaseInfo ? String(m.releaseInfo).split('–')[0].split('-')[0] : '';
      const exactTitle = mNorm === targetNorm || mNorm.includes(targetNorm) || targetNorm.includes(mNorm);
      const yearOk = !year || !mYear || Math.abs(parseInt(year, 10) - parseInt(mYear, 10)) <= 1;
      if (exactTitle && yearOk) {
        best = m;
        break;
      }
    }
    cacheSet(cKey, best || false, 1800_000);
    return best;
  } catch {
    return null;
  }
}

async function handleCatalog(type, catalogId, extraStr, baseUrl) {
  const params = {};
  if (extraStr) {
    for (const part of extraStr.split('&')) {
      const eq = part.indexOf('=');
      if (eq > 0) {
        params[decodeURIComponent(part.slice(0, eq))] = decodeURIComponent(part.slice(eq + 1));
      }
    }
  }

  const skip = parseInt(params.skip || '0', 10) || 0;
  const search = (params.search || '').trim();
  const perPage = 12;
  const page = Math.floor(skip / perPage) + 1;
  const ep = type === 'series' ? 'series' : 'posts';

  const cKey = `cat:${ep}:${page}:${search}`;
  const cached = cacheGet(cKey);
  if (cached) return cached;

  let url = `${baseUrl}/wp-json/wp/v2/${ep}?_embed=1&per_page=${perPage}&page=${page}`;
  if (search) url += `&search=${encodeURIComponent(search)}`;

  const res = await fetchWithTimeout(url, { headers: F2M_HEADERS }, 8000);
  if (!res || !res.ok) return { metas: [] };

  let posts = [];
  try {
    posts = await res.json();
  } catch {
    return { metas: [] };
  }
  if (!Array.isArray(posts)) return { metas: [] };

  // Process Cinemeta enrichment in small batches of 4 to avoid saturating connections
  const metas = [];
  for (let i = 0; i < posts.length; i += 4) {
    const batch = posts.slice(i, i + 4);
    const resolved = await Promise.all(
      batch.map(async (p) => {
        const rawTitle = decodeHtml(p.title?.rendered || '');
        const { enTitle, year } = extractEnglishTitleAndYear(rawTitle, p.slug || '');
        const thumb = p._embedded?.['wp:featuredmedia']?.[0]?.source_url || '';
        const cm = await lookupCinemetaMatch(type, enTitle, year);

        return {
          id: cm?.id || `f2m:${p.id}`,
          type: type === 'series' ? 'series' : 'movie',
          name: cm?.name || enTitle || rawTitle,
          poster: cm?.poster || thumb || undefined,
          background: cm?.background || thumb || undefined,
          releaseInfo: cm?.releaseInfo || year || undefined,
          description: cm?.description || rawTitle,
        };
      })
    );
    metas.push(...resolved);
  }

  const payload = { metas };
  cacheSet(cKey, payload, 600_000);
  return payload;
}

async function handleMeta(type, id, baseUrl) {
  if (!id.startsWith('f2m:')) return { meta: null };
  const postId = id.slice(4);
  const cKey = `meta:${type}:${postId}`;
  const cached = cacheGet(cKey);
  if (cached) return cached;

  const data = await scrapeFilm2MediaByPostId(postId, type, null, null, baseUrl);
  if (!data.post) return { meta: null };

  const rawTitle = decodeHtml(data.post.title?.rendered || '');
  const { enTitle, year } = extractEnglishTitleAndYear(rawTitle, data.post.slug || '');

  const videos = [];
  if (type === 'series' && data.parsed) {
    const seenEp = new Set();
    const seasons = data.parsed.seasons || [];
    seasons.forEach((sObj, sIdx) => {
      const seasonNum = sObj.seasonNumber || sIdx + 1;
      for (const box of sObj.boxes || []) {
        for (const item of box.items || []) {
          for (const ep of item.episodes || []) {
            const m = ep.url.match(/[.\s_/-]S(\d{1,2})E(\d{1,3})(?:[.\s_-]|$)/i);
            const s = m ? parseInt(m[1], 10) : seasonNum;
            const e = m ? parseInt(m[2], 10) : parseInt(ep.label.match(/\d+/)?.[0] || '0', 10);
            if (!e) continue;
            const key = `${s}:${e}`;
            if (seenEp.has(key)) continue;
            seenEp.add(key);
            videos.push({
              id: `f2m:${postId}:${s}:${e}`,
              title: `قسمت ${e}`,
              season: s,
              episode: e,
            });
          }
        }
      }
    });
    videos.sort((a, b) => (a.season - b.season) || (a.episode - b.episode));
  }

  const payload = {
    meta: {
      id,
      type: type === 'series' ? 'series' : 'movie',
      name: enTitle || rawTitle,
      releaseInfo: year || undefined,
      description: rawTitle,
      ...(videos.length ? { videos } : {}),
    },
  };
  cacheSet(cKey, payload, 900_000);
  return payload;
}

function toStremioStream(s) {
  const details = [
    s.quality || s.qualityTag,
    `انکودر: ${s.encoder || 'نامشخص'}`,
  ].join(' | ');
  const subline = [s.codec, s.ext, s.boxTitle].filter(Boolean).join(' • ');
  const description = `${details}\n${subline}`;

  return {
    name: `Film2Media\n${s.qualityTag} • ${s.boxLabel}`,
    title: description,
    description,
    url: s.url,
    behaviorHints: {
      notWebReady: true,
      bingeGroup: `f2m-${s.boxType}-${s.qualityTag}`,
      filename: s.filename,
    },
  };
}

export async function handleStream(type, rawId, options = {}) {
  const baseUrl = options.f2mBase || DEFAULT_F2M_BASE;
  const tmdbKey = options.tmdbKey || DEFAULT_TMDB_KEY;
  const id = decodeURIComponent(rawId);

  const cKey = `stream:${type}:${id}`;
  const cached = cacheGet(cKey);
  if (cached) return cached;

  let scraped = { found: false, streams: [] };

  if (id.startsWith('f2m:')) {
    const parts = id.split(':');
    const postId = parts[1];
    const season = parts[2] ? parseInt(parts[2], 10) : null;
    const episode = parts[3] ? parseInt(parts[3], 10) : null;
    scraped = await scrapeFilm2MediaByPostId(postId, type, season, episode, baseUrl);
  } else if (id.startsWith('tmdb:')) {
    const parts = id.split(':');
    const tmdbId = parts[1];
    const season = parts[2] ? parseInt(parts[2], 10) : null;
    const episode = parts[3] ? parseInt(parts[3], 10) : null;
    const meta = await resolveFromTmdb(tmdbId, type, tmdbKey);
    if (meta.titles.length) {
      scraped = await scrapeFilm2MediaStreams({
        titles: meta.titles,
        year: meta.year,
        mediaType: type,
        season,
        episode,
        baseUrl,
      });
    }
  } else {
    const parts = id.split(':');
    const imdbId = parts[0];
    const season = parts[1] ? parseInt(parts[1], 10) : null;
    const episode = parts[2] ? parseInt(parts[2], 10) : null;
    const meta = await resolveFromImdb(imdbId, type, tmdbKey);
    if (meta.titles.length) {
      scraped = await scrapeFilm2MediaStreams({
        titles: meta.titles,
        year: meta.year,
        mediaType: type,
        season,
        episode,
        baseUrl,
      });
    }
  }

  const payload = {
    streams: (scraped.streams || []).map(toStremioStream),
  };

  if (payload.streams.length > 0) {
    cacheSet(cKey, payload, 900_000);
  }
  return payload;
}

export async function handleAddonRequest(request, options = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const path = url.pathname;
  const baseUrl = options.f2mBase || DEFAULT_F2M_BASE;

  if (path === '/manifest.json') {
    return jsonResponse(getManifest(), 200, 3600);
  }

  const streamMatch = path.match(/^\/stream\/(movie|series)\/(.+)\.json$/);
  if (streamMatch) {
    const data = await handleStream(streamMatch[1], streamMatch[2], options);
    return jsonResponse(data, 200, 300);
  }

  const catalogMatch = path.match(/^\/catalog\/(movie|series)\/([^/]+?)(?:\/([^/]+))?\.json$/);
  if (catalogMatch) {
    const data = await handleCatalog(catalogMatch[1], catalogMatch[2], catalogMatch[3] || '', baseUrl);
    return jsonResponse(data, 200, 300);
  }

  const metaMatch = path.match(/^\/meta\/(movie|series)\/(.+)\.json$/);
  if (metaMatch) {
    const data = await handleMeta(metaMatch[1], decodeURIComponent(metaMatch[2]), baseUrl);
    return jsonResponse(data, 200, 600);
  }

  if (path === '/health') {
    return jsonResponse({ ok: true, service: 'film2media-nuvio' }, 200, 10);
  }

  return null;
}
