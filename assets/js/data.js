/* Series data: series.json is generated from series/<slug>/series.md by tools/build.js. */
let DATA = null;

export async function load() {
  const res = await fetch('series.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`series.json: HTTP ${res.status}`);
  DATA = await res.json();
  return DATA;
}

export const allSeries = () => DATA.series;
export const liveSeries = () => DATA.series.filter(s => s.status === 'live');

/* Only live series can be played or opened. */
export const getSeries = slug => DATA.series.find(s => s.slug === slug && s.status === 'live') || null;
export const getEpisode = (slug, i) => { const s = getSeries(slug); return s ? s.episodes[i] || null : null; };
export const featured = () => getSeries(DATA.featured) || liveSeries()[0] || null;
/* Home layout from the build (HOME_LAYOUT): "buttons" (default) or "cards". */
/* "Coming Soon" card at the end of the cards-layout rail (SHOW_COMING_SOON at build time; off by default). */
export const comingSoon = () => DATA.comingSoon === true;
export const layout = () => (DATA.layout === 'cards' ? 'cards' : 'buttons');
