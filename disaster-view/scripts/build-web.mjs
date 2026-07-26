// 프론트엔드 번들 + leaflet 정적 자산 복사 (CDN 의존 없음 — 내부망 대비)
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

await build({
  entryPoints: [path.join(root, 'web', 'src', 'app.js')],
  bundle: true,
  minify: true,
  sourcemap: true,
  format: 'iife',
  target: 'es2020',
  outfile: path.join(root, 'web', 'public', 'app.js'),
});

const vendor = path.join(root, 'web', 'public', 'vendor');
mkdirSync(vendor, { recursive: true });
cpSync(path.join(root, 'node_modules', 'leaflet', 'dist', 'leaflet.css'), path.join(vendor, 'leaflet.css'));
cpSync(path.join(root, 'node_modules', 'leaflet', 'dist', 'images'), path.join(vendor, 'images'), { recursive: true });

console.log('빌드 완료: web/public/app.js + vendor/leaflet');
