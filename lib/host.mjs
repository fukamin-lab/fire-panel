import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join } from 'node:path';

export function createHost(root) {
  const windows = process.env.SystemRoot || 'C:\\Windows';
  const child = spawn(join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', join(root, 'scripts', 'audio-host.ps1')],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const pending = new Map();
  let sequence = 0;
  let dead = false;
  function failAll() {
    dead = true;
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error('Audio service unavailable')); }
    pending.clear();
  }
  child.once('error', failAll);
  child.once('exit', failAll);
  child.stdin.on('error', failAll);
  child.stderr.on('data', () => { /* Keep host diagnostics out of the browser and request log. */ });
  createInterface({ input: child.stdout }).on('line', (line) => {
    let reply;
    try { reply = JSON.parse(line); } catch { return; }
    const item = pending.get(reply.id);
    if (!item) return;
    clearTimeout(item.timer);
    pending.delete(reply.id);
    reply.ok ? item.resolve(reply.state) : item.reject(new Error('Audio endpoint unavailable'));
  });
  function audio(action) {
    if (dead) return Promise.reject(new Error('Audio service unavailable'));
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('Audio response timed out')); }, 5000);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ id, action }) + '\n');
    });
  }
  function launch(file, args = []) {
    return new Promise((resolve, reject) => {
      const app = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: false });
      app.once('error', reject);
      app.once('spawn', () => { app.unref(); resolve({ launched: true }); });
    });
  }
  return {
    state: () => audio('state'),
    async action(action) {
      if (['volume-up', 'volume-down', 'mute'].includes(action)) return { audio: await audio(action) };
      if (action === 'calculator') return launch(join(windows, 'System32', 'calc.exe'));
      if (action === 'notepad') return launch(join(windows, 'System32', 'notepad.exe'));
      if (action === 'folder') return launch(join(windows, 'explorer.exe'), [root]);
      throw new Error('Unknown action');
    },
    close() { child.stdin.end(); setTimeout(() => child.kill(), 1000).unref(); }
  };
}
