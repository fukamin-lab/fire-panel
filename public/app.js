(function () {
  'use strict';
  var token = null, online = false, busy = false, polling = false, pairingRequired = false;
  var transport = 'usb-or-pc';
  var connection = document.getElementById('connection');
  var feedback = document.getElementById('feedback');
  var pcButtons = Array.prototype.slice.call(document.querySelectorAll('[data-action]'));
  var labels = { calculator: '電卓を PC で開きました', notepad: 'メモ帳を PC で開きました', folder: '作業フォルダーを PC で開きました' };
  function controls() { pcButtons.forEach(function (button) { button.disabled = !online || busy; }); }
  function setConnected(value) {
    online = value;
    connection.textContent = value ? (transport === 'wifi' ? 'Wi-Fi で PC に接続済み' : 'PC に接続済み') : (pairingRequired ? 'Fire の再登録が必要です · USB でつないで PC の起動ファイルを開いてください' : 'PC 未接続 · Wi-Fi と PC 側の起動を確認');
    connection.className = value ? 'online' : 'offline';
    controls();
  }
  function showAudio(audio) {
    document.getElementById('volume').textContent = audio.volume;
    document.getElementById('volume-meter').style.width = audio.volume + '%';
    document.getElementById('mute-state').textContent = audio.muted ? '消音中' : '音声出力';
    var mute = document.getElementById('mute');
    mute.textContent = audio.muted ? '消音を解除' : '消音';
    mute.setAttribute('aria-pressed', String(audio.muted));
  }
  async function request(path, options) {
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 6500);
    try {
      var response = await fetch(path, Object.assign({ cache: 'no-store', signal: controller.signal }, options || {}));
      var data = await response.json();
      if (!response.ok) { var error = new Error(data.error); error.status = response.status; throw error; }
      return data;
    } finally { clearTimeout(timeout); }
  }
  async function poll() {
    if (busy || polling || document.hidden) return;
    polling = true;
    try {
      var state = await request('/api/state');
      token = state.csrf; transport = state.transport; pairingRequired = false;
      if (!busy) showAudio(state.audio);
      setConnected(true);
    } catch (error) { token = null; pairingRequired = error.status === 401; setConnected(false); }
    finally { polling = false; }
  }
  pcButtons.forEach(function (button) {
    button.addEventListener('click', async function () {
      if (busy || !online) return;
      busy = true; controls();
      var action = button.dataset.action;
      try {
        var id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
        var result = await request('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Panel-Token': token }, body: JSON.stringify({ action: action, id: id }) });
        if (result.audio) showAudio(result.audio);
        feedback.textContent = labels[action] || (result.audio.muted ? 'PC の音量は ' + result.audio.volume + '% · 消音中' : 'PC の音量を ' + result.audio.volume + '% にしました');
      } catch (error) {
        if (error.status === 429) feedback.textContent = '少し待ってから押してください。';
        else { feedback.textContent = '操作結果を確認できませんでした。PC を確認してください。'; token = null; setConnected(false); }
      } finally { busy = false; controls(); }
    });
  });
  var duration = 25 * 60, remaining = duration, endAt = null;
  var timer = document.getElementById('timer');
  var start = document.getElementById('timer-start');
  var timerSection = document.querySelector('.timer');
  function saveTimer() { try { localStorage.setItem('fire-panel-timer', JSON.stringify({ duration: duration, remaining: remaining, endAt: endAt })); } catch (_) {} }
  try {
    var saved = JSON.parse(localStorage.getItem('fire-panel-timer'));
    if (saved && [300, 900, 1500].indexOf(saved.duration) >= 0 && Number.isFinite(saved.remaining) && saved.remaining >= 0 && saved.remaining <= saved.duration && (saved.endAt === null || (Number.isFinite(saved.endAt) && saved.endAt <= Date.now() + saved.duration * 1000))) {
      duration = saved.duration; remaining = saved.remaining; endAt = saved.endAt;
    }
  } catch (_) {}
  function updateTimer() {
    if (endAt !== null) {
      remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      if (remaining === 0) { endAt = null; feedback.textContent = '時間です。ひと息つきましょう。'; saveTimer(); }
    }
    timer.textContent = String(Math.floor(remaining / 60)).padStart(2, '0') + ':' + String(remaining % 60).padStart(2, '0');
    start.textContent = endAt !== null ? '一時停止' : (remaining < duration && remaining > 0 ? '再開' : '開始');
    timerSection.classList.toggle('done', remaining === 0);
    document.querySelectorAll('[data-minutes]').forEach(function (button) { button.setAttribute('aria-pressed', String(Number(button.dataset.minutes) * 60 === duration)); });
  }
  document.querySelectorAll('[data-minutes]').forEach(function (button) {
    button.addEventListener('click', function () { duration = Number(button.dataset.minutes) * 60; remaining = duration; endAt = null; saveTimer(); updateTimer(); });
  });
  start.addEventListener('click', function () {
    if (endAt !== null) { remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000)); endAt = null; }
    else { if (remaining === 0) remaining = duration; endAt = Date.now() + remaining * 1000; }
    saveTimer(); updateTimer();
  });
  document.getElementById('timer-reset').addEventListener('click', function () { remaining = duration; endAt = null; saveTimer(); updateTimer(); });
  function tick() {
    var now = new Date();
    document.getElementById('clock').textContent = now.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false });
    document.getElementById('date').textContent = now.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' });
    updateTimer();
  }
  document.getElementById('fullscreen').addEventListener('click', async function () {
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); return; }
      if (!document.documentElement.requestFullscreen) throw new Error('unsupported');
      await document.documentElement.requestFullscreen();
    } catch (_) { feedback.textContent = 'このブラウザーでは全画面にできません。通常表示で使えます。'; }
  });
  document.addEventListener('fullscreenchange', function () { document.getElementById('fullscreen').textContent = document.fullscreenElement ? '全画面を終了' : '全画面'; });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { tick(); poll(); } });
  async function initialize() {
    var code = /^#pair=([a-f0-9]{64})$/.exec(location.hash);
    if (code) {
      history.replaceState(null, '', location.pathname);
      try { await request('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code[1] }) }); }
      catch (_) { pairingRequired = true; setConnected(false); }
    }
    await poll();
  }
  tick(); initialize();
  setInterval(function () { if (!document.hidden) tick(); }, 1000);
  setInterval(poll, 3000);
}());
