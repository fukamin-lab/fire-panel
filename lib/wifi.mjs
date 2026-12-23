import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';

export function ipv4(value) {
  if (typeof value !== 'string' || !/^(\d{1,3}\.){3}\d{1,3}$/.test(value)) return null;
  const parts = value.split('.').map(Number);
  return parts.every(part => part <= 255) ? parts.reduce((number, part) => number * 256 + part, 0) : null;
}
export function privateAddress(value) {
  const n = ipv4(value);
  return n !== null && ((n >= 0x0a000000 && n <= 0x0affffff) || (n >= 0xac100000 && n <= 0xac1fffff) || (n >= 0xc0a80000 && n <= 0xc0a8ffff));
}
export function validateWifi(config) {
  if (config?.version !== 1 || !privateAddress(config.address) || !privateAddress(config.fireAddress) || config.address === config.fireAddress ||
      !Number.isInteger(config.prefixLength) || config.prefixLength < 8 || config.prefixLength > 30 ||
      !Number.isInteger(config.interfaceIndex) || config.interfaceIndex <= 0 || typeof config.interfaceAlias !== 'string' ||
      !/^[a-f0-9]{64}$/.test(config.cookieSecret || '')) throw new Error('Invalid Wi-Fi configuration');
  const size = 2 ** (32 - config.prefixLength);
  if (Math.floor(ipv4(config.address) / size) !== Math.floor(ipv4(config.fireAddress) / size)) throw new Error('Fire must be on the same subnet');
  return config;
}
export async function loadWifi(root) {
  let config;
  try { config = JSON.parse(await readFile(join(root, '.runtime', 'wifi.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  validateWifi(config);
  if (!Object.values(networkInterfaces()).flat().some(item => item.family === 'IPv4' && item.address === config.address && !item.internal)) {
    throw new Error('PC Wi-Fi address changed. Reconnect Fire by USB and run the usual launcher.');
  }
  return config;
}
export async function saveWifi(root, settings) {
  const path = join(root, '.runtime', 'wifi.json');
  let previous = null;
  try { previous = validateWifi(JSON.parse(await readFile(path, 'utf8'))); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const config = validateWifi({ ...settings, version: 1, cookieSecret: previous?.cookieSecret || randomBytes(32).toString('hex') });
  await mkdir(join(root, '.runtime'), { recursive: true });
  await writeFile(path, JSON.stringify(config, null, 2), { mode: 0o600 });
  return config;
}
