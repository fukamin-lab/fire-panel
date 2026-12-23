import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createWeatherService, normalizeWeather, resolveWeatherLocation, buildWeatherUrl, loadWeatherLocation, DEFAULT_WEATHER_LOCATION, WEATHER_URL } from '../lib/weather.mjs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPanelServer } from '../lib/http.mjs';
import { tokyoParts, todayHours, isUsable, condition, temperature, percentage } from '../public/weather-view.js';

const time = Date.parse('2026-10-19T18:00:00+09:00');
function providerData(at = time) {
  const day = tokyoParts(at).day;
  const start = Date.parse(day + 'T00:00:00+09:00');
  const local = ms => new Date(ms + 9 * 3600_000).toISOString().slice(0, 16);
  return {
    timezone: 'Asia/Tokyo', utc_offset_seconds: 32400,
    current: { time: local(at), temperature_2m: 23, relative_humidity_2m: 75, weather_code: 1, is_day: 0 },
    hourly: { time: Array.from({ length: 168 }, (_, i) => local(start + i * 3600_000)), temperature_2m: Array(168).fill(23), relative_humidity_2m: Array(168).fill(75), precipitation_probability: Array(168).fill(0), weather_code: Array(168).fill(1), is_day: Array(168).fill(0) },
    daily: { time: Array.from({ length: 7 }, (_, i) => local(start + i * 86400_000).slice(0, 10)), weather_code: Array(7).fill(2), temperature_2m_max: Array(7).fill(25), temperature_2m_min: Array(7).fill(17), precipitation_probability_max: Array(7).fill(20) }
  };
}
test('real-provider contract preserves current humidity, 24 hourly values for today and seven distinct days', () => {
  const result = normalizeWeather(providerData(), time);
  assert.equal(result.current.humidity, 75);
  assert.equal(result.current.isDay, false);
  const hours = todayHours(result, time);
  assert.equal(hours.length, 24);
  assert.equal(hours[0].time, '2026-10-19T00:00');
  assert.equal(hours.at(-1).time, '2026-10-19T23:00');
  assert.equal(result.daily.at(-1).date, '2026-10-25');
  assert.equal(new URL(WEATHER_URL).searchParams.get('timezone'), 'Asia/Tokyo');
});
test('missing values remain unavailable, while real zero precipitation is displayed as zero', () => {
  const raw = providerData();
  raw.hourly.precipitation_probability[2] = null;
  raw.daily.temperature_2m_max[1] = null;
  const result = normalizeWeather(raw, time);
  assert.equal(percentage(result.hourly[0].precipitationProbability), '0%');
  assert.equal(percentage(result.hourly[2].precipitationProbability), '—');
  assert.equal(temperature(result.daily[1].high), '—');
  assert.equal(condition(null).label, '天気情報なし');
  assert.equal(condition(1, false).icon, 'moon');
});
test('malformed, shifted, missing and old provider data never becomes a current forecast', () => {
  for (const mutate of [r => { r.current.relative_humidity_2m = null; }, r => { r.timezone = 'UTC'; }, r => { r.hourly.time.splice(1, 1); }, r => { r.daily.time[0] = '2026-10-18'; }, r => { r.current.time = '2026-10-19T12:00'; }]) {
    const raw = providerData(); mutate(raw); assert.throws(() => normalizeWeather(raw, time));
  }
});
test('requests share a bounded cache; failure is marked stale and retries are throttled', async () => {
  let now = time; let calls = 0; let fail = false;
  const service = createWeatherService({ now: () => now, fetchImpl: async () => { calls++; if (fail) throw Error('offline'); return { ok: true, json: async () => providerData(now) }; } });
  const results = await Promise.all([service.get(), service.get()]);
  assert.equal(calls, 1); assert.equal(results[0].stale, false);
  now += 9 * 60_000; await service.get(); assert.equal(calls, 1);
  now += 2 * 60_000; fail = true;
  assert.equal((await service.get()).stale, true); assert.equal(calls, 2);
  await service.get(); assert.equal(calls, 2);
  now = time + 6 * 3600_000;
  await assert.rejects(service.get(), /weather_unavailable/);
});
test('midnight uses Tokyo time and refuses yesterday as today, even in the ten-minute cache', async () => {
  let now = Date.parse('2026-10-19T23:59:00+09:00'); let offline = false;
  const service = createWeatherService({ now: () => now, fetchImpl: async () => { if (offline) throw Error('offline'); return { ok: true, json: async () => providerData(now) }; } });
  const before = await service.get();
  now += 120_000; offline = true;
  assert.equal(tokyoParts(now).day, '2026-10-20');
  assert.equal(tokyoParts(now).hour, 0);
  assert.equal(isUsable(before, now), false);
  await assert.rejects(service.get(), /weather_unavailable/);
});
test('weather HTTP route serves live service results without widening the existing API boundary', async t => {
  let calls = 0;
  const server = createPanelServer({ root: fileURLToPath(new URL('..', import.meta.url)), host: {}, weather: { get: async () => { calls++; return { ...normalizeWeather(providerData(), time), stale: false }; } } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.match(await (await fetch(url + '/weather')).text(), /東京都千代田区の時計と天気/);
  assert.equal((await (await fetch(url + '/api/weather')).json()).current.humidity, 75);
  assert.equal((await fetch(url + '/api/weather', { headers: { Origin: 'https://other.example' } })).status, 403);
  assert.equal((await fetch(url + '/api/weather?url=https://other.example')).status, 404);
  assert.equal(calls, 1);
});

test('weather location is configurable, validated, and loaded from the local override file', async () => {
  const custom = { name: '北海道札幌市', area: '大通周辺', latitude: 43.0621, longitude: 141.3544, timezone: 'Asia/Tokyo' };
  assert.deepEqual(resolveWeatherLocation(custom), custom);
  assert.equal(resolveWeatherLocation({ ...custom, latitude: 123 }), DEFAULT_WEATHER_LOCATION);
  assert.equal(resolveWeatherLocation({ ...custom, name: '' }), DEFAULT_WEATHER_LOCATION);
  assert.equal(resolveWeatherLocation(null), DEFAULT_WEATHER_LOCATION);
  assert.equal(new URL(buildWeatherUrl(custom)).searchParams.get('latitude'), '43.0621');
  let requested = '';
  const service = createWeatherService({ location: custom, now: () => time, fetchImpl: async url => { requested = url; return { ok: true, json: async () => providerData() }; } });
  const result = await service.get();
  assert.equal(new URL(requested).searchParams.get('longitude'), '141.3544');
  assert.equal(result.location.name, '北海道札幌市');
  assert.equal(service.location.area, '大通周辺');
  const dir = await mkdtemp(join(tmpdir(), 'fire-weather-'));
  const file = join(dir, 'weather-location.json');
  assert.equal(await loadWeatherLocation(file), null);
  await writeFile(file, JSON.stringify(custom));
  assert.deepEqual(await loadWeatherLocation(file), custom);
  await writeFile(file, '{"latitude":"north"}');
  assert.equal(await loadWeatherLocation(file), null);
});

test('standalone app restores validated weather across restarts and labels offline data as stale', async () => {
  let saved = null;
  const storage = { getItem: () => saved, setItem: (_key, value) => { saved = value; } };
  await createWeatherService({ storage, now: () => time, fetchImpl: async () => ({ ok: true, json: async () => providerData() }) }).get();
  assert.ok(saved);
  const offline = async () => { throw Error('offline'); };
  const fresh = await createWeatherService({ storage, now: () => time + 5 * 60_000, fetchImpl: offline }).get();
  assert.equal(fresh.current.humidity, 75);
  assert.equal(fresh.stale, false);
  const stale = await createWeatherService({ storage, now: () => time + 11 * 60_000, fetchImpl: offline }).get();
  assert.equal(stale.stale, true);
  assert.equal(stale.fetchedAt, new Date(time).toISOString());
  await assert.rejects(createWeatherService({ storage, now: () => time + 6 * 3600_000, fetchImpl: offline }).get(), /weather_unavailable/);
});

test('device cache rejects corruption, future dates, injected dates and yesterday forecasts', async () => {
  const badRaw = providerData(); badRaw.daily.time[0] = '<img src=x onerror=alert(1)>';
  const yesterday = Date.parse('2026-10-19T23:59:00+09:00');
  const cases = [
    { saved: '{broken', now: time },
    { saved: JSON.stringify({ at: time + 60_000, raw: providerData() }), now: time },
    { saved: JSON.stringify({ at: time, raw: badRaw }), now: time },
    { saved: JSON.stringify({ at: yesterday, raw: providerData(yesterday) }), now: yesterday + 120_000 }
  ];
  for (const sample of cases) {
    const service = createWeatherService({ storage: { getItem: () => sample.saved }, now: () => sample.now, fetchImpl: async () => { throw Error('offline'); } });
    await assert.rejects(service.get(), /weather_unavailable/);
  }
});

test('unavailable device storage does not block fresh weather', async () => {
  const storage = { getItem() { throw Error('disabled'); }, setItem() { throw Error('full'); } };
  const result = await createWeatherService({ storage, now: () => time, fetchImpl: async () => ({ ok: true, json: async () => providerData() }) }).get();
  assert.equal(result.current.temperature, 23);
  assert.equal(result.stale, false);
});
