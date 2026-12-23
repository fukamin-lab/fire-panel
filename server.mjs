import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { createHost } from './lib/host.mjs';
import { createPanelHandler, createPanelServer } from './lib/http.mjs';
import { loadWifi } from './lib/wifi.mjs';
import { createWeatherService, loadWeatherLocation } from './lib/weather.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const wifi = await loadWifi(root);
const weatherLocation = await loadWeatherLocation(join(root, '.runtime', 'weather-location.json'));
const weather = createWeatherService({ location: weatherLocation ?? undefined });
const host = createHost(root);
const handler = createPanelHandler({ root, host, wifi, weather });
const addresses = ['127.0.0.1', ...(wifi ? [wifi.address] : [])];
const servers = addresses.map(() => createPanelServer({ handler }));
const runtime = join(root, '.runtime');
await mkdir(runtime, { recursive: true });
try {
  for (let index = 0; index < servers.length; index++) {
    await new Promise((resolve, reject) => {
      servers[index].once('error', reject);
      servers[index].listen(18480, addresses[index], resolve);
    });
  }
  await writeFile(join(runtime, 'server.json'), JSON.stringify({ app: 'fire-pc-panel', pid: process.pid, port: 18480, root, addresses }, null, 2));
  console.log('Fire PC Panel: http://127.0.0.1:18480/');
  console.log(`Weather location: ${weather.location.name} / ${weather.location.area}`);
  if (wifi) console.log(`Fire Wi-Fi panel: http://${wifi.address}:18480/`);
} catch (error) {
  console.error(error.code || 'server_error');
  host.close();
  for (const server of servers) { server.close(); server.closeAllConnections(); }
  process.exitCode = 1;
}
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true; host.close();
  await Promise.all(servers.map(server => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); })));
  await unlink(join(runtime, 'server.json')).catch(() => {});
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
