// WEB Player — Optional Self-Hosted Cloudflare Worker Relay with Edge Caching for Cover Art
// Deploy your own free Cloudflare Worker if you want a personal Relay.

const ALLOWED_SUFFIXES = [
  'soundcloud.com',
  'sndcdn.com',
  'soundcloud.cloud',
  'youtube.com',
  'youtu.be',
  'googlevideo.com',
  'ytimg.com',
  'ggpht.com',
  'spotify.com',
  'scdn.co',
  'deezer.com',
  'dzcdn.net',
  'lrclib.net',
  'musixmatch.com',
  'music.163.com'
];

const STATIC_IMAGE_HOSTS = [
  'i1.sndcdn.com',
  'i2.sndcdn.com',
  'i3.sndcdn.com',
  'i4.sndcdn.com',
  'dzcdn.net',
  'ytimg.com',
  'ggpht.com',
  'googleusercontent.com',
  'scdn.co'
];

const FORWARD_HEADERS = [
  'user-agent',
  'range',
  'accept',
  'accept-language',
  'content-type',
  'origin',
  'referer',
  'x-youtube-client-name',
  'x-youtube-client-version',
  'x-goog-visitor-id'
];

function isStaticCoverHost(host) {
  return STATIC_IMAGE_HOSTS.some(s => host === s || host.endsWith('.' + s));
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': '*'
        }
      });
    }

    const url = new URL(request.url);
    if (url.searchParams.has('ping')) {
      return new Response('ok', {
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }
      });
    }

    const target = url.searchParams.get('url');
    if (!target) {
      return new Response('WEB Relay ready. Pass ?url=...', { status: 200 });
    }

    let parsed;
    try {
      parsed = new URL(target);
    } catch {
      return new Response('Invalid url', { status: 400 });
    }

    const host = parsed.hostname.toLowerCase();
    const ok = ALLOWED_SUFFIXES.some(s => host === s || host.endsWith('.' + s));
    if (!ok) {
      return new Response('Host not allowed', { status: 403 });
    }

    const fwdHeaders = new Headers();
    for (const key of FORWARD_HEADERS) {
      const val = request.headers.get(key);
      if (val) fwdHeaders.set(key, val);
    }

    const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
    const isCover = !hasBody && isStaticCoverHost(host) && !request.headers.get('range');

    const upstream = await fetch(parsed.toString(), {
      method: request.method,
      headers: fwdHeaders,
      body: hasBody ? request.body : undefined,
      redirect: 'follow',
      cf: isCover ? { cacheTtl: 86400, cacheEverything: true } : undefined
    });

    const outHeaders = new Headers(upstream.headers);
    outHeaders.set('Access-Control-Allow-Origin', '*');
    outHeaders.delete('content-security-policy');
    if (isCover && upstream.ok) {
      outHeaders.set('Cache-Control', 'public, max-age=86400');
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders
    });
  }
};
