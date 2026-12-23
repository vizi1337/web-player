'use strict';

function normalizeText(str) {
  return (str || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-zа-я0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenOverlap(a, b) {
  const ta = normalizeText(a).split(' ').filter(Boolean);
  const tb = new Set(normalizeText(b).split(' ').filter(Boolean));
  if (!ta.length || !tb.size) return 0;
  let hits = 0;
  for (const w of ta) {
    if (tb.has(w) || [...tb].some(x => x.includes(w) || w.includes(x))) hits++;
  }
  return hits / ta.length;
}

const BAD_VARIANT_RE = /(slowed|reverb|sped up|nightcore|remix|cover|karaoke|instrumental|8d audio|bass boost|mashup|flip|re-boot)/i;

function scoreCandidate({ candTitle, candArtist, candDurSec, reqTitle, reqArtist, reqDurSec }) {
  const nReqTitle = normalizeText(reqTitle);
  const nCandTitle = normalizeText(candTitle);
  const nReqArtist = normalizeText(reqArtist);
  const combinedCand = `${candArtist || ''} ${candTitle || ''}`;

  const titleOverlap = tokenOverlap(reqTitle, candTitle);
  const exactTitle = nReqTitle && (nCandTitle === nReqTitle || nCandTitle.includes(nReqTitle));

  // Hard guard: never match a totally different song title!
  if (!exactTitle && titleOverlap < 0.45) return -999;

  let score = exactTitle ? 140 : Math.round(titleOverlap * 110);

  // Artist check
  const artistOverlap = tokenOverlap(reqArtist, combinedCand);
  if (nReqArtist) {
    if (artistOverlap >= 0.5) score += 90;
    else if (artistOverlap > 0) score += 35;
    else score -= 80;
  }

  // Duration closeness check (prevents live sets, loops, 1h mixes, snippets)
  if (reqDurSec > 0 && candDurSec > 0) {
    const diff = Math.abs(candDurSec - reqDurSec);
    if (diff <= 6) score += 75;
    else if (diff <= 15) score += 40;
    else if (diff <= 30) score += 10;
    else if (diff > 60) score -= 90;
    else score -= 35;
  }

  // Penalize unwanted slowed/remix/cover variants unless explicitly requested
  if (BAD_VARIANT_RE.test(candTitle) && !BAD_VARIANT_RE.test(reqTitle)) {
    score -= 85;
  }

  return score;
}

function parseArtistTitleForAudio(artist, title) {
  let cleanTitle = String(title || '')
    .replace(/\s*[\(\[]\s*(?:feat\.?|ft\.?|with|remaster\w*|deluxe\w*|bonus\s*track|single\s*version|album\s*version|explicit|clean|official\s*(?:audio|video|lyric\w*))[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*-\s*(?:\d{4}\s*)?(?:remaster\w*|single\s*version|radio\s*edit|bonus\s*track)\s*$/i, '')
    .replace(/\s*\[.*?\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  let cleanArtist = String(artist || '').split(',')[0].trim();

  // SoundCloud reposters frequently put "Real Artist - Track Title" inside the title
  const dash = cleanTitle.match(/^(.{2,42}?)\s+[-–—]\s+(.{2,})$/);
  if (dash) {
    cleanArtist = dash[1].trim();
    cleanTitle = dash[2].trim();
  }
  return { artist: cleanArtist, title: cleanTitle };
}

module.exports = {
  normalizeText,
  tokenOverlap,
  BAD_VARIANT_RE,
  scoreCandidate,
  parseArtistTitleForAudio
};
