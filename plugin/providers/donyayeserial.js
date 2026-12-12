/**
 * DonyayeSerial (10_thous) Native Provider for Nuvio
 * Covers 27,803 movies & series indexed by IMDb ID (Dubbed, SoftSub, Original).
 * Note: Download servers require an Iranian IP (disable VPN when streaming).
 */

var DEFAULT_DS_DATA_BASE =
  'https://raw.githubusercontent.com/sharifidanial2006/Film2Media-Nuvio/main/plugin/data/ds';
var TMDB_BASE = 'https://api.themoviedb.org/3';
var TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
var SHARD_COUNT = 64;

var UA_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
};

var SHARD_CACHE = {};
var FOLDER_CACHE = {};
var CACHE_TTL_MS = 10 * 60 * 1000;

function getDataBase() {
  if (typeof globalThis !== 'undefined' && globalThis.__DS_DATA_BASE__) {
    return globalThis.__DS_DATA_BASE__;
  }
  return DEFAULT_DS_DATA_BASE;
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
    .replace(/\./g, ' • ')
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

async function resolveImdbId(tmdbOrImdbId, mediaType) {
  var idStr = String(tmdbOrImdbId || '').trim();
  if (!idStr) return null;
  if (idStr.indexOf('tt') === 0) return idStr;

  var isTv = mediaType === 'tv' || mediaType === 'series';
  var tType = isTv ? 'tv' : 'movie';
  try {
    var url = TMDB_BASE + '/' + tType + '/' + encodeURIComponent(idStr) + '/external_ids?api_key=' + TMDB_KEY;
    var res = await fetch(url);
    if (!res.ok) return null;
    var d = await res.json();
    return d && d.imdb_id ? d.imdb_id : null;
  } catch (e) {
    return null;
  }
}

async function loadShard(shardKey) {
  var cached = SHARD_CACHE[shardKey];
  if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
    return cached.data;
  }
  var url = getDataBase() + '/' + shardKey + '.json';
  var res = await fetch(url);
  if (!res.ok) return null;
  var data = await res.json();
  SHARD_CACHE[shardKey] = { ts: Date.now(), data: data };
  return data;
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

function matchesSeasonEpisode(filename, season, episode) {
  var clean = decodeURIComponent(String(filename || ''));
  var s = parseInt(season, 10);
  var e = parseInt(episode, 10);

  var seRe = new RegExp('(?:^|[^0-9a-z])S0*' + s + 'E0*' + e + '(?:[^0-9]|$)', 'i');
  if (seRe.test(clean)) return true;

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
      var res = await fetch(normFolder, { headers: UA_HEADERS });
      if (!res.ok) return null;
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
          var fileUrl = row[3] || '';
          if (!fileUrl) continue;

          var qTag = detectQualityTag(quality);
          var ext = getExt(fileUrl);
          var parts = [vLabel, formatQualityPretty(quality) || qTag];
          if (release) parts.push(release);
          if (size) parts.push(size);
          parts.push(ext);
          var detailLine = parts.join(' • ');

          raw.push({
            _vRank: vRank,
            _qRank: QUALITY_RANK[qTag] !== undefined ? QUALITY_RANK[qTag] : 0,
            stream: {
              name: 'DonyayeSerial • ' + detailLine,
              title: detailLine,
              description: detailLine,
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
            tasks.push(
              fetchFolderEpisodeUrl(fRow[2], targetSeason, targetEpisode).then(function (epUrl) {
                if (!epUrl) return;
                var quality = fRow[0] || '';
                var avgBytes = fRow[1] || 0;
                var sizeStr = formatBytes(avgBytes);
                var qTag = detectQualityTag(quality);
                var ext = getExt(epUrl);
                var vLabel = getVersionLabel(vKeyInner);

                var parts = [vLabel, formatQualityPretty(quality) || qTag];
                if (sizeStr) parts.push('~' + sizeStr);
                parts.push(ext);
                var detailLine = parts.join(' • ');

                raw.push({
                  _vRank: getVersionRank(vKeyInner),
                  _qRank: QUALITY_RANK[qTag] !== undefined ? QUALITY_RANK[qTag] : 0,
                  stream: {
                    name: 'DonyayeSerial • ' + detailLine,
                    title: detailLine,
                    description: detailLine,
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
