/**
 * Film2Media (myf2ms.top) Native Provider for Nuvio
 * Supports Movies and TV Series (Persian Dubbed, Hardsub, and Original).
 */

var F2M_BASES = ['https://www.myf2ms.top', 'https://www.f2mc.top'];
var TMDB_BASE = 'https://api.themoviedb.org/3';
var FALLBACK_TMDB_KEY = '439c478a771f35c05022f9feabcca01c';
var CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
var WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
var WIKIDATA_HEADERS = {
  'User-Agent': 'NuvioPlugin/1.4 (Film2Media)',
  'Api-User-Agent': 'NuvioPlugin/1.4',
};

function getTmdbKey() {
  if (typeof TMDB_API_KEY !== 'undefined' && TMDB_API_KEY) return TMDB_API_KEY;
  return FALLBACK_TMDB_KEY;
}

var UA_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8',
};

var META_CACHE = {};
var PAGE_CACHE = {};
var SIZE_CACHE = {};
var CACHE_TTL_MS = 10 * 60 * 1000;
var META_CACHE_TTL_MS = 60 * 60 * 1000;

var PERSIAN_ORDINALS = [
  ['بیست و نهم', 29], ['بیست و هشتم', 28], ['بیست و هفتم', 27], ['بیست و ششم', 26],
  ['بیست و پنجم', 25], ['بیست و چهارم', 24], ['بیست و سوم', 23], ['بیست و دوم', 22],
  ['بیست و یکم', 21], ['بیستم', 20], ['نوزدهم', 19], ['هجدهم', 18], ['هفدهم', 17],
  ['شانزدهم', 16], ['پانزدهم', 15], ['چهاردهم', 14], ['سیزدهم', 13], ['دوازدهم', 12],
  ['یازدهم', 11], ['سی ام', 30], ['سی‌ام', 30], ['دهم', 10], ['نهم', 9], ['هشتم', 8],
  ['هفتم', 7], ['ششم', 6], ['پنجم', 5], ['چهارم', 4], ['سوم', 3], ['دوم', 2],
  ['اول', 1], ['یکم', 1],
];

function isTvQuickJsRuntime() {
  return (typeof __native_fetch === 'function') || (typeof setTimeout !== 'function');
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

function classifyBoxType(cls, title) {
  var combined = ((cls || '') + ' ' + (title || '')).toLowerCase();
  if (combined.indexOf('dubbled') !== -1 || combined.indexOf('دوبله') !== -1) return 'dub';
  if (combined.indexOf('hardsub') !== -1 || combined.indexOf('چسبیده') !== -1 || combined.indexOf('زیرنویس') !== -1) return 'sub';
  return 'orig';
}

function getBoxLabel(boxType) {
  if (boxType === 'dub') return 'دوبله فارسی';
  if (boxType === 'sub') return 'زیرنویس چسبیده';
  return 'نسخه اصلی';
}

function parseSeasonNumber(text) {
  var clean = toEnglishDigits(decodeHtml(text)).replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();
  var numMatch = clean.match(/(?:فصل|season|s)\s*(\d{1,2})/i) || clean.match(/\b(\d{1,2})\b/);
  if (numMatch) return parseInt(numMatch[1], 10);
  for (var i = 0; i < PERSIAN_ORDINALS.length; i++) {
    if (clean.indexOf(PERSIAN_ORDINALS[i][0]) !== -1) return PERSIAN_ORDINALS[i][1];
  }
  return null;
}

function parseSeasonEpisodeFromUrl(url) {
  var cleanUrl = String(url || '').split('?')[0];
  var match = cleanUrl.match(/[.\s_/-]S(\d{1,2})E(\d{1,3})(?:-?E?(\d{1,3}))?(?:[.\s_-]|$)/i);
  if (!match) return null;
  var season = parseInt(match[1], 10);
  var epStart = parseInt(match[2], 10);
  var epEnd = match[3] ? parseInt(match[3], 10) : epStart;
  return {
    season: season,
    epStart: epStart,
    epEnd: (epEnd >= epStart && epEnd - epStart <= 10) ? epEnd : epStart,
  };
}

function parseEpisodeRangeFromLabel(label) {
  var clean = toEnglishDigits(label);
  var rangeMatch = clean.match(/(?:قسمت|episode|ep|e)\s*0*(\d{1,3})\s*(?:تا|[-–])\s*0*(\d{1,3})/i);
  if (rangeMatch) {
    var start = parseInt(rangeMatch[1], 10);
    var end = parseInt(rangeMatch[2], 10);
    return { start: start, end: (end >= start && end - start <= 10) ? end : start };
  }
  var m = clean.match(/(?:قسمت|episode|ep|e)\s*0*(\d{1,3})/i) || clean.match(/\b0*(\d{1,3})\b/);
  if (!m) return null;
  var n = parseInt(m[1], 10);
  return { start: n, end: n };
}

function detectQualityTag(qualityText, url) {
  var combined = ((qualityText || '') + ' ' + (url || '')).toLowerCase();
  if (/2160p|4k|uhd/.test(combined)) return '2160p';
  if (/1080p/.test(combined)) return '1080p';
  if (/720p/.test(combined)) return '720p';
  if (/480p/.test(combined)) return '480p';
  if (/360p/.test(combined)) return '360p';
  return 'HD';
}

function detectCodecTags(qualityText, url) {
  var combined = (qualityText || '') + ' ' + (url || '');
  var tags = [];
  if (/x265|hevc/i.test(combined)) tags.push('x265');
  else if (/x264/i.test(combined)) tags.push('x264');
  if (/10bit/i.test(combined)) tags.push('10bit');

  var urlSource = String(url || '').split('?')[0];
  if (/bluray/i.test(urlSource)) tags.push('BluRay');
  else if (/web-?dl/i.test(urlSource)) tags.push('WEB-DL');
  else if (/webrip/i.test(urlSource)) tags.push('WEBRip');
  else if (/hdrip/i.test(urlSource)) tags.push('HDRip');
  else if (/hdtv/i.test(urlSource)) tags.push('HDTV');
  else if (/bluray/i.test(qualityText || '')) tags.push('BluRay');
  else if (/web-?dl/i.test(qualityText || '')) tags.push('WEB-DL');
  else if (/webrip/i.test(qualityText || '')) tags.push('WEBRip');
  else if (/hdrip/i.test(qualityText || '')) tags.push('HDRip');
  else if (/hdtv/i.test(qualityText || '')) tags.push('HDTV');

  return tags.join(' ');
}

function extractEnglishTitleAndYear(wpTitle, slug) {
  var decoded = toEnglishDigits(decodeHtml(wpTitle));
  var yearMatch = decoded.match(/\b(19\d{2}|20\d{2})\b/) || String(slug || '').match(/\b(19\d{2}|20\d{2})\b/);
  var year = yearMatch ? yearMatch[1] : '';
  var latinMatches = decoded.match(/[A-Za-z0-9][A-Za-z0-9\s:.'’!&+\-–—\/]{1,}/g) || [];
  var best = '';
  for (var i = 0; i < latinMatches.length; i++) {
    var cand = latinMatches[i].replace(/\b(19\d{2}|20\d{2})\b/g, '').replace(/\s+/g, ' ').trim();
    if (cand.length >= 2 && !/^(HD|4K|1080p|720p|WEB|DL|BluRay)$/i.test(cand) && cand.length > best.length) {
      best = cand;
    }
  }
  return { enTitle: best || decoded, year: year };
}

function parseDownloadLists(fragment) {
  var boxes = [];
  var listRegex = /<div class="download-list([^"]*)">[\s\S]*?<p class="title"><span>([\s\S]*?)<\/span><\/p>\s*<ul>([\s\S]*?)<\/ul>/gi;
  var match;
  while ((match = listRegex.exec(fragment)) !== null) {
    var boxClass = match[1].trim();
    var boxTitle = decodeHtml(match[2]);
    var boxType = classifyBoxType(boxClass, boxTitle);
    var ulHtml = match[3];
    var items = [];

    var liParts = ulHtml.split(/<li(?:\s+[^>]*)?>/i).slice(1);
    for (var i = 0; i < liParts.length; i++) {
      var li = liParts[i].split(/<\/li>/i)[0] || liParts[i];
      var qMatch = li.match(/<span class="text"[^>]*>([\s\S]*?)<\/span>/i);
      var quality = decodeHtml(qMatch ? qMatch[1] : '');
      var encMatch = li.match(/انکودر\s*:\s*<\/span>([^<]+)/i);
      var encoder = decodeHtml(encMatch ? encMatch[1] : '') || 'نامشخص';
      var sizeMatch = li.match(/(?:میانگین\s*)?حجم\s*:\s*<\/span>([^<]+)/i);
      var rawSize = decodeHtml(sizeMatch ? sizeMatch[1] : '').replace(/[—–\-]/g, '').trim();
      var htmlSize = /\d/.test(rawSize) ? rawSize : '';

      if (li.indexOf('series-downloaditems') !== -1) {
        var episodes = [];
        var epRegex = /<a[^>]+href="(https?:\/\/[^"]+\.(?:mkv|mp4|avi)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
        var epMatch;
        while ((epMatch = epRegex.exec(li)) !== null) {
          var url = decodeHtml(epMatch[1]);
          var label = decodeHtml(epMatch[2]);
          if (label && url.indexOf('KMPlayer') === -1) {
            episodes.push({ label: label, url: url });
          }
        }
        if (episodes.length > 0) {
          items.push({ quality: quality || 'نامشخص', encoder: encoder, size: htmlSize, isSeriesRow: true, episodes: episodes });
        }
      } else {
        var dlMatch =
          li.match(/<a[^>]+href="(https?:\/\/[^"]+\.(?:mkv|mp4|avi|mka)[^"]*)"[^>]*download/i) ||
          li.match(/<a[^>]+href="(https?:\/\/[^"]+\.(?:mkv|mp4|avi|mka)[^"]*)"[^>]*>[\s\S]*?دانلود مستقیم/i);
        if (dlMatch) {
          var dlUrl = decodeHtml(dlMatch[1]);
          var isAudio = /\.mka(\?|$)/i.test(dlUrl) || quality.indexOf('صوت') !== -1;
          if (!isAudio) {
            items.push({ quality: quality || 'نامشخص', encoder: encoder, size: htmlSize, url: dlUrl });
          }
        }
      }
    }

    if (items.length > 0) {
      boxes.push({ type: boxType, title: boxTitle, items: items });
    }
  }
  return boxes;
}

function parsePostHtml(html, mediaType) {
  var seasons = [];
  var seasonParts = html.split(/<div class="download-season[^"]*">/i).slice(1);
  for (var i = 0; i < seasonParts.length; i++) {
    var part = seasonParts[i];
    var btnMatch = part.match(/<button[^>]*>([\s\S]*?)<\/button>/i);
    var btnText = decodeHtml(btnMatch ? btnMatch[1] : ('فصل ' + (i + 1)));
    var boxes = parseDownloadLists(part);
    if (boxes.length > 0) {
      seasons.push({ title: btnText, seasonNumber: parseSeasonNumber(btnText), boxes: boxes });
    }
  }
  if (seasons.length > 0) {
    return { kind: 'series', seasons: seasons, boxes: [] };
  }
  return { kind: mediaType === 'tv' ? 'series' : 'movie', seasons: [], boxes: parseDownloadLists(html) };
}

function scoreCandidatePost(post, targetTitles, year) {
  var rawTitle = decodeHtml(post && post.title ? post.title.rendered : '');
  var info = extractEnglishTitleAndYear(rawTitle, post ? post.slug : '');
  var normFull = normalizeMatchText(rawTitle);
  var normEn = normalizeMatchText(info.enTitle);

  var best = -100;
  for (var i = 0; i < targetTitles.length; i++) {
    var cleanT = normalizeMatchText(targetTitles[i]);
    if (!cleanT) continue;

    var score = 0;
    if (normEn === cleanT) score += 30;
    else if (normEn.indexOf(cleanT) !== -1 || cleanT.indexOf(normEn) !== -1) score += 14;
    else if (normFull.indexOf(cleanT) !== -1) score += 12;

    var words = cleanT.split(' ').filter(function (w) { return w.length > 2 || cleanT.length <= 5; });
    var matched = 0;
    for (var j = 0; j < words.length; j++) {
      if (normFull.indexOf(words[j]) !== -1) {
        score += 2;
        matched++;
      }
    }
    if (words.length > 0 && matched === words.length) score += 5;

    if (year && info.year) {
      var diff = Math.abs(parseInt(year, 10) - parseInt(info.year, 10));
      if (diff === 0) score += 8;
      else if (diff === 1) score += 2;
      else if (diff >= 3) score -= 6;
    } else if (year && rawTitle.indexOf(String(year)) !== -1) {
      score += 8;
    }

    if (score > best) best = score;
  }
  return best;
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
        if (d.original_title && /^[A-Za-z0-9\s:.'’!&+\-–—\/]+$/.test(d.original_title) && titles.indexOf(d.original_title) === -1) {
          titles.push(d.original_title);
        }
        if (d.original_name && /^[A-Za-z0-9\s:.'’!&+\-–—\/]+$/.test(d.original_name) && titles.indexOf(d.original_name) === -1) {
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
    // NuvioTV uses synchronous blocking native fetch without setTimeout; try Wikidata first to avoid 30s TMDB hangs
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
    return result;
  }

  return { titles: [], year: '' };
}

async function findMatchingF2mPost(titles, year, isTv) {
  var endpoints = isTv ? ['series', 'posts'] : ['posts', 'series'];
  for (var bIdx = 0; bIdx < F2M_BASES.length; bIdx++) {
    var base = F2M_BASES[bIdx];
    var baseReachable = false;
    for (var eIdx = 0; eIdx < endpoints.length; eIdx++) {
      var ep = endpoints[eIdx];
      for (var tIdx = 0; tIdx < Math.min(titles.length, 3); tIdx++) {
        var cleanQuery = titles[tIdx].replace(/[:\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
        var searchUrl = base + '/wp-json/wp/v2/' + ep + '?search=' + encodeURIComponent(cleanQuery) + '&per_page=8&_fields=id,title,link,slug';
        try {
          var res = await timedFetch(searchUrl, { headers: UA_HEADERS }, 7000);
          if (!res) continue;
          if (res.ok) baseReachable = true;
          else continue;
          var posts = await res.json();
          if (!Array.isArray(posts) || posts.length === 0) continue;

          var bestPost = null;
          var bestScore = -100;
          for (var pIdx = 0; pIdx < posts.length; pIdx++) {
            var s = scoreCandidatePost(posts[pIdx], titles, year);
            if (s > bestScore) {
              bestScore = s;
              bestPost = posts[pIdx];
            }
          }
          if (bestPost && bestScore >= 4) return bestPost;
        } catch (e) {}
      }
    }
    if (baseReachable) break;
  }
  return null;
}

function formatBytes(bytes) {
  var b = Number(bytes) || 0;
  if (b <= 0) return '';
  if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
  return Math.round(b / 1048576) + ' MB';
}

async function fetchUrlSize(url, budgetMs) {
  var cacheKey = String(url || '').split('?')[0];
  var cached = SIZE_CACHE[cacheKey];
  if (cached) {
    var ttl = cached.size ? CACHE_TTL_MS : 20000;
    if ((Date.now() - cached.ts) < ttl) return cached.size;
  }

  var timeout = Math.min(budgetMs || 1200, 1500);
  if (timeout < 350) return '';

  try {
    var headRes = await timedFetch(url, {
      method: 'HEAD',
      headers: { 'User-Agent': UA_HEADERS['User-Agent'] },
    }, timeout);

    if (headRes && headRes.ok && headRes.headers && typeof headRes.headers.get === 'function') {
      var headLen = parseInt(headRes.headers.get('content-length') || '0', 10);
      if (headLen > 100000) {
        var formatted = formatBytes(headLen);
        SIZE_CACHE[cacheKey] = { ts: Date.now(), size: formatted };
        return formatted;
      }
    }
  } catch (e) {}

  SIZE_CACHE[cacheKey] = { ts: Date.now(), size: '' };
  return '';
}

async function formatNuvioStreams(parsed, isTv, seasonNum, episodeNum, startTime) {
  var QUALITY_RANK = { '2160p': 5, '1080p': 4, '720p': 3, '480p': 2, '360p': 1, HD: 0 };
  var BOX_RANK = { dub: 0, sub: 1, orig: 2 };
  var seen = {};
  var candidates = [];

  function addEntry(box, item, url) {
    if (!url || seen[url]) return;
    seen[url] = true;
    candidates.push({ box: box, item: item, url: url });
  }

  if (!isTv || seasonNum === null || episodeNum === null) {
    var boxes = parsed.boxes || [];
    for (var i = 0; i < boxes.length; i++) {
      var items = boxes[i].items || [];
      for (var j = 0; j < items.length; j++) {
        if (items[j].url) addEntry(boxes[i], items[j], items[j].url);
      }
    }
  } else {
    var tS = parseInt(seasonNum, 10);
    var tE = parseInt(episodeNum, 10);
    var seasons = parsed.seasons || [];
    for (var sIdx = 0; sIdx < seasons.length; sIdx++) {
      var seasonObj = seasons[sIdx];
      var detSeason = seasonObj.seasonNumber || (sIdx + 1);
      var sBoxes = seasonObj.boxes || [];
      for (var bIdx = 0; bIdx < sBoxes.length; bIdx++) {
        var bItems = sBoxes[bIdx].items || [];
        for (var itIdx = 0; itIdx < bItems.length; itIdx++) {
          var row = bItems[itIdx];
          if (row.isSeriesRow && Array.isArray(row.episodes)) {
            for (var epIdx = 0; epIdx < row.episodes.length; epIdx++) {
              var ep = row.episodes[epIdx];
              var fromUrl = parseSeasonEpisodeFromUrl(ep.url);
              if (fromUrl) {
                if (fromUrl.season === tS && tE >= fromUrl.epStart && tE <= fromUrl.epEnd) {
                  addEntry(sBoxes[bIdx], row, ep.url);
                }
              } else if (detSeason === tS) {
                var epRange = parseEpisodeRangeFromLabel(ep.label);
                if (epRange && tE >= epRange.start && tE <= epRange.end) {
                  addEntry(sBoxes[bIdx], row, ep.url);
                }
              }
            }
          } else if (row.url && detSeason === tS) {
            var uInfo = parseSeasonEpisodeFromUrl(row.url);
            if (!uInfo || (uInfo.season === tS && tE >= uInfo.epStart && tE <= uInfo.epEnd)) {
              addEntry(sBoxes[bIdx], row, row.url);
            }
          }
        }
      }
    }
    if (candidates.length === 0) {
      var flatBoxes = parsed.boxes || [];
      for (var fb = 0; fb < flatBoxes.length; fb++) {
        var fbItems = flatBoxes[fb].items || [];
        for (var fi = 0; fi < fbItems.length; fi++) {
          var fRow = fbItems[fi];
          if (fRow.isSeriesRow && Array.isArray(fRow.episodes)) {
            for (var fe = 0; fe < fRow.episodes.length; fe++) {
              var fEp = fRow.episodes[fe];
              var fUrlInfo = parseSeasonEpisodeFromUrl(fEp.url);
              if (fUrlInfo) {
                if (fUrlInfo.season === tS && tE >= fUrlInfo.epStart && tE <= fUrlInfo.epEnd) {
                  addEntry(flatBoxes[fb], fRow, fEp.url);
                }
              } else if (tS === 1) {
                var fRange = parseEpisodeRangeFromLabel(fEp.label);
                if (fRange && tE >= fRange.start && tE <= fRange.end) {
                  addEntry(flatBoxes[fb], fRow, fEp.url);
                }
              }
            }
          }
        }
      }
    }
  }

  var skipSizeProbe = isTvQuickJsRuntime();
  var remainingBudget = 5500 - (Date.now() - (startTime || Date.now()));
  var sizes = await Promise.all(
    candidates.map(function (c) {
      if (c.item.size) return Promise.resolve(c.item.size);
      if (skipSizeProbe || remainingBudget < 400) return Promise.resolve('');
      return fetchUrlSize(c.url, remainingBudget);
    })
  );

  var raw = [];
  for (var k = 0; k < candidates.length; k++) {
    var box = candidates[k].box;
    var item = candidates[k].item;
    var url = candidates[k].url;
    var fileSize = sizes[k] || '';

    var qualityTag = detectQualityTag(item.quality, url);
    var codec = detectCodecTags(item.quality, url);
    var extMatch = url.split('?')[0].match(/\.(mkv|mp4|avi)$/i);
    var ext = extMatch ? extMatch[1].toUpperCase() : 'MKV';
    var boxLabel = getBoxLabel(box.type);
    var encoder = (item.encoder || '').trim();
    var showEncoder = encoder && encoder !== 'نامشخص' && encoder.toLowerCase() !== 'unknown' && encoder.toLowerCase() !== 'film2media';

    var techParts = [qualityTag + (codec ? ' ' + codec : '')];
    if (showEncoder) techParts.push(encoder);
    if (fileSize) techParts.push(fileSize);
    techParts.push(ext);
    var techLine = techParts.join(' • ');
    var displayName = boxLabel + ' (F2M)  |  \u200E' + techLine;

    raw.push({
      _boxRank: BOX_RANK[box.type] !== undefined ? BOX_RANK[box.type] : 9,
      _qRank: QUALITY_RANK[qualityTag] !== undefined ? QUALITY_RANK[qualityTag] : 0,
      stream: {
        name: displayName,
        title: techLine,
        description: techLine,
        url: url,
        quality: qualityTag,
        size: fileSize || undefined,
        headers: {
          'User-Agent': UA_HEADERS['User-Agent'],
        },
        provider: 'film2media',
      },
    });
  }

  raw.sort(function (a, b) {
    if (a._boxRank !== b._boxRank) return a._boxRank - b._boxRank;
    return b._qRank - a._qRank;
  });

  return raw.map(function (r) { return r.stream; });
}

async function getStreams(tmdbId, mediaType, season, episode) {
  var startTime = Date.now();
  try {
    var isTv = mediaType === 'tv' || mediaType === 'series';
    var meta = await resolveMeta(tmdbId, mediaType);
    if (!meta.titles || meta.titles.length === 0) return [];

    var cacheKey = (isTv ? 'tv' : 'movie') + ':' + meta.titles[0] + ':' + meta.year;
    var cached = PAGE_CACHE[cacheKey];
    var parsed = null;

    if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
      parsed = cached.parsed;
    } else {
      var post = await findMatchingF2mPost(meta.titles, meta.year, isTv);
      if (!post || !post.link) return [];
      var pageRes = await timedFetch(post.link, { headers: UA_HEADERS }, 11000);
      if (!pageRes) pageRes = await timedFetch(post.link, { headers: UA_HEADERS }, 11000);
      if (!pageRes || !pageRes.ok) return [];
      var html = await pageRes.text();
      parsed = parsePostHtml(html, isTv ? 'tv' : 'movie');
      PAGE_CACHE[cacheKey] = { ts: Date.now(), parsed: parsed };
    }

    return await formatNuvioStreams(
      parsed,
      isTv,
      season !== undefined && season !== null ? season : null,
      episode !== undefined && episode !== null ? episode : null,
      startTime
    );
  } catch (err) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('[Film2Media] Error:', err && err.message ? err.message : err);
    }
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getStreams: getStreams };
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
