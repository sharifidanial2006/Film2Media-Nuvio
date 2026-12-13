/**
 * Core Film2Media (myf2ms.top) scraper & Stremio/Nuvio formatting helpers.
 * Pure Web Fetch API — zero Node-only dependencies so it runs on Node.js,
 * Cloudflare Workers, Vercel Edge/Serverless, and JS runtimes.
 */

export const DEFAULT_F2M_BASE = 'https://www.myf2ms.top';
export const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
export const TMDB_BASE = 'https://api.themoviedb.org/3';
export const DEFAULT_TMDB_KEY = '439c478a771f35c05022f9feabcca01c';

export const F2M_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8',
};

const PERSIAN_ORDINALS = new Map([
  ['اول', 1], ['یکم', 1],
  ['دوم', 2],
  ['سوم', 3],
  ['چهارم', 4],
  ['پنجم', 5],
  ['ششم', 6],
  ['هفتم', 7],
  ['هشتم', 8],
  ['نهم', 9],
  ['دهم', 10],
  ['یازدهم', 11],
  ['دوازدهم', 12],
  ['سیزدهم', 13],
  ['چهاردهم', 14],
  ['پانزدهم', 15],
  ['شانزدهم', 16],
  ['هفدهم', 17],
  ['هجدهم', 18],
  ['نوزدهم', 19],
  ['بیستم', 20],
  ['بیست و یکم', 21],
  ['بیست و دوم', 22],
  ['بیست و سوم', 23],
  ['بیست و چهارم', 24],
  ['بیست و پنجم', 25],
  ['بیست و ششم', 26],
  ['بیست و هفتم', 27],
  ['بیست و هشتم', 28],
  ['بیست و نهم', 29],
  ['سی ام', 30], ['سی‌ام', 30],
]);

export function toEnglishDigits(str = '') {
  return String(str)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
}

export function decodeHtml(str = '') {
  return String(str)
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

export function normalizeMatchText(s = '') {
  return toEnglishDigits(s)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyBoxType(cls = '', title = '') {
  const combined = `${cls} ${title}`.toLowerCase();
  if (combined.includes('dubbled') || combined.includes('دوبله')) return 'dub';
  if (combined.includes('hardsub') || combined.includes('چسبیده') || combined.includes('زیرنویس')) return 'sub';
  return 'orig';
}

export function getBoxLabel(boxType) {
  if (boxType === 'dub') return 'دوبله فارسی';
  if (boxType === 'sub') return 'زیرنویس چسبیده';
  return 'نسخه اصلی';
}

export function parseSeasonNumber(text = '') {
  const clean = toEnglishDigits(decodeHtml(text)).replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();
  const numMatch = clean.match(/(?:فصل|season|s)\s*(\d{1,2})/i) || clean.match(/\b(\d{1,2})\b/);
  if (numMatch) return parseInt(numMatch[1], 10);

  for (const [word, n] of [...PERSIAN_ORDINALS.entries()].sort((a, b) => b[0].length - a[0].length)) {
    if (clean.includes(word)) return n;
  }
  return null;
}

export function parseSeasonEpisodeFromUrl(url = '') {
  const cleanUrl = String(url).split('?')[0];
  const multiMatch = cleanUrl.match(/[.\s_/-]S(\d{1,2})E(\d{1,3})(?:-?E?(\d{1,3}))?(?:[.\s_-]|$)/i);
  if (!multiMatch) return null;
  const season = parseInt(multiMatch[1], 10);
  const epStart = parseInt(multiMatch[2], 10);
  const epEnd = multiMatch[3] ? parseInt(multiMatch[3], 10) : epStart;
  return {
    season,
    epStart,
    epEnd: epEnd >= epStart && epEnd - epStart <= 10 ? epEnd : epStart,
  };
}

export function parseEpisodeRangeFromLabel(label = '') {
  const clean = toEnglishDigits(label);
  const rangeMatch = clean.match(/(?:قسمت|episode|ep|e)\s*0*(\d{1,3})\s*(?:تا|[-–])\s*0*(\d{1,3})/i);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    return { start, end: end >= start && end - start <= 10 ? end : start };
  }
  const m = clean.match(/(?:قسمت|episode|ep|e)\s*0*(\d{1,3})/i) || clean.match(/\b0*(\d{1,3})\b/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return { start: n, end: n };
}

export function parseEpisodeNumberFromLabel(label = '') {
  const r = parseEpisodeRangeFromLabel(label);
  return r ? r.start : null;
}

export function detectQualityTag(qualityText = '', url = '') {
  const combined = `${qualityText} ${url}`.toLowerCase();
  if (/2160p|4k|uhd/.test(combined)) return '2160p';
  if (/1080p/.test(combined)) return '1080p';
  if (/720p/.test(combined)) return '720p';
  if (/480p/.test(combined)) return '480p';
  if (/360p/.test(combined)) return '360p';
  return 'HD';
}

export function detectCodecTags(qualityText = '', url = '') {
  const combined = `${qualityText} ${url}`;
  const tags = [];
  if (/x265|hevc/i.test(combined)) tags.push('x265');
  else if (/x264/i.test(combined)) tags.push('x264');
  if (/10bit/i.test(combined)) tags.push('10bit');

  // Prefer the actual video filename in URL for source tag before falling back to box text
  const urlSource = url.split('?')[0];
  if (/bluray/i.test(urlSource)) tags.push('BluRay');
  else if (/web-?dl/i.test(urlSource)) tags.push('WEB-DL');
  else if (/webrip/i.test(urlSource)) tags.push('WEBRip');
  else if (/hdrip/i.test(urlSource)) tags.push('HDRip');
  else if (/hdtv/i.test(urlSource)) tags.push('HDTV');
  else if (/bluray/i.test(qualityText)) tags.push('BluRay');
  else if (/web-?dl/i.test(qualityText)) tags.push('WEB-DL');
  else if (/webrip/i.test(qualityText)) tags.push('WEBRip');
  else if (/hdrip/i.test(qualityText)) tags.push('HDRip');
  else if (/hdtv/i.test(qualityText)) tags.push('HDTV');

  return tags.join(' • ');
}

export function extractFilename(url = '') {
  try {
    const noQuery = url.split('?')[0];
    const parts = noQuery.split('/');
    return decodeURIComponent(parts[parts.length - 1] || 'video.mkv');
  } catch {
    return 'video.mkv';
  }
}

export function parseDownloadLists(fragment) {
  const boxes = [];
  const listRegex =
    /<div class="download-list([^"]*)">[\s\S]*?<p class="title"><span>([\s\S]*?)<\/span><\/p>\s*<ul>([\s\S]*?)<\/ul>/gi;
  let match;
  while ((match = listRegex.exec(fragment)) !== null) {
    const boxClass = match[1].trim();
    const boxTitle = decodeHtml(match[2]);
    const boxType = classifyBoxType(boxClass, boxTitle);
    const ulHtml = match[3];
    const items = [];

    const liParts = ulHtml.split(/<li(?:\s+[^>]*)?>/i).slice(1);
    for (const liRaw of liParts) {
      const li = liRaw.split(/<\/li>/i)[0] || liRaw;
      const quality = decodeHtml(li.match(/<span class="text"[^>]*>([\s\S]*?)<\/span>/i)?.[1] || '');
      const encoderRaw = li.match(/انکودر\s*:\s*<\/span>([^<]+)/i)?.[1] || '';
      const encoder = decodeHtml(encoderRaw) || 'نامشخص';

      if (li.includes('series-downloaditems')) {
        const episodes = [];
        const epRegex = /<a[^>]+href="(https?:\/\/[^"]+\.(?:mkv|mp4|avi)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
        let epMatch;
        while ((epMatch = epRegex.exec(li)) !== null) {
          const url = decodeHtml(epMatch[1]);
          const label = decodeHtml(epMatch[2]);
          if (label && !url.includes('KMPlayer')) {
            episodes.push({ label, url });
          }
        }
        if (episodes.length > 0) {
          items.push({
            quality: quality || 'نامشخص',
            encoder,
            isSeriesRow: true,
            episodes,
          });
        }
      } else {
        const dlMatch =
          li.match(/<a[^>]+href="(https?:\/\/[^"]+\.(?:mkv|mp4|avi|mka)[^"]*)"[^>]*download/i) ||
          li.match(/<a[^>]+href="(https?:\/\/[^"]+\.(?:mkv|mp4|avi|mka)[^"]*)"[^>]*>[\s\S]*?دانلود مستقیم/i);
        if (dlMatch) {
          const url = decodeHtml(dlMatch[1]);
          const isAudio = /\.mka(\?|$)/i.test(url) || quality.includes('صوت');
          if (!isAudio) {
            items.push({
              quality: quality || 'نامشخص',
              encoder,
              url,
            });
          }
        }
      }
    }

    if (items.length > 0) {
      boxes.push({
        type: boxType,
        title: boxTitle,
        items,
      });
    }
  }
  return boxes;
}

export function parsePostHtml(html, mediaType) {
  const seasons = [];
  const seasonParts = html.split(/<div class="download-season[^"]*">/i).slice(1);
  if (seasonParts.length > 0) {
    for (let i = 0; i < seasonParts.length; i++) {
      const part = seasonParts[i];
      const btnText = decodeHtml(part.match(/<button[^>]*>([\s\S]*?)<\/button>/i)?.[1] || `فصل ${i + 1}`);
      const boxes = parseDownloadLists(part);
      if (boxes.length > 0) {
        seasons.push({
          title: btnText,
          seasonNumber: parseSeasonNumber(btnText),
          boxes,
        });
      }
    }
  }

  if (seasons.length > 0) {
    return { kind: 'series', seasons, boxes: [] };
  }

  const boxes = parseDownloadLists(html);
  return { kind: mediaType === 'series' ? 'series' : 'movie', seasons: [], boxes };
}

export function extractEnglishTitleAndYear(wpTitle = '', slug = '') {
  const decoded = toEnglishDigits(decodeHtml(wpTitle));
  const yearMatch = decoded.match(/\b(19\d{2}|20\d{2})\b/) || String(slug).match(/\b(19\d{2}|20\d{2})\b/);
  const year = yearMatch ? yearMatch[1] : '';

  // Remove Persian prefixes/suffixes and extract main Latin title run
  const latinMatches = decoded.match(/[A-Za-z0-9][A-Za-z0-9\s:.'’!&+\-–—/]{1,}/g) || [];
  let best = latinMatches
    .map((m) => m.replace(/\b(19\d{2}|20\d{2})\b/g, '').replace(/\s+/g, ' ').trim())
    .filter((m) => m.length >= 2 && !/^(HD|4K|1080p|720p|WEB|DL|BluRay)$/i.test(m))
    .sort((a, b) => b.length - a.length)[0] || '';

  if (!best && slug) {
    best = slug
      .replace(/-(?:farsi-dubbed|farsi-sub|dubbed|subbed|19\d{2}|20\d{2}).*$/i, '')
      .replace(/-/g, ' ')
      .trim();
  }

  return { enTitle: best || decoded, year };
}

async function safeFetch(url, options = {}) {
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(url, options);
      return res;
    } catch {
      if (i === 1) return null;
    }
  }
  return null;
}

export function scoreCandidatePost(post, targetTitles, year) {
  const rawTitle = decodeHtml(post?.title?.rendered || '');
  const { enTitle, year: postYear } = extractEnglishTitleAndYear(rawTitle, post?.slug || '');
  const normFull = normalizeMatchText(rawTitle);
  const normEn = normalizeMatchText(enTitle);

  let best = -100;
  for (const t of targetTitles) {
    const cleanT = normalizeMatchText(t);
    if (!cleanT) continue;

    let score = 0;
    if (normEn === cleanT) score += 30;
    else if (normEn.includes(cleanT) || cleanT.includes(normEn)) score += 14;
    else if (normFull.includes(cleanT)) score += 12;

    const words = cleanT.split(' ').filter((w) => w.length > 2 || cleanT.length <= 5);
    let matchedWords = 0;
    for (const w of words) {
      if (normFull.includes(w)) {
        score += 2;
        matchedWords++;
      }
    }
    if (words.length > 0 && matchedWords === words.length) {
      score += 5;
    }

    if (year && postYear) {
      const diff = Math.abs(parseInt(year, 10) - parseInt(postYear, 10));
      if (diff === 0) score += 8;
      else if (diff === 1) score += 2;
      else if (diff >= 3) score -= 6;
    } else if (year && rawTitle.includes(String(year))) {
      score += 8;
    }

    if (score > best) best = score;
  }

  return best;
}

export async function findMatchingF2mPost(titles, year, type, baseUrl = DEFAULT_F2M_BASE) {
  const titleList = (Array.isArray(titles) ? titles : [titles])
    .map((t) => String(t || '').trim())
    .filter(Boolean);
  if (titleList.length === 0) return null;

  const primaryEndpoint = type === 'series' ? 'series' : 'posts';
  const secondaryEndpoint = type === 'series' ? 'posts' : 'series';

  for (const endpoint of [primaryEndpoint, secondaryEndpoint]) {
    for (const title of titleList.slice(0, 3)) {
      const cleanQuery = title.replace(/[:\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
      const searchUrl = `${baseUrl}/wp-json/wp/v2/${endpoint}?search=${encodeURIComponent(cleanQuery)}&per_page=8&_fields=id,title,link,slug`;
      const res = await safeFetch(searchUrl, { headers: F2M_HEADERS });
      if (!res || !res.ok) continue;

      let posts;
      try {
        posts = await res.json();
      } catch {
        continue;
      }
      if (!Array.isArray(posts) || posts.length === 0) continue;

      let bestPost = null;
      let bestScore = -100;
      for (const p of posts) {
        const s = scoreCandidatePost(p, titleList, year);
        if (s > bestScore) {
          bestScore = s;
          bestPost = p;
        }
      }

      if (bestPost && bestScore >= 4) {
        return bestPost;
      }
    }
  }
  return null;
}

const QUALITY_RANK = { '2160p': 5, '1080p': 4, '720p': 3, '480p': 2, '360p': 1, HD: 0 };
const BOX_RANK = { dub: 0, sub: 1, orig: 2 };

function sortStreams(list) {
  return list.sort((a, b) => {
    const boxDiff = (BOX_RANK[a.boxType] ?? 9) - (BOX_RANK[b.boxType] ?? 9);
    if (boxDiff !== 0) return boxDiff;
    return (QUALITY_RANK[b.qualityTag] ?? 0) - (QUALITY_RANK[a.qualityTag] ?? 0);
  });
}

function buildStreamEntry(box, item, url, episodeLabel = '') {
  const qualityTag = detectQualityTag(item.quality, url);
  const codec = detectCodecTags(item.quality, url);
  const filename = extractFilename(url);
  const extMatch = filename.match(/\.(mkv|mp4|avi)$/i);
  const ext = extMatch ? extMatch[1].toUpperCase() : 'MKV';

  return {
    url,
    boxType: box.type,
    boxLabel: getBoxLabel(box.type),
    boxTitle: box.title,
    quality: item.quality,
    qualityTag,
    encoder: item.encoder,
    codec,
    ext,
    filename,
    episodeLabel,
  };
}

export function extractStreamsFromParsed(parsed, { season = null, episode = null } = {}) {
  const results = [];
  const seen = new Set();

  const pushUnique = (entry) => {
    if (!entry?.url || seen.has(entry.url)) return;
    seen.add(entry.url);
    results.push(entry);
  };

  // Movie or single-box layout
  if (season === null || episode === null) {
    for (const box of parsed.boxes || []) {
      for (const item of box.items || []) {
        if (item.url) {
          pushUnique(buildStreamEntry(box, item, item.url));
        }
      }
    }
    return sortStreams(results);
  }

  const targetSeason = parseInt(season, 10);
  const targetEpisode = parseInt(episode, 10);

  // Series with explicit season accordions
  if (Array.isArray(parsed.seasons) && parsed.seasons.length > 0) {
    for (let idx = 0; idx < parsed.seasons.length; idx++) {
      const seasonObj = parsed.seasons[idx];
      const detectedSeason = seasonObj.seasonNumber || idx + 1;

      for (const box of seasonObj.boxes || []) {
        for (const item of box.items || []) {
          if (item.isSeriesRow && Array.isArray(item.episodes)) {
            for (const ep of item.episodes) {
              const fromUrl = parseSeasonEpisodeFromUrl(ep.url);
              if (fromUrl) {
                if (fromUrl.season === targetSeason && targetEpisode >= fromUrl.epStart && targetEpisode <= fromUrl.epEnd) {
                  pushUnique(buildStreamEntry(box, item, ep.url, ep.label));
                }
              } else if (detectedSeason === targetSeason) {
                const epRange = parseEpisodeRangeFromLabel(ep.label);
                if (epRange && targetEpisode >= epRange.start && targetEpisode <= epRange.end) {
                  pushUnique(buildStreamEntry(box, item, ep.url, ep.label));
                }
              }
            }
          } else if (item.url && detectedSeason === targetSeason) {
            const fromUrl = parseSeasonEpisodeFromUrl(item.url);
            if (!fromUrl || (fromUrl.season === targetSeason && targetEpisode >= fromUrl.epStart && targetEpisode <= fromUrl.epEnd)) {
              pushUnique(buildStreamEntry(box, item, item.url));
            }
          }
        }
      }
    }
  }

  // Series fallback when boxes are directly on the post (no .download-season wrapper)
  if (results.length === 0 && Array.isArray(parsed.boxes)) {
    for (const box of parsed.boxes) {
      for (const item of box.items || []) {
        if (item.isSeriesRow && Array.isArray(item.episodes)) {
          for (const ep of item.episodes) {
            const fromUrl = parseSeasonEpisodeFromUrl(ep.url);
            if (fromUrl) {
              if (fromUrl.season === targetSeason && targetEpisode >= fromUrl.epStart && targetEpisode <= fromUrl.epEnd) {
                pushUnique(buildStreamEntry(box, item, ep.url, ep.label));
              }
            } else {
              const epRange = parseEpisodeRangeFromLabel(ep.label);
              if (targetSeason === 1 && epRange && targetEpisode >= epRange.start && targetEpisode <= epRange.end) {
                pushUnique(buildStreamEntry(box, item, ep.url, ep.label));
              }
            }
          }
        }
      }
    }
  }

  return sortStreams(results);
}

const POST_CACHE = new Map();
const POST_CACHE_TTL_MS = 10 * 60 * 1000;

function getCachedParsedPost(key) {
  const entry = POST_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() > entry.exp) {
    POST_CACHE.delete(key);
    return null;
  }
  return entry.val;
}

function setCachedParsedPost(key, val) {
  if (POST_CACHE.size >= 80) {
    const oldest = POST_CACHE.keys().next().value;
    if (oldest) POST_CACHE.delete(oldest);
  }
  POST_CACHE.set(key, { val, exp: Date.now() + POST_CACHE_TTL_MS });
}

export async function scrapeFilm2MediaStreams({
  titles,
  year = '',
  mediaType = 'movie',
  season = null,
  episode = null,
  baseUrl = DEFAULT_F2M_BASE,
}) {
  const type = mediaType === 'tv' || mediaType === 'series' ? 'series' : 'movie';
  const post = await findMatchingF2mPost(titles, year, type, baseUrl);
  if (!post?.link) {
    return { found: false, postTitle: '', postUrl: '', streams: [] };
  }

  let parsed = getCachedParsedPost(post.link);
  if (!parsed) {
    const pageRes = await safeFetch(post.link, { headers: F2M_HEADERS });
    if (!pageRes || !pageRes.ok) {
      return { found: false, postTitle: decodeHtml(post.title?.rendered || ''), postUrl: post.link, streams: [] };
    }
    const html = await pageRes.text();
    parsed = parsePostHtml(html, type);
    setCachedParsedPost(post.link, parsed);
  }

  const streams = extractStreamsFromParsed(parsed, {
    season: type === 'series' ? season : null,
    episode: type === 'series' ? episode : null,
  });

  return {
    found: streams.length > 0,
    postId: post.id,
    postTitle: decodeHtml(post.title?.rendered || ''),
    postUrl: post.link,
    streams,
  };
}

export async function scrapeFilm2MediaByPostId(postId, mediaType = 'movie', season = null, episode = null, baseUrl = DEFAULT_F2M_BASE) {
  const endpoint = mediaType === 'series' || mediaType === 'tv' ? 'series' : 'posts';
  let res = await safeFetch(`${baseUrl}/wp-json/wp/v2/${endpoint}/${postId}`, { headers: F2M_HEADERS });
  if (!res || !res.ok) {
    const alt = endpoint === 'series' ? 'posts' : 'series';
    res = await safeFetch(`${baseUrl}/wp-json/wp/v2/${alt}/${postId}`, { headers: F2M_HEADERS });
  }
  if (!res || !res.ok) return { found: false, streams: [], post: null };

  const post = await res.json();
  if (!post?.link) return { found: false, streams: [], post: null };

  const pageRes = await safeFetch(post.link, { headers: F2M_HEADERS });
  if (!pageRes || !pageRes.ok) return { found: false, streams: [], post };

  const html = await pageRes.text();
  const parsed = parsePostHtml(html, mediaType);
  const streams = extractStreamsFromParsed(parsed, { season, episode });

  return {
    found: streams.length > 0,
    post,
    parsed,
    postTitle: decodeHtml(post.title?.rendered || ''),
    postUrl: post.link,
    streams,
  };
}
