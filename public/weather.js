import { tokyoParts, todayHours, isUsable, condition, weatherIcon, drop, temperature, percentage } from '/weather-view.js';

const $ = id => document.getElementById(id);
const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
const track = $('hourly');
const localMode = document.querySelector('meta[name="weather-local"]')?.content === 'true';
let localService = null;
if (/\bFireDesk\/1\b/.test(navigator.userAgent)) $('fullscreen').hidden = true;
let data = null;
let locationLabel = { name: '東京都千代田区', area: '東京駅周辺' };
let timer = null;
let inFlight = false;
let failed = false;
let lastMinute = '';
let lastDay = '';
let lastRendered = '';
let wakeLock = null;
let noticeTimer = null;

function showNotice(message) {
  $('notice').textContent = message;
  $('notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 6000);
}
function clock() {
  const now = tokyoParts();
  const minute = String(now.hour).padStart(2, '0') + ':' + String(now.minute).padStart(2, '0');
  if (minute !== lastMinute) {
    $('clock').textContent = minute;
    $('clock').dateTime = now.day + 'T' + minute + '+09:00';
    $('date').textContent = `${now.month}月${now.date}日 ${weekdays[now.weekday]}曜日`;
    lastMinute = minute;
    if (data) updateStatus();
  }
  if (lastDay && lastDay !== now.day) { lastRendered = ''; clearWeather(); refresh(); }
  lastDay = now.day;
}
function setState(state, text) {
  $('connection').dataset.state = state;
  $('connection').textContent = text;
}
function clearWeather() {
  $('temperature').textContent = '--';
  $('humidity').innerHTML = '--<small>%</small>';
  $('high').textContent = '--°'; $('low').textContent = '--°';
  $('condition').textContent = '天気情報を取得できません';
  $('current-icon').innerHTML = weatherIcon('unknown');
  track.innerHTML = '<p class="empty">時間別予報は再接続後に表示します</p>';
  $('weekly').innerHTML = '<p class="empty">週間予報は再接続後に表示します</p>';
  $('data-time').textContent = `${locationLabel.name}・${locationLabel.area}の屋外気象`;
  updateArrows();
}
function updateStatus() {
  if (!isUsable(data)) {
    if (data) clearWeather();
    setState('error', failed ? '取得できません · 自動で再試行' : '天気を取得中');
    return;
  }
  const stale = failed || data.stale || Date.now() - Date.parse(data.fetchedAt) > 20 * 60 * 1000;
  const updated = tokyoParts(Date.parse(data.fetchedAt));
  const time = `${String(updated.hour).padStart(2, '0')}:${String(updated.minute).padStart(2, '0')}`;
  setState(stale ? 'stale' : 'ok', stale ? `更新待ち · ${time}取得のデータ` : `${time} 更新`);
  $('data-time').textContent = `${locationLabel.area} · ${data.current.time.slice(11, 16)}時点 · 屋外の推定値${stale ? '（前回のデータ）' : ''}`;
}
function updateArrows() {
  $('hourly-prev').disabled = track.scrollLeft < 3;
  $('hourly-next').disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 3;
}
function alignHours() {
  const first = track.querySelector('.hour-card');
  if (!first) return;
  const width = first.getBoundingClientRect().width;
  const visible = Math.max(1, Math.round(track.clientWidth / width));
  track.scrollLeft = Math.max(0, Math.min(tokyoParts().hour, 24 - visible)) * width;
  updateArrows();
}
function render() {
  if (!isUsable(data)) { clearWeather(); updateStatus(); return; }
  if (data.location) {
    locationLabel = data.location;
    $('location-name').textContent = data.location.name;
    document.title = `${data.location.name}の時計と天気`;
    document.querySelector('.board')?.setAttribute('aria-label', `${data.location.name}の時計と天気`);
  }
  const current = condition(data.current.code, data.current.isDay);
  $('temperature').textContent = String(Math.round(data.current.temperature));
  $('condition').textContent = current.label;
  $('current-icon').innerHTML = weatherIcon(current.icon);
  $('humidity').innerHTML = Math.round(data.current.humidity) + '<small>%</small>';
  $('high').textContent = temperature(data.daily[0].high);
  $('low').textContent = temperature(data.daily[0].low);
  const now = tokyoParts();
  const key = data.fetchedAt + now.day;
  if (key !== lastRendered) {
    const resetScroll = !lastRendered || lastRendered.slice(-10) !== now.day;
    const oldScroll = track.scrollLeft;
    track.innerHTML = todayHours(data).map(hour => {
      const hourNumber = Number(hour.time.slice(11, 13));
      const weather = condition(hour.code, hour.isDay);
      return `<article class="hour-card${hourNumber < now.hour ? ' past' : ''}${hourNumber === now.hour ? ' now' : ''}" aria-label="${hour.time.slice(11)} ${weather.label} 気温${temperature(hour.temperature)} 降水確率${percentage(hour.precipitationProbability)} 湿度${percentage(hour.humidity)}"><time class="hour-label">${hour.time.slice(11)}</time><div class="forecast-icon" title="${weather.label}">${weatherIcon(weather.icon, true)}</div><div class="hour-temperature">${temperature(hour.temperature)}</div><div class="rain">${drop}${percentage(hour.precipitationProbability)}</div></article>`;
    }).join('');
    $('weekly').innerHTML = data.daily.map((day, i) => {
      const weekday = new Date(day.date + 'T12:00:00+09:00').getUTCDay();
      const weather = condition(day.code);
      const label = i === 0 ? '今日' : Number(day.date.slice(-2)) + ' ' + weekdays[weekday];
      return `<article class="day-card${i === 0 ? ' today' : ''}" aria-label="${day.date} ${weather.label} 最高${temperature(day.high)} 最低${temperature(day.low)} 降水確率${percentage(day.precipitationProbability)}"><time class="day-label${weekday === 0 ? ' sun' : weekday === 6 ? ' sat' : ''}">${label}</time><div class="forecast-icon" title="${weather.label}">${weatherIcon(weather.icon, true)}</div><div class="day-temperature">${temperature(day.high)}<span class="separator">/</span><span class="low">${temperature(day.low)}</span></div><div class="rain">${drop}${percentage(day.precipitationProbability)}</div></article>`;
    }).join('');
    lastRendered = key;
    requestAnimationFrame(() => { if (resetScroll) alignHours(); else { track.scrollLeft = oldScroll; updateArrows(); } });
  }
  updateStatus();
}
async function refresh() {
  if (inFlight || document.hidden) return;
  clearTimeout(timer);
  inFlight = true; $('refresh').disabled = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    if (localMode) {
      if (!localService) {
        const { createWeatherService } = await import('/weather-service.js');
        let storage = null;
        try { storage = window.localStorage; } catch { /* Weather also works without persistent storage. */ }
        localService = createWeatherService({ storage });
      }
      data = await localService.get();
    } else {
      const response = await fetch('/api/weather', { signal: controller.signal, cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) {
        if (response.status === 401) showNotice('Fireの登録が必要です。PCの「PCパネルを開く」から再接続してください。');
        throw new Error('weather_unavailable');
      }
      data = await response.json();
    }
    failed = false;
    render();
  } catch {
    failed = true;
    if (!isUsable(data)) clearWeather();
    updateStatus();
  } finally {
    clearTimeout(timeout);
    inFlight = false; $('refresh').disabled = false;
    if (!document.hidden) timer = setTimeout(refresh, failed ? 60_000 : 10 * 60_000);
  }
}
async function keepAwake() {
  if (!navigator.wakeLock || document.hidden || wakeLock) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } catch { /* Display still works when wake lock is unavailable. */ }
}
$('fullscreen').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) { await document.exitFullscreen(); }
    else if (document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
      if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape').catch(() => {});
      await keepAwake();
    } else { showNotice('このブラウザーでは全画面を利用できません。'); }
  } catch { showNotice('全画面にできませんでした。もう一度タップしてください。'); }
});
document.addEventListener('fullscreenchange', () => { $('fullscreen').textContent = document.fullscreenElement ? '全画面を終了' : '全画面'; });
$('refresh').addEventListener('click', refresh);
for (const [id, direction] of [['hourly-prev', -1], ['hourly-next', 1]]) {
  $(id).addEventListener('click', () => { track.scrollBy({ left: direction * track.clientWidth, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
}
track.addEventListener('scroll', updateArrows, { passive: true });
window.addEventListener('resize', updateArrows);
document.addEventListener('visibilitychange', () => {
  clearTimeout(timer);
  if (!document.hidden) { clock(); refresh(); if (document.fullscreenElement) keepAwake(); }
});
window.addEventListener('online', refresh);
clock(); refresh();
setInterval(() => { if (!document.hidden) clock(); }, 1000);
