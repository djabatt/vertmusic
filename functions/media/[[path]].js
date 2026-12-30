/*
 * /media/*  — byte-range video serving (Cloudflare Pages Function).
 *
 * 1. R2 first: the bucket vertical-music-media is bound as env.MEDIA (wrangler.toml), with the
 *    full-HD encodes at the same paths (/media/wichita-lineman/ep01.mp4 -> key wichita-lineman/ep01.mp4).
 *    R2 reads ranges natively, so a range costs one head() (size, ETag) + one ranged get().
 * 2. Not in R2 (or no binding): the old path below, the static file from the Pages asset store.
 *
 * Pages serves static files with "200 + full body" even when the browser asks for a byte range,
 * and iPhone Safari will only play <video> from a server that answers Range requests with 206.
 * This function fetches the static file from the Pages asset store (env.ASSETS, the Range header
 * removed) and cuts the requested range out of the stream itself:
 *
 *   no Range            200, full body (passes through, ETag / If-None-Match -> 304 still work)
 *   bytes=a-b           206  Content-Range: bytes a-b/total   (b is clamped to the last byte)
 *   bytes=a-            206  a .. last byte
 *   bytes=-n            206  the last n bytes
 *   bad / out of range  416  Content-Range: bytes * /total
 *   several ranges      200  full body (allowed by RFC 9110; browsers never ask for these on video)
 *   If-Range mismatch   200  full body
 *   HEAD                same status and headers, no body
 *
 * The body is never buffered: chunks are read one at a time, skipped until the range starts and
 * cut where it ends. When the range runs to the end of the file (what Safari and Chrome ask for
 * while playing), the rest of the stream is piped natively, with no JS work per chunk, which
 * keeps the function well inside the Workers CPU limit.
 *
 * File sizes: the asset store streams files without Content-Length (and ignores Range), so the
 * size of every video comes from functions/media-sizes.json, written by tools/build.js for the
 * exact files it copies into dist/media/ (generated, gitignored; run the build before deploying).
 * A file missing from that map is served whole (200), without Accept-Ranges.
 *
 * _headers rules do not apply to Function responses, so the caching and robots headers for
 * /media/* are set here (keep them in step with _headers).
 */

const HEADERS = {
  'Accept-Ranges': 'bytes',
  'Cache-Control': 'public, max-age=31536000, immutable',   // URLs carry ?v=<content hash>
  'X-Robots-Tag': 'noindex',                                // private demo: remove at launch
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', vtt: 'text/vtt' };
const PASS = ['etag', 'last-modified'];   // validators copied from the asset response
import SIZES from '../media-sizes.json';   // { "/media/<slug>/<file>": bytes }

export async function onRequest({ request, env }) {
  const method = request.method;
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const url = new URL(request.url);
  const ext = (url.pathname.split('.').pop() || '').toLowerCase();
  const range = request.headers.get('Range');

  if (env.MEDIA) {
    const key = decodeURIComponent(url.pathname.replace(/^\/media\//, ''));
    const obj = key && !key.includes('..') ? await env.MEDIA.head(key) : null;
    if (obj) return fromR2(request, env.MEDIA, key, obj, url, ext);
  }

  // Internal fetch: always a plain GET with no Range and no compression. Conditional headers are
  // only forwarded when there is no Range (then a 304 from the asset store is passed through).
  const inner = new Headers();
  inner.set('Accept-Encoding', 'identity');
  if (!range) for (const h of ['If-None-Match', 'If-Modified-Since']) if (request.headers.get(h)) inner.set(h, request.headers.get(h));
  const asset = await env.ASSETS.fetch(new Request(url.toString(), { method: 'GET', headers: inner }));

  const headers = new Headers(HEADERS);
  for (const h of PASS) { const v = asset.headers.get(h); if (v) headers.set(h, v); }

  if (asset.status === 304) { cancel(asset); return new Response(null, { status: 304, headers }); }
  // Missing file: the asset store may answer with the SPA fallback (index.html, 200), so check the type too.
  const assetType = asset.headers.get('Content-Type') || '';
  if (!asset.ok || /text\/html/i.test(assetType)) {
    cancel(asset);
    headers.set('Content-Type', 'text/plain; charset=utf-8');
    headers.set('Cache-Control', 'no-store');
    headers.delete('Accept-Ranges');
    return new Response(method === 'HEAD' ? null : 'Not found', { status: 404, headers });
  }
  headers.set('Content-Type', TYPES[ext] || assetType || 'application/octet-stream');

  const known = Object.prototype.hasOwnProperty.call(SIZES, url.pathname);
  const total = known ? SIZES[url.pathname] : NaN;
  const full = () => {
    if (method === 'HEAD') { cancel(asset); if (known) headers.set('Content-Length', String(total)); return new Response(null, { status: 200, headers }); }
    if (!known) return new Response(asset.body, { status: 200, headers });
    headers.set('Content-Length', String(total));
    return new Response(asset.body.pipeThrough(new FixedLengthStream(total)), { status: 200, headers });
  };

  // Size unknown (file not in the build's map): serve the whole file, no range support.
  if (!known) { headers.delete('Accept-Ranges'); return full(); }
  if (!range) return full();
  if (!ifRangeMatches(request.headers.get('If-Range'), headers)) return full();

  const r = parseRange(range, total);
  if (r === 'multi') return full();
  if (!r) {
    cancel(asset);
    headers.set('Content-Range', `bytes */${total}`);
    headers.set('Content-Length', '0');
    headers.set('Cache-Control', 'no-store');
    return new Response(null, { status: 416, headers });
  }

  const [start, end] = r;
  const length = end - start + 1;
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', String(length));
  if (method === 'HEAD') { cancel(asset); return new Response(null, { status: 206, headers }); }
  if (start === 0 && end === total - 1) return new Response(asset.body.pipeThrough(new FixedLengthStream(length)), { status: 206, headers });
  return new Response(slice(asset.body, start, end, total, length), { status: 206, headers });
}

/* Serve an R2 object: 200 / 206 / 416 / 304, HEAD, If-Range, Content-Length from the object size. */
async function fromR2(request, bucket, key, obj, url, ext) {
  const method = request.method, total = obj.size;
  const headers = new Headers(HEADERS);
  headers.set('Content-Type', (obj.httpMetadata && obj.httpMetadata.contentType) || TYPES[ext] || 'application/octet-stream');
  headers.set('ETag', obj.httpEtag);
  headers.set('Last-Modified', obj.uploaded.toUTCString());
  // ?v=<hash> URLs never change; a bare URL may point at a re-uploaded file, so it revalidates
  if (!url.searchParams.has('v')) headers.set('Cache-Control', 'no-cache');
  headers.set('X-Media-Source', 'r2');

  const range = request.headers.get('Range');
  const inm = request.headers.get('If-None-Match');
  if (!range && inm && inm.split(',').some(t => t.trim().replace(/^W\//, '') === obj.httpEtag)) return new Response(null, { status: 304, headers });

  const full = async () => {
    headers.set('Content-Length', String(total));
    if (method === 'HEAD') return new Response(null, { status: 200, headers });
    const body = await bucket.get(key);
    return new Response(body.body, { status: 200, headers });
  };
  if (!range || !ifRangeMatches(request.headers.get('If-Range'), headers)) return full();
  const r = parseRange(range, total);
  if (r === 'multi') return full();
  if (!r) {
    headers.set('Content-Range', `bytes */${total}`);
    headers.set('Content-Length', '0');
    headers.set('Cache-Control', 'no-store');
    return new Response(null, { status: 416, headers });
  }
  const [start, end] = r, length = end - start + 1;
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', String(length));
  if (method === 'HEAD') return new Response(null, { status: 206, headers });
  const part = await bucket.get(key, { range: { offset: start, length } });
  return new Response(part.body, { status: 206, headers });
}

/* "bytes=a-b" | "bytes=a-" | "bytes=-n"  ->  [start, end] (inclusive), null if invalid or
   unsatisfiable, 'multi' for several ranges. */
function parseRange(value, total) {
  const m = /^\s*bytes\s*=\s*(.+)$/i.exec(value);
  if (!m) return null;
  const parts = m[1].split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) return 'multi';
  const p = /^(\d*)\s*-\s*(\d*)$/.exec(parts[0] || '');
  if (!p || (p[1] === '' && p[2] === '')) return null;
  if (total === 0) return null;
  let start, end;
  if (p[1] === '') {                       // suffix: the last n bytes
    const n = Number(p[2]);
    if (!(n > 0)) return null;
    start = Math.max(0, total - n);
    end = total - 1;
  } else {
    start = Number(p[1]);
    end = p[2] === '' ? total - 1 : Math.min(Number(p[2]), total - 1);
    if (start >= total || end < start) return null;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
  return [start, end];
}

/* If-Range: an entity tag (strong comparison: a weak tag never matches) or an HTTP date
   (must equal Last-Modified exactly). No If-Range header = the range applies. */
function ifRangeMatches(ifRange, headers) {
  if (!ifRange) return true;
  const v = ifRange.trim();
  if (v.startsWith('"') || v.startsWith('W/')) {
    const etag = headers.get('ETag');
    return !!etag && !v.startsWith('W/') && !etag.startsWith('W/') && v === etag;
  }
  const lm = headers.get('Last-Modified');
  const a = Date.parse(v), b = lm ? Date.parse(lm) : NaN;
  return Number.isFinite(a) && Number.isFinite(b) && a === b;
}

/* Bytes start..end (inclusive) of a stream, without buffering it. FixedLengthStream gives the
   response a real Content-Length (Workers would otherwise send a streamed body chunked). */
function slice(body, start, end, total, length) {
  const { readable, writable } = new FixedLengthStream(length);
  (async () => {
    const reader = body.getReader();
    const writer = writable.getWriter();
    let pos = 0;                              // file offset of the next chunk
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunkStart = pos;
        pos += value.byteLength;
        if (pos <= start) continue;           // still before the range: drop the chunk
        const from = Math.max(0, start - chunkStart);
        const to = Math.min(value.byteLength, end + 1 - chunkStart);
        await writer.write(from === 0 && to === value.byteLength ? value : value.subarray(from, to));
        if (pos > end) { await reader.cancel(); break; }      // range complete: stop reading the file
        if (end === total - 1) {                              // runs to the end: pipe the rest natively
          writer.releaseLock();
          reader.releaseLock();
          await body.pipeTo(writable);
          return;
        }
      }
      await writer.close();
    } catch (e) {
      try { await writer.abort(e); } catch (_) { /* already closed */ }
    }
  })();
  return readable;
}

function cancel(res) { try { res.body && res.body.cancel(); } catch (_) { /* nothing to cancel */ } }
