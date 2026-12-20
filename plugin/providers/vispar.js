/**
 * Vispar / CCloud Native Provider for Nuvio
 * Both Vispar (TssHack/vispar) and CCloud (code3-dev/CCloud) share the same backend API.
 * Uses CCloud's direct servers with failover to Vispar's public proxy (cdnd.ehsanjs.ir/api).
 * Direct video links are hosted on Iranian peering servers (dlserver1010.info).
 */

var CCLOUD_API_KEY = '4F5A9C3D9A86FA54EACEDDD635185';
var API_ENDPOINTS = [
  { base: 'https://server-hi-speed-iran.info/api', key: CCLOUD_API_KEY },
  { base: 'https://hostinnegar.com/api', key: CCLOUD_API_KEY },
  { base: 'https://cdnd.ehsanjs.ir/api', key: '' },
];
var ACTIVE_ENDPOINT_IDX = 0;
var TMDB_BASE = 'https://api.themoviedb.org/3';
var FALLBACK_TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
var CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
var WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
var WIKIDATA_HEADERS = {
  'User-Agent': 'NuvioPlugin/2.2 (Vispar-CCloud)',
  'Api-User-Agent': 'NuvioPlugin/2.2',
};
var API_HEADERS = {
  'User-Agent': 'NuvioPlugin/2.2 (Vispar-CCloud)',
  Accept: 'application/json',
};

function getTmdbKey() {
  if (typeof TMDB_API_KEY !== 'undefined' && TMDB_API_KEY) return TMDB_API_KEY;
  return FALLBACK_TMDB_KEY;
}

var META_CACHE = {};
var SEARCH_CACHE = {};
var SEASON_CACHE = {};
var CACHE_TTL_MS = 10 * 60 * 1000;
var META_CACHE_TTL_MS = 60 * 60 * 1000;

var PERSIAN_ORDINALS = [
  ['سی و نهم', 39], ['سی و هشتم', 38], ['سی و هفتم', 37], ['سی و ششم', 36],
  ['سی و پنجم', 35], ['سی و چهارم', 34], ['سی و سوم', 33], ['سی و دوم', 32],
  ['سی و یکم', 31], ['سی ام', 30], ['سیام', 30],
  ['بیست و نهم', 29], ['بیست و هشتم', 28], ['بیست و هفتم', 27], ['بیست و ششم', 26],
  ['بیست و پنجم', 25], ['بیست و چهارم', 24], ['بیست و سوم', 23], ['بیست و دوم', 22],
  ['بیست و یکم', 21], ['بیستم', 20], ['نوزدهم', 19], ['هجدهم', 18], ['هفدهم', 17],
  ['شانزدهم', 16], ['پانزدهم', 15], ['چهاردهم', 14], ['سیزدهم', 13], ['دوازدهم', 12],
  ['یازدهم', 11], ['دهم', 10], ['نهم', 9], ['هشتم', 8],
  ['هفتم', 7], ['ششم', 6], ['پنجم', 5], ['چهارم', 4], ['سوم', 3], ['دوم', 2],
  ['اول', 1], ['یکم', 1],
];

function isTvQuickJsRuntime() {
  return typeof setTimeout !== 'function';
}

function timedFetch(url, options, timeoutMs) {
  var opts = options || {};
  if (typeof setTimeout !== 'function') {
    return fetch(url, opts).catch(function () { return null; });
  }
  var timer = null;
  var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  if (controller && !opts.signal) {
    opts = Object.assign({}, opts, { signal: controller.signal });
  }
  var req = fetch(url, opts).catch(function () { return null; });
  return Promise.race([
    req,
    new Promise(function (resolve) {
      timer = setTimeout(function () {
        if (controller) {
          try { controller.abort(); } catch (e) {}
        }
        resolve(null);
      }, timeoutMs || 8000);
    }),
  ]).then(function (res) {
    if (timer) clearTimeout(timer);
    return res;
  });
}

function toEnglishDigits(str) {
  return String(str || '')
    .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 1776); })
    .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 1632); });
}

function normalizeMatchText(s) {
  return toEnglishDigits(s)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeDecode(s) {
  try {
    return decodeURIComponent(String(s || ''));
  } catch (e) {
    return String(s || '');
  }
}

function escapeRegExp(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholePhrase(haystack, needle) {
  if (!haystack || !needle) return false;
  var re = new RegExp('(?:^|\\s)' + escapeRegExp(needle) + '(?:\\s|$)');
  return re.test(haystack);
}

function parseSingleOrdinalOrNum(str) {
  var clean = toEnglishDigits(str).replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();
  for (var i = 0; i < PERSIAN_ORDINALS.length; i++) {
    if (clean.indexOf(PERSIAN_ORDINALS[i][0]) !== -1) return PERSIAN_ORDINALS[i][1];
  }
  var nm = clean.match(/\b(\d{1,2})\b/);
  return nm ? parseInt(nm[1], 10) : null;
}

function parseSeasonNumbers(title) {
  var clean = toEnglishDigits(title)
    .replace(/\u200c/g, ' ')
    .replace(/\b(2160|1080|720|480|360|265|264)p?\b/gi, ' ')
    .replace(/\b4k\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Skip movie collections masquerading as season 0
  if ((/سینمایی|movies?/i.test(clean)) && !/فصل|season/i.test(clean)) {
    return [];
  }

  // Handle combined season titles such as "فصل دوم و سوم" or "فصل 2 تا 4"
  var comboMatch = clean.match(/(?:فصل|season)\s+(.+?)\s+(و|تا|-|–)\s+([^\s]+(?:\s+و\s+[^\s]+)?)/i);
  if (comboMatch) {
    var a = parseSingleOrdinalOrNum(comboMatch[1]);
    var sep = comboMatch[2];
    var b = parseSingleOrdinalOrNum(comboMatch[3]);
    if (a && b && a >= 1 && b >= 1 && a <= 60 && b <= 60) {
      if (sep === 'و') {
        return a === b ? [a] : [a, b];
      }
      var list = [];
      var lo = Math.min(a, b);
      var hi = Math.max(a, b);
      if (hi - lo <= 10) {
        for (var k = lo; k <= hi; k++) list.push(k);
        return list;
      }
    }
  }

  // Standard ordinal or numeric match
  for (var i = 0; i < PERSIAN_ORDINALS.length; i++) {
    if (clean.indexOf(PERSIAN_ORDINALS[i][0]) !== -1) return [PERSIAN_ORDINALS[i][1]];
  }
  var numMatch = clean.match(/(?:فصل|season|s)\s*0*(\d{1,2})/i) || clean.match(/\b(\d{1,2})\b/);
  if (numMatch) {
    var n = parseInt(numMatch[1], 10);
    if (n >= 1 && n <= 80) return [n];
  }
  return [];
}

function isTrailerSource(source) {
  var q = String((source && source.quality) || '').toLowerCase();
  var u = String((source && source.url) || '').toLowerCase();
  if (/تیزر|تریلر|trailer|teaser|preview/.test(q)) return true;
  if (/\/tizer\/|\/trailer\/|trailer\./.test(u)) return true;
  return false;
}

function classifyAudioType(qualityText, seasonTitle, url) {
  var urlName = safeDecode(String(url || '').split('?')[0].split('/').pop() || '');
  var combined = (String(qualityText || '') + ' ' + String(seasonTitle || '') + ' ' + urlName).toLowerCase();
  if (/دوبله|dubbed|duble|farsi\.?\s*dub|persian\.?\s*dub/.test(combined)) return 'dub';
  if (/softsub|soft\.?\s*sub|سافت/.test(combined)) return 'soft';
  if (/زیرنویس|hardsub|hard\.?\s*sub|subbed|farsi\.?\s*sub|sub\.?fa/.test(combined)) return 'sub';
  return 'orig';
}

function getAudioLabel(audioType) {
  if (audioType === 'dub') return 'دوبله فارسی';
  if (audioType === 'soft') return 'زیرنویس فارسی';
  if (audioType === 'sub') return 'زیرنویس چسبیده';
  return 'نسخه اصلی';
}

function getAudioRank(audioType) {
  if (audioType === 'dub') return 0;
  if (audioType === 'soft') return 1;
  if (audioType === 'sub') return 2;
  return 3;
}

function detectQualityTag(qualityText, seasonTitle, url) {
  var urlPart = safeDecode(String(url || '').split('?')[0]);
  var uLower = urlPart.toLowerCase();
  if (/2160p|4k|uhd/.test(uLower)) return '2160p';
  if (/1080p/.test(uLower)) return '1080p';
  if (/720p/.test(uLower)) return '720p';
  if (/480p/.test(uLower)) return '480p';
  if (/360p/.test(uLower)) return '360p';

  var meta = toEnglishDigits(String(qualityText || '') + ' ' + String(seasonTitle || '')).toLowerCase();
  if (/2160|4k|uhd/.test(meta)) return '2160p';
  if (/1080/.test(meta)) return '1080p';
  if (/720/.test(meta)) return '720p';
  if (/480/.test(meta)) return '480p';
  if (/360/.test(meta)) return '360p';
  return 'HD';
}

function detectCodecTags(qualityText, url) {
  var urlPart = safeDecode(String(url || '').split('?')[0]);
  var combined = String(qualityText || '') + ' ' + urlPart;
  var tags = [];
  if (/x265|hevc/i.test(combined)) tags.push('x265');
  else if (/x264/i.test(combined)) tags.push('x264');
  if (/10bit/i.test(combined)) tags.push('10bit');

  if (/bluray/i.test(urlPart)) tags.push('BluRay');
  else if (/web-?dl/i.test(urlPart)) tags.push('WEB-DL');
  else if (/webrip/i.test(urlPart)) tags.push('WEBRip');
  else if (/hdrip/i.test(urlPart)) tags.push('HDRip');
  else if (/hdtv/i.test(urlPart)) tags.push('HDTV');
  return tags.join(' ');
}

function parseQualitySize(qualityText) {
  var clean = toEnglishDigits(qualityText || '');
  var gb = clean.match(/(\d+(?:\.\d+)?)\s*(?:گیگابایت|گیگ|gb)/i);
  if (gb && parseFloat(gb[1]) > 0) return gb[1] + ' GB';
  var mb = clean.match(/(\d+(?:\.\d+)?)\s*(?:مگابایت|مگ|mb)/i);
  if (mb && parseFloat(mb[1]) > 0) return mb[1] + ' MB';
  return '';
}

function getExt(url) {
  var m = String(url || '').split('?')[0].match(/\.(mkv|mp4|avi|webm|m3u8)$/i);
  return m ? m[1].toUpperCase() : 'MKV';
}

function scorePoster(poster, targetTitles, year, isTv) {
  if (!poster || !poster.id) return -100;
  var pType = poster.type;
  if (isTv && pType !== 'serie') return -100;
  if (!isTv && pType !== 'movie') return -100;

  var pNorm = normalizeMatchText(poster.title || '');
  if (!pNorm) return -100;
  var pYear = parseInt(poster.year, 10) || 0;

  var best = -100;
  for (var i = 0; i < targetTitles.length; i++) {
    var tNorm = normalizeMatchText(targetTitles[i]);
    if (!tNorm) continue;

    var score = 0;
    if (pNorm === tNorm) {
      score += 35;
    } else if (containsWholePhrase(pNorm, tNorm)) {
      score += 18;
      // Slightly prefer tighter matches so "Ben 10" beats "Ben 10 Ultimate Alien"
      var extraWords = pNorm.split(' ').length - tNorm.split(' ').length;
      if (extraWords > 0) score -= Math.min(extraWords * 2, 8);
    } else if (containsWholePhrase(tNorm, pNorm)) {
      score += 12;
    }

    var words = tNorm.split(' ').filter(function (w) {
      return w.length >= 2 || /\d/.test(w) || tNorm.split(' ').length <= 3;
    });
    var matched = 0;
    for (var j = 0; j < words.length; j++) {
      if (containsWholePhrase(pNorm, words[j])) {
        score += 3;
        matched++;
      }
    }
    if (words.length > 0 && matched === words.length) score += 6;

    if (year && pYear) {
      var diff = Math.abs(parseInt(year, 10) - pYear);
      if (diff === 0) score += 14;
      else if (diff === 1) score += 4;
      else if (diff === 2) score -= 6;
      else score -= 14;
    }

    if (score > best) best = score;
  }
  return best;
}

function parseUrlSeasonEpisode(url) {
  var clean = safeDecode(String(url || '').split('?')[0]);
  var m = clean.match(/(?:^|[^a-z0-9])S0*(\d{1,2})[.\s_-]?E0*(\d{1,3})(?:\s*[-–]\s*E?0*(\d{1,3})|E0*(\d{1,3}))?(?:[^0-9]|$)/i);
  if (!m) return null;
  var s = parseInt(m[1], 10);
  var start = parseInt(m[2], 10);
  var endRaw = m[3] || m[4];
  var end = endRaw ? parseInt(endRaw, 10) : start;
  if (end < start || end - start > 10) end = start;
  return { season: s, epStart: start, epEnd: end };
}

function matchesEpisodeTitle(epTitle, targetEpisode) {
  var clean = toEnglishDigits(epTitle || '').trim();
  if (!clean) return false;

  // Comma-separated list like "1,2,3"
  if (/^\d+(?:\s*,\s*\d+)+$/.test(clean)) {
    var parts = clean.split(',');
    for (var i = 0; i < parts.length; i++) {
      if (parseInt(parts[i], 10) === targetEpisode) return true;
    }
    return false;
  }

  // Range like "30-33" or "قسمت 1 تا 3"
  var range = clean.match(/(?:قسمت|episode|ep|e)?\s*0*(\d{1,3})\s*(?:[-–]|تا)\s*0*(\d{1,3})/i);
  if (range) {
    var a = parseInt(range[1], 10);
    var b = parseInt(range[2], 10);
    if (b >= a && b - a <= 10 && targetEpisode >= a && targetEpisode <= b) return true;
  }

  var single = clean.match(/^(?:قسمت|episode|ep|e)?\s*0*(\d{1,3})\b/i);
  if (single) {
    return parseInt(single[1], 10) === targetEpisode;
  }
  return false;
}

async function resolveFromWikidata(tmdbId, isTv) {
  try {
    var prop = isTv ? 'P4983' : 'P4947';
    var sUrl = WIKIDATA_API + '?action=query&list=search&srsearch=haswbstatement:' + prop + '=' + encodeURIComponent(tmdbId) + '&format=json&origin=*';
    var sRes = await timedFetch(sUrl, { headers: WIKIDATA_HEADERS }, 6000);
    if (!sRes || !sRes.ok) return null;
    var sData = await sRes.json();
    var qid = sData && sData.query && sData.query.search && sData.query.search[0] && sData.query.search[0].title;
    if (!qid) return null;

    var eUrl = WIKIDATA_API + '?action=wbgetentities&ids=' + encodeURIComponent(qid) + '&props=labels|claims&languages=en&format=json&origin=*';
    var eRes = await timedFetch(eUrl, { headers: WIKIDATA_HEADERS }, 6000);
    if (!eRes || !eRes.ok) return null;
    var eData = await eRes.json();
    var ent = eData && eData.entities && eData.entities[qid];
    var title = ent && ent.labels && ent.labels.en && ent.labels.en.value;
    if (!title) return null;

    var dateRaw =
      (ent.claims && ent.claims.P577 && ent.claims.P577[0] && ent.claims.P577[0].mainsnak && ent.claims.P577[0].mainsnak.datavalue && ent.claims.P577[0].mainsnak.datavalue.value && ent.claims.P577[0].mainsnak.datavalue.value.time) ||
      (ent.claims && ent.claims.P580 && ent.claims.P580[0] && ent.claims.P580[0].mainsnak && ent.claims.P580[0].mainsnak.datavalue && ent.claims.P580[0].mainsnak.datavalue.value && ent.claims.P580[0].mainsnak.datavalue.value.time) || '';
    var yMatch = String(dateRaw).match(/\d{4}/);
    return { titles: [title], year: yMatch ? yMatch[0] : '' };
  } catch (e) {
    return null;
  }
}

async function resolveMeta(tmdbOrImdbId, mediaType) {
  var idStr = String(tmdbOrImdbId || '').trim();
  var isTv = mediaType === 'tv' || mediaType === 'series';
  var cacheKey = (isTv ? 'tv:' : 'movie:') + idStr;

  var cached = META_CACHE[cacheKey];
  if (cached && (Date.now() - cached.ts) < META_CACHE_TTL_MS) {
    return cached.data;
  }

  if (idStr.indexOf('tt') === 0) {
    try {
      var cmType = isTv ? 'series' : 'movie';
      var cmRes = await timedFetch(CINEMETA_BASE + '/meta/' + cmType + '/' + encodeURIComponent(idStr) + '.json', {}, 5000);
      if (cmRes && cmRes.ok) {
        var cmData = await cmRes.json();
        var meta = cmData && cmData.meta;
        if (meta && meta.name) {
          var cmYear = meta.releaseInfo ? String(meta.releaseInfo).split('–')[0].split('-')[0] : '';
          var cmResult = { titles: [meta.name], year: cmYear };
          META_CACHE[cacheKey] = { ts: Date.now(), data: cmResult };
          return cmResult;
        }
      }
    } catch (e) {}
  }

  var tType = isTv ? 'tv' : 'movie';
  var tmdbUrl = TMDB_BASE + '/' + tType + '/' + encodeURIComponent(idStr) + '?api_key=' + getTmdbKey();

  function fetchTmdbMeta() {
    return timedFetch(tmdbUrl, {}, 8000)
      .then(function (res) { return (res && res.ok) ? res.json() : null; })
      .then(function (d) {
        if (!d || (!d.title && !d.name)) return null;
        var titles = [];
        if (d.title) titles.push(d.title);
        if (d.name) titles.push(d.name);
        if (d.original_title && /^[A-Za-z0-9\s:.'’!&+\-–—/]+$/.test(d.original_title) && titles.indexOf(d.original_title) === -1) {
          titles.push(d.original_title);
        }
        if (d.original_name && /^[A-Za-z0-9\s:.'’!&+\-–—/]+$/.test(d.original_name) && titles.indexOf(d.original_name) === -1) {
          titles.push(d.original_name);
        }
        var dateStr = d.release_date || d.first_air_date || '';
        var year = dateStr ? dateStr.split('-')[0] : '';
        return titles.length ? { titles: titles, year: year } : null;
      })
      .catch(function () { return null; });
  }

  var result = null;
  if (isTvQuickJsRuntime()) {
    result = await resolveFromWikidata(idStr, isTv);
    if (!result || !result.titles || result.titles.length === 0) {
      result = await fetchTmdbMeta();
    }
  } else {
    var fromTmdb = fetchTmdbMeta();
    var fromWikidata = resolveFromWikidata(idStr, isTv);
    result = await new Promise(function (resolve) {
      var settled = false;
      var pending = 2;
      function done(val) {
        pending--;
        if (!settled && val && val.titles && val.titles.length > 0) {
          settled = true;
          resolve(val);
        } else if (!settled && pending <= 0) {
          resolve(null);
        }
      }
      fromTmdb.then(done);
      fromWikidata.then(done);
    });
  }

  if (result && result.titles && result.titles.length > 0) {
    META_CACHE[cacheKey] = { ts: Date.now(), data: result };
  }
  return result;
}

async function fetchApiJson(segments, timeoutMs) {
  var pathParts = [];
  for (var pi = 0; pi < segments.length; pi++) {
    pathParts.push(encodeURIComponent(String(segments[pi])));
  }
  var total = API_ENDPOINTS.length;
  for (var attempt = 0; attempt < total; attempt++) {
    var idx = (ACTIVE_ENDPOINT_IDX + attempt) % total;
    var ep = API_ENDPOINTS[idx];
    var url = ep.base + '/' + pathParts.join('/') + (ep.key ? '/' + encodeURIComponent(ep.key) : '') + '/';
    var res = await timedFetch(url, { headers: API_HEADERS }, timeoutMs || 7000);
    if (!res || !res.ok) continue;
    try {
      var data = await res.json();
      if (data) {
        ACTIVE_ENDPOINT_IDX = idx;
        return data;
      }
    } catch (e) {}
  }
  return null;
}

async function searchVispar(query) {
  var q = String(query || '').trim();
  if (!q) return [];
  var key = q.toLowerCase();
  var cached = SEARCH_CACHE[key];
  if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
    return cached.data;
  }

  var data = await fetchApiJson(['search', q], 7000);
  if (!data) return [];
  var posters = Array.isArray(data) ? data : (Array.isArray(data.posters) ? data.posters : []);
  SEARCH_CACHE[key] = { ts: Date.now(), data: posters };
  return posters;
}

async function fetchSeasons(seriesId) {
  var key = String(seriesId);
  var cached = SEASON_CACHE[key];
  if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
    return cached.data;
  }

  var data = await fetchApiJson(['season', 'by', 'serie', key], 9000);
  if (!data) return [];
  var seasons = Array.isArray(data) ? data : [];
  SEASON_CACHE[key] = { ts: Date.now(), data: seasons };
  return seasons;
}

function buildStreamRecord(source, seasonTitle) {
  if (!source || !source.url) return null;
  if (isTrailerSource(source)) return null;
  var url = String(source.url).trim();
  if (!/^https?:\/\//i.test(url)) return null;

  var qRaw = String(source.quality || '');
  var audioType = classifyAudioType(qRaw, seasonTitle, url);
  var audioLabel = getAudioLabel(audioType);
  var qTag = detectQualityTag(qRaw, seasonTitle, url);
  var codec = detectCodecTags(qRaw, url);
  var sizeStr = parseQualitySize(qRaw);
  var ext = getExt(url);

  var parts = [qTag];
  if (codec) parts.push(codec);
  if (sizeStr) parts.push(sizeStr);
  parts.push(ext);
  var techLine = parts.join(' • ');
  var displayName = audioLabel + ' (CC/VP)  |  \u200E' + techLine;

  var QUALITY_RANK = { '2160p': 5, '1080p': 4, '720p': 3, '480p': 2, '360p': 1, HD: 0 };
  return {
    url: url,
    _aRank: getAudioRank(audioType),
    _qRank: QUALITY_RANK[qTag] !== undefined ? QUALITY_RANK[qTag] : 0,
    _extRank: ext === 'MKV' ? 1 : 0,
    stream: {
      name: displayName,
      title: techLine,
      description: techLine,
      url: url,
      quality: qTag,
      size: sizeStr || undefined,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
      provider: 'vispar',
    },
  };
}

async function getStreams(tmdbId, mediaType, season, episode) {
  try {
    var meta = await resolveMeta(tmdbId, mediaType);
    if (!meta || !meta.titles || !meta.titles.length) return [];

    var isTv = mediaType === 'tv' || mediaType === 'series';
    var seenIds = {};
    var candidates = [];

    for (var ti = 0; ti < Math.min(meta.titles.length, 2); ti++) {
      var list = await searchVispar(meta.titles[ti]);
      for (var pi = 0; pi < list.length; pi++) {
        var p = list[pi];
        if (!p || !p.id || seenIds[p.id]) continue;
        seenIds[p.id] = true;
        var sc = scorePoster(p, meta.titles, meta.year, isTv);
        if (sc >= 15) {
          candidates.push({ poster: p, score: sc });
        }
      }
      if (candidates.length > 0 && candidates[0].score >= 30) break;
    }

    if (!candidates.length) return [];
    candidates.sort(function (a, b) { return b.score - a.score; });

    var topPoster = candidates[0].poster;
    var records = [];
    var seenUrls = {};

    function addRecord(source, seasonTitle) {
      var rec = buildStreamRecord(source, seasonTitle);
      if (!rec) return;
      var normUrl = rec.url.replace(/\/+$/, '');
      if (seenUrls[normUrl]) return;
      seenUrls[normUrl] = true;
      records.push(rec);
    }

    if (!isTv) {
      var srcs = Array.isArray(topPoster.sources) ? topPoster.sources : [];
      for (var si = 0; si < srcs.length; si++) {
        addRecord(srcs[si], '');
      }
    } else {
      var targetSeason = season !== undefined && season !== null ? parseInt(season, 10) : 1;
      var targetEpisode = episode !== undefined && episode !== null ? parseInt(episode, 10) : 1;
      var seasons = await fetchSeasons(topPoster.id);

      for (var idx = 0; idx < seasons.length; idx++) {
        var sObj = seasons[idx];
        var sTitle = String((sObj && sObj.title) || '');
        var sNums = parseSeasonNumbers(sTitle);
        var eps = Array.isArray(sObj && sObj.episodes) ? sObj.episodes : [];
        var inSeason = sNums.indexOf(targetSeason) !== -1;

        for (var ei = 0; ei < eps.length; ei++) {
          var ep = eps[ei];
          var epSources = Array.isArray(ep && ep.sources) ? ep.sources : [];
          for (var esi = 0; esi < epSources.length; esi++) {
            var src = epSources[esi];
            if (!src || !src.url) continue;
            var urlSE = parseUrlSeasonEpisode(src.url);
            var matched = false;
            if (urlSE) {
              if (urlSE.season === targetSeason && targetEpisode >= urlSE.epStart && targetEpisode <= urlSE.epEnd) {
                matched = true;
              }
            } else if (inSeason && sNums.length === 1 && matchesEpisodeTitle(ep.title, targetEpisode)) {
              matched = true;
            }
            if (matched) {
              addRecord(src, sTitle);
            }
          }
        }
      }
    }

    records.sort(function (a, b) {
      if (a._aRank !== b._aRank) return a._aRank - b._aRank;
      if (a._qRank !== b._qRank) return b._qRank - a._qRank;
      return b._extRank - a._extRank;
    });

    return records.map(function (r) { return r.stream; });
  } catch (err) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('[Vispar] Error:', err && err.message ? err.message : err);
    }
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    getStreams: getStreams,
    parseSeasonNumbers: parseSeasonNumbers,
    parseUrlSeasonEpisode: parseUrlSeasonEpisode,
    matchesEpisodeTitle: matchesEpisodeTitle,
    scorePoster: scorePoster,
  };
}
if (typeof globalThis !== 'undefined') {
  globalThis.getStreams = getStreams;
}
if (typeof global !== 'undefined') {
  global.getStreams = getStreams;
}
if (typeof self !== 'undefined') {
  self.getStreams = getStreams;
}
