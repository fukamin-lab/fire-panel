const MINUTE = 60_000;
const CACHE_MS = 10 * MINUTE;
const MAX_STALE_MS = 6 * 60 * MINUTE;

// The built-in location is a public landmark, so a fresh checkout never
// carries a private place. A personal location belongs in the local,
// untracked .runtime/weather-location.json: the PC server reads it via
// loadWeatherLocation, and the app build embeds the same values as
// weather-location.js, which sets globalThis.FIRE_WEATHER_LOCATION
// before this module loads.
export const DEFAULT_WEATHER_LOCATION = Object.freeze({ name: '東京都千代田区', area: '東京駅周辺', latitude: 35.6812, longitude: 139.7671, timezone: 'Asia/Tokyo' });

export function isValidWeatherLocation(candidate) {
  if (!candidate || typeof candidate !== 'object') return false;
  const { name, area, latitude, longitude, timezone } = candidate;
  return typeof name === 'string' && name.trim().length > 0 && name.length <= 50 &&
    typeof area === 'string' && area.trim().length > 0 && area.length <= 50 &&
    typeof latitude === 'number' && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
    typeof longitude === 'number' && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180 &&
    typeof timezone === 'string' && timezone.trim().length > 0 && timezone.length <= 50;
}

export function resolveWeatherLocation(candidate) {
  if (!isValidWeatherLocation(candidate)) return DEFAULT_WEATHER_LOCATION;
  const { name, area, latitude, longitude, timezone } = candidate;
  return Object.freeze({ name, area, latitude, longitude, timezone });
}

export const WEATHER_LOCATION = resolveWeatherLocation(globalThis.FIRE_WEATHER_LOCATION);

export function buildWeatherUrl(location = WEATHER_LOCATION) {
  return 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
    latitude: String(location.latitude), longitude: String(location.longitude),
    current: 'temperature_2m,relative_humidity_2m,weather_code,is_day',
    hourly: 'temperature_2m,relative_humidity_2m,precipitation_probability,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: location.timezone, forecast_days: '7'
  });
}
export const WEATHER_URL = buildWeatherUrl();

// Node-only helper (the browser build never calls it): reads the local
// location override. Returns null when the file is absent or unusable,
// so the caller falls back to WEATHER_LOCATION.
export async function loadWeatherLocation(path) {
  try {
    const { readFile } = await import('node:fs/promises');
    const parsed = JSON.parse(await readFile(path, 'utf8'));
    if (!isValidWeatherLocation(parsed)) {
      console.warn('weather-location: invalid override file, using the default location');
      return null;
    }
    return resolveWeatherLocation(parsed);
  } catch {
    return null;
  }
}

export const tokyoDay = timestamp => new Date(timestamp + 9 * 60 * MINUTE).toISOString().slice(0, 10);
const number = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
const code = value => Number.isInteger(value) && value >= 0 && value <= 99 ? value : null;

export function normalizeWeather(raw, now = Date.now(), location = WEATHER_LOCATION) {
  const current = raw?.current;
  const currentTime = Date.parse(`${current?.time}+09:00`);
  if (raw?.timezone !== 'Asia/Tokyo' || raw?.utc_offset_seconds !== 32400 ||
      !Number.isFinite(currentTime) || currentTime > now + 15 * MINUTE || now - currentTime > 2 * 60 * MINUTE ||
      number(current.temperature_2m, -100, 70) === null || number(current.relative_humidity_2m, 0, 100) === null || code(current.weather_code) === null) {
    throw new Error('invalid_weather_current');
  }
  const h = raw.hourly;
  const d = raw.daily;
  if (!Array.isArray(h?.time) || h.time.length < 168 || !Array.isArray(d?.time) || d.time.length !== 7 || d.time[0] !== tokyoDay(now)) throw new Error('invalid_weather_range');
  for (const field of ['temperature_2m', 'relative_humidity_2m', 'precipitation_probability', 'weather_code', 'is_day']) {
    if (!Array.isArray(h[field]) || h[field].length !== h.time.length) throw new Error('invalid_hourly_weather');
  }
  for (const field of ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max']) {
    if (!Array.isArray(d[field]) || d[field].length !== d.time.length) throw new Error('invalid_daily_weather');
  }
  const start = Date.parse(`${d.time[0]}T00:00+09:00`);
  const hourly = h.time.map((time, i) => {
    if (Date.parse(`${time}+09:00`) !== start + i * 60 * MINUTE) throw new Error('invalid_hourly_time');
    return { time, temperature: number(h.temperature_2m[i], -100, 70), humidity: number(h.relative_humidity_2m[i], 0, 100),
      precipitationProbability: number(h.precipitation_probability[i], 0, 100), code: code(h.weather_code[i]), isDay: h.is_day[i] === 1 };
  });
  const daily = d.time.map((date, i) => {
    if (date !== tokyoDay(start + i * 24 * 60 * MINUTE)) throw new Error('invalid_daily_time');
    return { date, code: code(d.weather_code[i]), high: number(d.temperature_2m_max[i], -100, 70), low: number(d.temperature_2m_min[i], -100, 70), precipitationProbability: number(d.precipitation_probability_max[i], 0, 100) };
  });
  return { location, source: { name: 'Open-Meteo', url: 'https://open-meteo.com/', kind: 'weather-model', license: 'CC BY 4.0' },
    fetchedAt: new Date(now).toISOString(), current: { time: current.time, temperature: current.temperature_2m, humidity: current.relative_humidity_2m, code: current.weather_code, isDay: current.is_day === 1 }, hourly, daily };
}

export function createWeatherService({ fetchImpl = fetch, now = Date.now, storage = null, location } = {}) {
  const loc = resolveWeatherLocation(location === undefined ? WEATHER_LOCATION : location);
  const url = buildWeatherUrl(loc);
  let cached = null;
  let pending = null;
  let retryAt = 0;
  // The standalone Fire app may restore public weather data, never page HTML or credentials.
  // Re-normalize the original provider response before rendering any saved value.
  try {
    const saved = storage?.getItem('fire-weather.v1');
    if (saved && saved.length <= 1_000_000) {
      const record = JSON.parse(saved);
      if (Number.isFinite(record.at) && record.at <= now() && now() - record.at < MAX_STALE_MS) {
        const restored = normalizeWeather(record.raw, record.at, loc);
        if (restored.daily[0].date === tokyoDay(now())) cached = restored;
      }
    }
  } catch { /* Corrupt, unavailable or obsolete device storage must not prevent startup. */ }
  function fallback() {
    if (cached && now() - Date.parse(cached.fetchedAt) < MAX_STALE_MS && cached.daily[0].date === tokyoDay(now())) return { ...cached, stale: true };
    throw new Error('weather_unavailable');
  }
  return {
    location: loc,
    async get() {
      if (cached && now() - Date.parse(cached.fetchedAt) < CACHE_MS && cached.daily[0].date === tokyoDay(now())) return { ...cached, stale: false };
      if (pending) return pending;
      if (now() < retryAt) return fallback();
      pending = (async () => {
        try {
          const response = await fetchImpl(url, { signal: AbortSignal.timeout(10_000), redirect: 'error', headers: { Accept: 'application/json' } });
          if (!response.ok) throw new Error('weather_provider_unavailable');
          const raw = await response.json();
          const at = now();
          cached = normalizeWeather(raw, at, loc);
          try { storage?.setItem('fire-weather.v1', JSON.stringify({ at, raw })); } catch { /* Live data remains usable when storage is full. */ }
          retryAt = 0;
          return { ...cached, stale: false };
        } catch {
          retryAt = now() + MINUTE;
          return fallback();
        } finally { pending = null; }
      })();
      return pending;
    }
  };
}
