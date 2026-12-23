import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const siteRoot = path.resolve(__dirname, '..');
const docsDir = path.resolve(siteRoot, '..', 'docs');
const pubAssets = path.join(siteRoot, 'public', 'assets');
const pubShots = path.join(pubAssets, 'screenshots');

fs.mkdirSync(pubShots, { recursive: true });

const logoSrc = path.join(docsDir, 'logo.png');
if (fs.existsSync(logoSrc)) {
  fs.copyFileSync(logoSrc, path.join(pubAssets, 'logo.png'));
}

const shotsSrc = path.join(docsDir, 'screenshots');
if (fs.existsSync(shotsSrc)) {
  for (const file of fs.readdirSync(shotsSrc)) {
    if (/\.(png|jpe?g|webp)$/i.test(file)) {
      fs.copyFileSync(path.join(shotsSrc, file), path.join(pubShots, file));
    }
  }
}
