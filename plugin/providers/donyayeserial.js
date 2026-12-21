/**
 * DonyayeSerial (10_thous) Native Provider for Nuvio
 * Covers 27,803 movies & series indexed by IMDb ID (Dubbed, SoftSub, Original).
 * Note: Download servers require an Iranian IP (disable VPN when streaming).
 */

var DEFAULT_DS_DATA_BASES = [
  'https://cdn.jsdelivr.net/gh/sharifidanial2006/Film2Media-Nuvio@main/plugin/data/ds',
  'https://raw.githubusercontent.com/sharifidanial2006/Film2Media-Nuvio/main/plugin/data/ds',
];
var TMDB_BASE = 'https://api.themoviedb.org/3';
var FALLBACK_TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
var WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
var WIKIDATA_HEADERS = {
  'User-Agent': 'NuvioPlugin/1.4 (DonyayeSerial)',
  'Api-User-Agent': 'NuvioPlugin/1.4',
};
var SHARD_COUNT = 64;
var CURRENT_DL_HOST = 'farsi-servicesapi.icu';

function rewriteDownloadHost(url) {
  return String(url || '').replace(
    /^(https?:\/\/(?:dls\d*\.)?)(?:fardadkhodro-host\.top|iran-gamecenter-host\.com|film2cinemaha\.top|aparatchi-dlcenter\.top)(?=\/|$)/i,
    '$1' + CURRENT_DL_HOST
  );
}

function getTmdbKey() {
  if (typeof TMDB_API_KEY !== 'undefined' && TMDB_API_KEY) return TMDB_API_KEY;
  return FALLBACK_TMDB_KEY;
}

var UA_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
};

var IMDB_CACHE = {};
var SHARD_CACHE = {};
var FOLDER_CACHE = {};
var CACHE_TTL_MS = 10 * 60 * 1000;
var IMDB_CACHE_TTL_MS = 60 * 60 * 1000;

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
      }, timeoutMs || 6000);
    }),
  ]).then(function (res) {
    if (timer) clearTimeout(timer);
    return res;
  });
}

function getDataBases() {
  if (typeof globalThis !== 'undefined' && globalThis.__DS_DATA_BASE__) {
    return [globalThis.__DS_DATA_BASE__];
  }
  return DEFAULT_DS_DATA_BASES;
}

function getShardKey(imdbId) {
  var num = parseInt(String(imdbId || '').replace(/\D/g, ''), 10) || 0;
  var idx = num % SHARD_COUNT;
  return (idx < 10 ? '0' : '') + idx;
}

function getVersionLabel(vKey) {
  if (vKey === '2') return 'دوبله فارسی';
  if (vKey === '1') return 'زیرنویس فارسی';
  return 'نسخه اصلی';
}

function getVersionRank(vKey) {
  if (vKey === '2') return 0; // Dubbed first
  if (vKey === '1') return 1; // SoftSub second
  return 2; // NoSub third
}

function detectQualityTag(q) {
  var s = String(q || '').toLowerCase();
  if (/2160p|4k|uhd/.test(s)) return '2160p';
  if (/1080p/.test(s)) return '1080p';
  if (/720p/.test(s)) return '720p';
  if (/480p/.test(s)) return '480p';
  if (/360p/.test(s)) return '360p';
  return 'HD';
}

function formatQualityPretty(q) {
  return String(q || '')
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatBytes(bytes) {
  var b = Number(bytes) || 0;
  if (b <= 0) return '';
  if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
  return Math.round(b / 1048576) + ' MB';
}

function getExt(url) {
  var m = String(url || '').split('?')[0].match(/\.(mkv|mp4|avi|webm)$/i);
  return m ? m[1].toUpperCase() : 'MKV';
}

async function resolveImdbFromWikidata(tmdbId, isTv) {
  try {
    var prop = isTv ? 'P4983' : 'P4947';
    var sUrl = WIKIDATA_API + '?action=query&list=search&srsearch=haswbstatement:' + prop + '=' + encodeURIComponent(tmdbId) + '&format=json&origin=*';
    var sRes = await timedFetch(sUrl, { headers: WIKIDATA_HEADERS }, 6000);
    if (!sRes || !sRes.ok) return null;
    var sData = await sRes.json();
    var qid = sData && sData.query && sData.query.search && sData.query.search[0] && sData.query.search[0].title;
    if (!qid) return null;

    var eUrl = WIKIDATA_API + '?action=wbgetentities&ids=' + encodeURIComponent(qid) + '&props=claims&format=json&origin=*';
    var eRes = await timedFetch(eUrl, { headers: WIKIDATA_HEADERS }, 6000);
    if (!eRes || !eRes.ok) return null;
    var eData = await eRes.json();
    var ent = eData && eData.entities && eData.entities[qid];
    var imdb = ent && ent.claims && ent.claims.P345 && ent.claims.P345[0] && ent.claims.P345[0].mainsnak && ent.claims.P345[0].mainsnak.datavalue && ent.claims.P345[0].mainsnak.datavalue.value;
    return imdb || null;
  } catch (e) {
    return null;
  }
}

async function resolveImdbId(tmdbOrImdbId, mediaType) {
  var idStr = String(tmdbOrImdbId || '').trim();
  if (!idStr) return null;
  if (idStr.indexOf('tt') === 0) return idStr;

  var isTv = mediaType === 'tv' || mediaType === 'series';
  var tType = isTv ? 'tv' : 'movie';
  var cacheKey = tType + ':' + idStr;
  var cached = IMDB_CACHE[cacheKey];
  if (cached && (Date.now() - cached.ts) < IMDB_CACHE_TTL_MS) {
    return cached.imdb;
  }

  function fetchTmdbImdb() {
    return timedFetch(
      TMDB_BASE + '/' + tType + '/' + encodeURIComponent(idStr) + '/external_ids?api_key=' + getTmdbKey(),
      {},
      6000
    )
      .then(function (res) { return (res && res.ok) ? res.json() : null; })
      .then(function (d) { return (d && d.imdb_id) ? d.imdb_id : null; })
      .catch(function () { return null; });
  }

  var imdbId = null;
  if (isTvQuickJsRuntime()) {
    imdbId = await resolveImdbFromWikidata(idStr, isTv);
    if (!imdbId) {
      imdbId = await fetchTmdbImdb();
    }
  } else {
    var fromTmdb = fetchTmdbImdb();
    var fromWikidata = resolveImdbFromWikidata(idStr, isTv);
    imdbId = await new Promise(function (resolve) {
      var settled = false;
      var pending = 2;
      function done(val) {
        pending--;
        if (!settled && val) {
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

  if (imdbId) {
    IMDB_CACHE[cacheKey] = { ts: Date.now(), imdb: imdbId };
  }
  return imdbId;
}

async function loadShard(shardKey) {
  var cached = SHARD_CACHE[shardKey];
  if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
    return cached.data;
  }
  var bases = getDataBases();
  for (var i = 0; i < bases.length; i++) {
    var url = bases[i] + '/' + shardKey + '.json';
    try {
      var res = await timedFetch(url, {}, 7500);
      if (res && res.ok) {
        var data = await res.json();
        if (data) {
          SHARD_CACHE[shardKey] = { ts: Date.now(), data: data };
          return data;
        }
      }
    } catch (e) {}
  }
  return null;
}

function resolveHref(folderUrl, href) {
  if (!href) return '';
  if (/^https?:\/\//i.test(href)) return href;
  var base = folderUrl.endsWith('/') ? folderUrl : folderUrl + '/';
  if (href.charAt(0) === '/') {
    var originMatch = base.match(/^(https?:\/\/[^/]+)/i);
    return (originMatch ? originMatch[1] : '') + href;
  }
  return base + href.replace(/^\.\//, '');
}

function safeDecode(s) {
  try {
    return decodeURIComponent(String(s || ''));
  } catch (e) {
    return String(s || '');
  }
}

function matchesSeasonEpisode(filename, season, episode) {
  var clean = safeDecode(filename).split('?')[0];
  var s = parseInt(season, 10);
  var e = parseInt(episode, 10);

  // Support single (S01E01) and multi-episode (S01E01E03, S01E01-E03) filenames
  var multiRe = new RegExp('(?:^|[^0-9a-z])S0*' + s + 'E(\\d{1,3})(?:-?E?(\\d{1,3}))?(?:[^0-9]|$)', 'i');
  var mm = clean.match(multiRe);
  if (mm) {
    var start = parseInt(mm[1], 10);
    var end = mm[2] ? parseInt(mm[2], 10) : start;
    if (end < start || end - start > 10) end = start;
    if (e >= start && e <= end) return true;
  }

  var xRe = new RegExp('(?:^|[^0-9])' + s + 'x0*' + e + '(?:[^0-9]|$)', 'i');
  if (xRe.test(clean)) return true;

  var eOnlyRe = new RegExp('(?:^|[._\\s-])E0*' + e + '(?:[._\\s-]|$)', 'i');
  if (eOnlyRe.test(clean)) return true;

  var numOnlyRe = new RegExp('(?:^|[._\\s-/])0*' + e + '\\.(?:mkv|mp4|avi|webm)$', 'i');
  return numOnlyRe.test(clean);
}

async function fetchFolderEpisodeUrl(folderUrl, season, episode) {
  if (!folderUrl) return null;
  var normFolder = folderUrl.endsWith('/') ? folderUrl : folderUrl + '/';
  var html = null;

  var cached = FOLDER_CACHE[normFolder];
  if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
    html = cached.html;
  } else {
    try {
      var res = await timedFetch(normFolder, { headers: UA_HEADERS }, 5000);
      if (!res || !res.ok) return null;
      html = await res.text();
      if (!html || html.indexOf('لطفا از آی پی داخلی') !== -1) return null;
      FOLDER_CACHE[normFolder] = { ts: Date.now(), html: html };
    } catch (e) {
      return null;
    }
  }

  var linkRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = linkRe.exec(html)) !== null) {
    var href = m[1];
    if (!href || href === '../' || href === './') continue;
    var pathPart = href.split('?')[0];
    if (!/\.(mkv|mp4|avi|webm)$/i.test(pathPart)) continue;
    var fname = pathPart.split('/').pop() || m[2];
    if (matchesSeasonEpisode(fname, season, episode)) {
      return resolveHref(normFolder, href);
    }
  }
  return null;
}

async function getStreams(tmdbId, mediaType, season, episode) {
  try {
    var imdbId = await resolveImdbId(tmdbId, mediaType);
    if (!imdbId) return [];

    var shardKey = getShardKey(imdbId);
    var shard = await loadShard(shardKey);
    if (!shard || !shard[imdbId]) return [];

    var entry = shard[imdbId];
    var kind = entry[0];
    var linksObj = entry[1] || {};
    var QUALITY_RANK = { '2160p': 5, '1080p': 4, '720p': 3, '480p': 2, '360p': 1, HD: 0 };
    var raw = [];

    if (kind === 'm') {
      var vKeys = Object.keys(linksObj);
      for (var i = 0; i < vKeys.length; i++) {
        var vKey = vKeys[i];
        var list = linksObj[vKey] || [];
        var vLabel = getVersionLabel(vKey);
        var vRank = getVersionRank(vKey);
        for (var j = 0; j < list.length; j++) {
          var row = list[j]; // [quality, release, size, file]
          var quality = row[0] || '';
          var release = row[1] || '';
          var size = row[2] || '';
          var fileUrl = rewriteDownloadHost(row[3] || '');
          if (!fileUrl) continue;

          var qTag = detectQualityTag(quality);
          var ext = getExt(fileUrl);
          var parts = [formatQualityPretty(quality) || qTag];
          if (release) parts.push(release);
          if (size) parts.push(size);
          parts.push(ext);
          var techLine = parts.join(' • ');
          var displayName = vLabel + ' (DS)  |  \u200E' + techLine;

          raw.push({
            _vRank: vRank,
            _qRank: QUALITY_RANK[qTag] !== undefined ? QUALITY_RANK[qTag] : 0,
            stream: {
              name: displayName,
              title: techLine,
              description: techLine,
              url: fileUrl,
              quality: qTag,
              size: size || undefined,
              headers: { 'User-Agent': UA_HEADERS['User-Agent'] },
              provider: 'donyayeserial',
            },
          });
        }
      }
    } else {
      var targetSeason = season !== undefined && season !== null ? String(parseInt(season, 10)) : '1';
      var targetEpisode = episode !== undefined && episode !== null ? parseInt(episode, 10) : 1;
      var tasks = [];

      var svKeys = Object.keys(linksObj);
      for (var si = 0; si < svKeys.length; si++) {
        var svKey = svKeys[si];
        var seasonsMap = linksObj[svKey] || {};
        var folderList = seasonsMap[targetSeason] || [];
        for (var fi = 0; fi < folderList.length; fi++) {
          (function (vKeyInner, fRow) {
            var folderUrl = rewriteDownloadHost(fRow[2]);
            tasks.push(
              fetchFolderEpisodeUrl(folderUrl, targetSeason, targetEpisode).then(function (epUrl) {
                if (!epUrl) return;
                var quality = fRow[0] || '';
                var avgBytes = fRow[1] || 0;
                var sizeStr = formatBytes(avgBytes);
                var qTag = detectQualityTag(quality);
                var ext = getExt(epUrl);
                var vLabel = getVersionLabel(vKeyInner);

                var parts = [formatQualityPretty(quality) || qTag];
                if (sizeStr) parts.push('~' + sizeStr);
                parts.push(ext);
                var techLine = parts.join(' • ');
                var displayName = vLabel + ' (DS)  |  \u200E' + techLine;

                raw.push({
                  _vRank: getVersionRank(vKeyInner),
                  _qRank: QUALITY_RANK[qTag] !== undefined ? QUALITY_RANK[qTag] : 0,
                  stream: {
                    name: displayName,
                    title: techLine,
                    description: techLine,
                    url: epUrl,
                    quality: qTag,
                    size: sizeStr || undefined,
                    headers: { 'User-Agent': UA_HEADERS['User-Agent'] },
                    provider: 'donyayeserial',
                  },
                });
              })
            );
          })(svKey, folderList[fi]);
        }
      }
      await Promise.all(tasks);
    }

    raw.sort(function (a, b) {
      if (a._vRank !== b._vRank) return a._vRank - b._vRank;
      return b._qRank - a._qRank;
    });

    return raw.map(function (r) { return r.stream; });
  } catch (err) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('[DonyayeSerial] Error:', err && err.message ? err.message : err);
    }
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    getStreams: getStreams,
    getShardKey: getShardKey,
    matchesSeasonEpisode: matchesSeasonEpisode,
    rewriteDownloadHost: rewriteDownloadHost,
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
