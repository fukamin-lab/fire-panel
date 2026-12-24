export function tokyoParts(timestamp = Date.now()) {
  const date = new Date(timestamp + 9 * 60 * 60 * 1000);
  return { day: date.toISOString().slice(0, 10), hour: date.getUTCHours(), minute: date.getUTCMinutes(), month: date.getUTCMonth() + 1, date: date.getUTCDate(), weekday: date.getUTCDay() };
}
export function todayHours(data, timestamp = Date.now()) {
  return data.hourly.filter(hour => hour.time.slice(0, 10) === tokyoParts(timestamp).day);
}
export function isUsable(data, timestamp = Date.now()) {
  return Boolean(data && data.daily[0].date === tokyoParts(timestamp).day && timestamp - Date.parse(data.fetchedAt) < 6 * 60 * 60 * 1000);
}
export function condition(code, isDay = true) {
  if (code === 0 || code === 1) return { label: code === 0 ? '快晴' : '晴れ', icon: isDay ? 'sun' : 'moon' };
  if (code === 2) return { label: '晴れ時々くもり', icon: isDay ? 'partly' : 'night-cloud' };
  if (code === 3) return { label: 'くもり', icon: 'cloud' };
  if (code === 45 || code === 48) return { label: '霧', icon: 'fog' };
  if ([51, 53, 55, 56, 57].includes(code)) return { label: '霧雨', icon: 'rain' };
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { label: code === 65 || code === 82 ? '強い雨' : '雨', icon: 'rain' };
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: '雪', icon: 'snow' };
  if ([95, 96, 99].includes(code)) return { label: '雷雨', icon: 'storm' };
  return { label: '天気情報なし', icon: 'unknown' };
}
let iconId = 0;
export function weatherIcon(kind, compact = false) {
  const id = `w${++iconId}`;
  const sun = `<g><circle cx="60" cy="55" r="43" fill="url(#${id}glow)"/><g stroke="#ffce70" stroke-width="1.5" stroke-linecap="round" opacity=".55"><path d="M60 13v10M60 87v10M18 55h10M92 55h10M30 25l7 7M83 78l7 7M30 85l7-7M83 32l7-7"/></g><circle cx="60" cy="55" r="27" fill="url(#${id}sun)" stroke="#ffe7ac" stroke-width="1.5"/></g>`;
  const moon = '<path d="M77 22c-26-4-47 15-44 40 3 23 28 37 49 26 8-4 14-11 17-20-19 7-38-4-40-22-1-11 6-21 18-24Z" fill="#e1e9ec" stroke="#f1f4ed" stroke-width="1.2"/><g fill="#c3e0f0"><path d="m96 23 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"/><circle cx="111" cy="48" r="1.5"/></g>';
  const cloud = `<path d="M27 88c-13 0-18-10-14-19 3-7 10-10 17-9 1-16 15-26 29-22 11 2 17 10 19 19 11-7 26 1 26 14 14-1 21 16 10 25-4 3-8 3-14 3H32c-8 0-11-5-5-11Z" fill="url(#${id}cloud)" stroke="#dbe6ec" stroke-opacity=".38" stroke-width="1"/>`;
  let drawing = kind === 'sun' ? sun : kind === 'moon' ? moon : '';
  if (kind === 'partly') drawing = `<g transform="translate(9 -8)">${sun}</g><g transform="translate(-4 10) scale(.94)">${cloud}</g>`;
  if (kind === 'night-cloud') drawing = `<g transform="translate(15 -10) scale(.85)">${moon}</g>${cloud}`;
  if (['cloud', 'rain', 'snow', 'fog', 'storm'].includes(kind)) drawing = `<g transform="translate(0 -8)">${cloud}</g>`;
  if (kind === 'rain' || kind === 'storm') drawing = '<path d="M15 76a49 49 0 0 1 98 0Q89 58 64 76Q39 58 15 76" fill="#46baff"/><path d="M64 26v-5M64 76v28a11 11 0 0 1-22 0" fill="none" stroke="#9de4ff" stroke-width="7" stroke-linecap="round"/>';
  if (kind === 'storm') drawing += '<path d="m68 78-15 23h12l-6 17 25-28H71l8-12Z" fill="#ffce6e"/>';
  if (kind === 'snow') drawing = '<g stroke="#dfceff" stroke-width="6" stroke-linecap="round" fill="none">' + [0,60,120,180,240,300].map(angle => `<path transform="rotate(${angle} 64 71)" d="M64 71V26M49 36l15 14 15-14"/>`).join('') + '</g>';
  if (kind === 'fog') drawing += '<g stroke="#aabec9" stroke-width="3" stroke-linecap="round"><path d="M21 96h89M31 105h70M43 114h49"/></g>';
  if (kind === 'unknown') drawing = '<text x="64" y="85" text-anchor="middle" font-size="60" fill="#bac9cf">—</text>';
  const box = !compact || ['night-cloud', 'partly'].includes(kind) ? '0 0 128 128' : kind === 'sun' ? '16 10 90 90' : kind === 'moon' ? '25 15 90 85' : '4 22 124 100';
  return `<svg viewBox="${box}" aria-hidden="true"><defs><radialGradient id="${id}glow"><stop stop-color="#ffbd45" stop-opacity=".36"/><stop offset="1" stop-color="#ffbd45" stop-opacity="0"/></radialGradient><radialGradient id="${id}sun" cx="38%" cy="30%"><stop stop-color="#ffedaa"/><stop offset=".55" stop-color="#ffd565"/><stop offset="1" stop-color="#ffb641"/></radialGradient><linearGradient id="${id}cloud" x2=".3" y2="1"><stop stop-color="#f1f7fb"/><stop offset=".46" stop-color="#c8dce8"/><stop offset="1" stop-color="#7996ad"/></linearGradient></defs>${drawing}</svg>`;
}
export const drop = '<svg viewBox="0 0 20 26" aria-hidden="true"><path d="M10 0C8 6 1 13 1 17a9 9 0 0 0 18 0C19 13 12 6 10 0Z"/></svg>';
export const temperature = value => typeof value === 'number' && Number.isFinite(value) ? Math.round(value) + '°' : '—';
export const percentage = value => typeof value === 'number' && Number.isFinite(value) ? Math.round(value) + '%' : '—';
