/*
 * Every request: the pages.dev addresses (the project's vertical-music-watch.pages.dev and every
 * deployment-hash URL like 3beea04c.vertical-music-watch.pages.dev) answer with a permanent
 * redirect to the custom domain, same path and query. Any other host (watch.verticalmusic.ai,
 * local dev) passes straight through to the static files and the /media/* Function, untouched.
 */
const TARGET = 'https://watch.verticalmusic.ai';

export function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.hostname.endsWith('.pages.dev')) return Response.redirect(TARGET + url.pathname + url.search, 301);
  return next();
}
