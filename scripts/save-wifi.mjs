import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveWifi } from '../lib/wifi.mjs';
const [address, fireAddress, prefixLength, interfaceIndex, interfaceAlias] = process.argv.slice(2);
await saveWifi(join(dirname(fileURLToPath(import.meta.url)), '..'), {
  address, fireAddress, prefixLength: Number(prefixLength), interfaceIndex: Number(interfaceIndex), interfaceAlias
});
console.log('Wi-Fi settings saved. Registration secret is kept locally.');
