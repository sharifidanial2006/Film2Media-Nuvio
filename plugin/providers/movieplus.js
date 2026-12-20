/**
 * MoviePlus (movieplus.top) Native Provider for Nuvio
 * Supports Movies and TV Series (Persian Dubbed, SoftSub, HardSub, and Original).
 * Uses WordPress REST API search/IMDb-slug lookup and direct HTTPS signed links.
 * Note: NuvioTV/NuvioMobile cap plugin fetch() responses at 1 MB, so very large
 * series pages (>1 MB) may only expose the earlier seasons inside the plugin.
 */

var MP_BASE = 'https://movieplus.top';
var TMDB_BASE = 'https://api.themoviedb.org/3';
var FALLBACK_TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
var CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
var WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
var WIKIDATA_HEADERS = {
  'User-Agent': 'NuvioPlugin/2.1 (MoviePlus)',
  'Api-User-Agent': 'NuvioPlugin/2.1',
};
var UA_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8',
};

function getTmdbKey() {
  if (typeof TMDB_API_KEY !== 'undefined' && TMDB_API_KEY) return TMDB_API_KEY;
  return FALLBACK_TMDB_KEY;
}

var META_CACHE = {};
var SEARCH_CACHE = {};
var PAGE_CACHE = {};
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
      }, timeoutMs || 9000);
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

function decodeHtml(str) {
  return String(str || '')
    .replace(/&#038;|&amp;/g, '&')
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&#8211;|&ndash;/g, '-')
    .replace(/&#8212;|&mdash;/g, '-')
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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

function extractEnglishTitleAndYear(wpTitle, slug) {
  var decoded = toEnglishDigits(decodeHtml(wpTitle));
  var slugText = safeDecode(String(slug || '')).replace(/[-_]+/g, ' ');
  var yearMatch = decoded.match(/\b(19\d{2}|20\d{2})\b/) || slugText.match(/\b(19\d{2}|20\d{2})\b/);
  var year = yearMatch ? yearMatch[1] : '';

  var latinMatches = decoded.match(/[A-Za-z][A-Za-z0-9\s:.'’!&+\-–—/]{0,}/g) || [];
  var best = '';
  for (var i = 0; i < latinMatches.length; i++) {
    var cand = latinMatches[i].replace(/\b(19\d{2}|20\d{2})\b/g, '').replace(/\s+/g, ' ').trim();
    if (cand.length >= 2 && !/^(HD|4K|1080p|720p|WEB|DL|BluRay)$/i.test(cand) && cand.length > best.length) {
      best = cand;
    }
  }
  return { enTitle: best || decoded, year: year };
}

function parsePostSeasonRange(wpTitle) {
  var clean = toEnglishDigits(decodeHtml(wpTitle)).replace(/\u200c/g, ' ');
  var m = clean.match(/از\s*فصل\s*(\d{1,2})\s*تا\s*(آخر|اخر|\d{1,2})/);
  if (!m) return null;
  var start = parseInt(m[1], 10);
  var end = /^\d+$/.test(m[2]) ? parseInt(m[2], 10) : 99;
  return { start: start, end: end };
}

function parseSeasonNumber(text) {
  var clean = toEnglishDigits(decodeHtml(text))
    .replace(/\u200c/g, ' ')
    .replace(/\b(2160|1080|720|480|360|265|264)p?\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  var numMatch = clean.match(/(?:فصل|season|s)\s*0*(\d{1,2})/i);
  if (numMatch) return parseInt(numMatch[1], 10);
  for (var i = 0; i < PERSIAN_ORDINALS.length; i++) {
    if (clean.indexOf(PERSIAN_ORDINALS[i][0]) !== -1) return PERSIAN_ORDINALS[i][1];
  }
  return null;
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

function matchesEpisodeLabel(label, targetEpisode) {
  var clean = toEnglishDigits(decodeHtml(label || '')).trim();
  if (!clean) return false;
  var range = clean.match(/(?:قسمت|episode|ep|e)?\s*0*(\d{1,3})\s*(?:[-–]|تا)\s*0*(\d{1,3})/i);
  if (range) {
    var a = parseInt(range[1], 10);
    var b = parseInt(range[2], 10);
    if (b >= a && b - a <= 10 && targetEpisode >= a && targetEpisode <= b) return true;
  }
  var single = clean.match(/^(?:قسمت|episode|ep|e)\s*0*(\d{1,3})\b/i);
  if (single) return parseInt(single[1], 10) === targetEpisode;
  return false;
}

function classifyAudioType(headText, url) {
  var head = String(headText || '').toLowerCase();
  var urlName = safeDecode(String(url || '').split('?')[0].split('/').pop() || '').toLowerCase();
  if (/دوبله|dubbed|duble|2dubbed|farsi\.?\s*dub/.test(head)) return 'dub';
  if (/dubbed|2dubbed|duble|farsi\.?\s*dub/.test(urlName)) return 'dub';
  if (/softsub|soft\.?\s*sub|سافت/.test(head + ' ' + urlName)) return 'soft';
  if (/hardsub|hard\.?\s*sub|چسبیده/.test(head + ' ' + urlName)) return 'sub';
  if (/زیرنویس|subbed|farsi\.?\s*sub/.test(head + ' ' + urlName)) return 'sub';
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

function detectQualityTag(headText, nameText, url) {
  var urlPart = safeDecode(String(url || '').split('?')[0]).toLowerCase();
  if (/2160p|4k|uhd/.test(urlPart)) return '2160p';
  if (/1080p/.test(urlPart)) return '1080p';
  if (/720p/.test(urlPart)) return '720p';
  if (/480p/.test(urlPart)) return '480p';
  if (/360p/.test(urlPart)) return '360p';

  var meta = toEnglishDigits(String(nameText || '') + ' ' + String(headText || '')).toLowerCase();
  if (/2160|4k|uhd/.test(meta)) return '2160p';
  if (/1080/.test(meta)) return '1080p';
  if (/720/.test(meta)) return '720p';
  if (/480/.test(meta)) return '480p';
  if (/360/.test(meta)) return '360p';
  return 'HD';
}

function detectCodecTags(url) {
  var urlPart = safeDecode(String(url || '').split('?')[0]);
  var tags = [];
  if (/x265|hevc/i.test(urlPart)) tags.push('x265');
  else if (/x264/i.test(urlPart)) tags.push('x264');
  if (/10bit/i.test(urlPart)) tags.push('10bit');

  if (/bluray/i.test(urlPart)) tags.push('BluRay');
  else if (/web-?dl/i.test(urlPart)) tags.push('WEB-DL');
  else if (/webrip/i.test(urlPart)) tags.push('WEBRip');
  else if (/hdrip/i.test(urlPart)) tags.push('HDRip');
  else if (/hdtv/i.test(urlPart)) tags.push('HDTV');
  return tags.join(' ');
}

function formatSize(raw) {
  var s = toEnglishDigits(decodeHtml(raw || '')).replace(/\s+/g, '');
  var m = s.match(/^(\d+(?:\.\d+)?)(GB|MB|KB)$/i);
  if (!m) return '';
  return m[1] + ' ' + m[2].toUpperCase();
}

function getExt(url) {
  var m = String(url || '').split('?')[0].match(/\.(mkv|mp4|avi|webm)$/i);
  return m ? m[1].toUpperCase() : 'MKV';
}

function scoreCandidatePost(post, targetTitles, year, imdbId, targetSeason, isTv) {
  if (!post || !post.link) return -100;
  var slug = String(post.slug || '').toLowerCase();
  var rawTitle = decodeHtml(post.title && post.title.rendered ? post.title.rendered : '');
  var info = extractEnglishTitleAndYear(rawTitle, slug);
  var normEn = normalizeMatchText(info.enTitle);
  var normFull = normalizeMatchText(rawTitle + ' ' + safeDecode(slug).replace(/[-_]+/g, ' '));

  var best = -100;
  if (imdbId && slug === imdbId.toLowerCase()) {
    best = 60;
  }

  for (var i = 0; i < targetTitles.length; i++) {
    var tNorm = normalizeMatchText(targetTitles[i]);
    if (!tNorm) continue;

    var score = 0;
    if (normEn === tNorm) {
      score += 35;
    } else if (containsWholePhrase(normEn, tNorm)) {
      score += 18;
      var extra = normEn.split(' ').length - tNorm.split(' ').length;
      if (extra > 0) score -= Math.min(extra * 2, 8);
    } else if (containsWholePhrase(normFull, tNorm)) {
      score += 15;
    }

    var words = tNorm.split(' ').filter(function (w) {
      return w.length >= 2 || /\d/.test(w) || tNorm.split(' ').length <= 3;
    });
    var matched = 0;
    for (var j = 0; j < words.length; j++) {
      if (containsWholePhrase(normFull, words[j])) {
        score += 3;
        matched++;
      }
    }
    if (words.length > 0 && matched === words.length) score += 6;

    if (year && info.year) {
      var diff = Math.abs(parseInt(year, 10) - parseInt(info.year, 10));
      if (diff === 0) score += 14;
      else if (diff === 1) score += 4;
      else if (diff === 2) score -= 6;
      else score -= 14;
    }

    if (score > best) best = score;
  }

  if (isTv && targetSeason) {
    var range = parsePostSeasonRange(rawTitle);
    if (range) {
      if (targetSeason >= range.start && targetSeason <= range.end) {
        best += 25;
      } else {
        best -= 35;
      }
    }
  }

  return best;
}

function parseDownloadBoxes(html) {
  var boxes = [];
  var parts = String(html || '').split(/<div class="downloadBox(?:\s+[^"]*)?">/i).slice(1);
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i];
    var headMatch = part.match(/<div class="boxHead">([\s\S]*?)<\/div>/i);
    var headText = decodeHtml(headMatch ? headMatch[1] : '');
    var seasonNum = parseSeasonNumber(headText);

    var rowsStart = part.indexOf('<div class="boxRows">');
    var rowsChunk = rowsStart !== -1 ? part.slice(rowsStart) : part;
    var rowParts = rowsChunk.split(/<div class="row">/i).slice(1);
    var rows = [];

    for (var j = 0; j < rowParts.length; j++) {
      var row = rowParts[j];
      var dlMatch =
        row.match(/<a[^>]+class="[^"]*\bdownload\b[^"]*"[^>]+href="(https?:\/\/[^"]+\.(?:mkv|mp4|avi|webm)[^"]*)"/i) ||
        row.match(/<a[^>]+href="(https?:\/\/[^"]+\.(?:mkv|mp4|avi|webm)[^"]*)"[^>]*title="دانلود با لینک مستقیم"/i) ||
        row.match(/<a[^>]+href="(https?:\/\/[^"]+\.(?:mkv|mp4|avi|webm)[^"]*)"/i);
      if (!dlMatch) continue;
      var url = dlMatch[1].replace(/&amp;/g, '&').trim();
      if (/\/tizer\/|\/trailer\/|\.mka(\?|$)/i.test(url)) continue;

      var nameMatch = row.match(/<span class="name"[^>]*>([\s\S]*?)<\/span>/i);
      var sizeMatch = row.match(/<span class="size"[^>]*>([\s\S]*?)<\/span>/i);
      rows.push({
        url: url,
        name: decodeHtml(nameMatch ? nameMatch[1] : ''),
        size: formatSize(sizeMatch ? sizeMatch[1] : ''),
      });
    }

    if (rows.length > 0) {
      boxes.push({
        headText: headText,
        seasonNumber: seasonNum,
        rows: rows,
      });
    }
  }
  return boxes;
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
    var imdb = ent && ent.claims && ent.claims.P345 && ent.claims.P345[0] && ent.claims.P345[0].mainsnak && ent.claims.P345[0].mainsnak.datavalue && ent.claims.P345[0].mainsnak.datavalue.value;
    if (!title && !imdb) return null;

    var dateRaw =
      (ent.claims && ent.claims.P577 && ent.claims.P577[0] && ent.claims.P577[0].mainsnak && ent.claims.P577[0].mainsnak.datavalue && ent.claims.P577[0].mainsnak.datavalue.value && ent.claims.P577[0].mainsnak.datavalue.value.time) ||
      (ent.claims && ent.claims.P580 && ent.claims.P580[0] && ent.claims.P580[0].mainsnak && ent.claims.P580[0].mainsnak.datavalue && ent.claims.P580[0].mainsnak.datavalue.value && ent.claims.P580[0].mainsnak.datavalue.value.time) || '';
    var yMatch = String(dateRaw).match(/\d{4}/);
    return { titles: title ? [title] : [], year: yMatch ? yMatch[0] : '', imdbId: imdb || '' };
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
          var cmResult = { titles: [meta.name], year: cmYear, imdbId: idStr };
          META_CACHE[cacheKey] = { ts: Date.now(), data: cmResult };
          return cmResult;
        }
      }
    } catch (e) {}
    return { titles: [], year: '', imdbId: idStr };
  }

  var tType = isTv ? 'tv' : 'movie';
  var tmdbUrl = TMDB_BASE + '/' + tType + '/' + encodeURIComponent(idStr) + '?api_key=' + getTmdbKey() + '&append_to_response=external_ids';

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
        var imdbId = (d.external_ids && d.external_ids.imdb_id) ? d.external_ids.imdb_id : (d.imdb_id || '');
        return titles.length ? { titles: titles, year: year, imdbId: imdbId } : null;
      })
      .catch(function () { return null; });
  }

  var result = null;
  if (isTvQuickJsRuntime()) {
    result = await resolveFromWikidata(idStr, isTv);
    if (!result || !result.titles || !result.titles.length) {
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
        if (!settled && val && (val.titles && val.titles.length > 0)) {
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

  if (result && ((result.titles && result.titles.length > 0) || result.imdbId)) {
    META_CACHE[cacheKey] = { ts: Date.now(), data: result };
  }
  return result;
}

async function wpQuery(queryStr) {
  var cached = SEARCH_CACHE[queryStr];
  if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
    return cached.data;
  }
  var url = MP_BASE + '/wp-json/wp/v2/posts?' + queryStr + '&_fields=id,title,link,slug';
  var res = await timedFetch(url, { headers: UA_HEADERS }, 9000);
  if (!res || !res.ok) return [];
  try {
    var arr = await res.json();
    var list = Array.isArray(arr) ? arr : [];
    SEARCH_CACHE[queryStr] = { ts: Date.now(), data: list };
    return list;
  } catch (e) {
    return [];
  }
}

async function fetchPostHtml(url) {
  var cached = PAGE_CACHE[url];
  if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
    return cached.html;
  }
  var res = await timedFetch(url, { headers: UA_HEADERS }, 10000);
  if (!res || !res.ok) return '';
  try {
    var html = await res.text();
    if (html) {
      PAGE_CACHE[url] = { ts: Date.now(), html: html };
    }
    return html || '';
  } catch (e) {
    return '';
  }
}

async function getStreams(tmdbId, mediaType, season, episode) {
  try {
    var meta = await resolveMeta(tmdbId, mediaType);
    if (!meta || ((!meta.titles || !meta.titles.length) && !meta.imdbId)) return [];

    var isTv = mediaType === 'tv' || mediaType === 'series';
    var targetSeason = isTv ? (season !== undefined && season !== null ? parseInt(season, 10) : 1) : null;
    var targetEpisode = isTv ? (episode !== undefined && episode !== null ? parseInt(episode, 10) : 1) : null;

    var seenIds = {};
    var candidates = [];
    function addPosts(list) {
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (!p || !p.id || seenIds[p.id]) continue;
        seenIds[p.id] = true;
        var sc = scoreCandidatePost(p, meta.titles || [], meta.year || '', meta.imdbId || '', targetSeason, isTv);
        if (sc >= 15) {
          candidates.push({ post: p, score: sc });
        }
      }
    }

    if (meta.imdbId) {
      var bySlug = await wpQuery('slug=' + encodeURIComponent(meta.imdbId.toLowerCase()));
      addPosts(bySlug);
    }

    if (!candidates.length || (isTv && candidates[0].score < 50)) {
      var titles = meta.titles || [];
      for (var ti = 0; ti < Math.min(titles.length, 2); ti++) {
        var found = await wpQuery('search=' + encodeURIComponent(titles[ti]) + '&per_page=20');
        addPosts(found);
        if (candidates.length > 0 && candidates[0].score >= 45) break;
      }
    }

    if (!candidates.length) return [];
    candidates.sort(function (a, b) { return b.score - a.score; });

    var html = await fetchPostHtml(candidates[0].post.link);
    if (!html) return [];

    var boxes = parseDownloadBoxes(html);
    if (!boxes.length) return [];

    var QUALITY_RANK = { '2160p': 5, '1080p': 4, '720p': 3, '480p': 2, '360p': 1, HD: 0 };
    var records = [];
    var seenPaths = {};

    for (var bi = 0; bi < boxes.length; bi++) {
      var box = boxes[bi];
      for (var ri = 0; ri < box.rows.length; ri++) {
        var row = box.rows[ri];
        if (isTv) {
          var urlSE = parseUrlSeasonEpisode(row.url);
          var matched = false;
          if (urlSE) {
            if (urlSE.season === targetSeason && targetEpisode >= urlSE.epStart && targetEpisode <= urlSE.epEnd) {
              matched = true;
            }
          } else if (box.seasonNumber === targetSeason && matchesEpisodeLabel(row.name, targetEpisode)) {
            matched = true;
          }
          if (!matched) continue;
        }

        var pathKey = row.url.split('?')[0];
        if (seenPaths[pathKey]) continue;
        seenPaths[pathKey] = true;

        var audioType = classifyAudioType(box.headText, row.url);
        var audioLabel = getAudioLabel(audioType);
        var qTag = detectQualityTag(box.headText, row.name, row.url);
        var codec = detectCodecTags(row.url);
        var ext = getExt(row.url);

        var parts = [qTag];
        if (codec) parts.push(codec);
        if (row.size) parts.push(row.size);
        parts.push(ext);
        var techLine = parts.join(' • ');
        var displayName = audioLabel + ' (MP)  |  \u200E' + techLine;

        records.push({
          _aRank: getAudioRank(audioType),
          _qRank: QUALITY_RANK[qTag] !== undefined ? QUALITY_RANK[qTag] : 0,
          _extRank: ext === 'MKV' ? 1 : 0,
          stream: {
            name: displayName,
            title: techLine,
            description: techLine,
            url: row.url,
            quality: qTag,
            size: row.size || undefined,
            headers: { 'User-Agent': UA_HEADERS['User-Agent'] },
            provider: 'movieplus',
          },
        });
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
      console.error('[MoviePlus] Error:', err && err.message ? err.message : err);
    }
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    getStreams: getStreams,
    parseDownloadBoxes: parseDownloadBoxes,
    parsePostSeasonRange: parsePostSeasonRange,
    scoreCandidatePost: scoreCandidatePost,
    parseUrlSeasonEpisode: parseUrlSeasonEpisode,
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
