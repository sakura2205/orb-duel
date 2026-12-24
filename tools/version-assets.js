// 为原生 ESM 的每一层 import 加内容版本。不要只改入口的 URL。
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = dir + '/' + entry.name;
    return entry.isDirectory() ? files(path) : [path];
  });
}
function version(path) {
  const source = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
  return path + '?v=' + createHash('sha256').update(source).digest('hex').slice(0, 12);
}

const imports = {};
for (const path of files('./src').filter(p => p.endsWith('.js')).sort()) {
  if (path !== './src/main.js') imports[path] = version(path);
}
const map = '<script type="importmap">' + JSON.stringify({ imports }, null, 2) + '</script>';
// 提前并行下载全部模块，省去逐层发现 import 的往返。必须排在 import map 之后。
const preloads = Object.values(imports).map(url => `<link rel="modulepreload" href="${url}" />`);
const original = readFileSync('index.html', 'utf8').replaceAll('\r\n', '\n');
const html = original
  .replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '')
  .replace(/<link rel="modulepreload"[^>]*>\s*/g, '')
  .replace('<script type="module"', [map.replaceAll('\n', '\n    '), ...preloads].join('\n    ') + '\n    <script type="module"')
  .replace(/(src|href)="(\.\/(?:src\/main\.js|styles\/[\w-]+\.css))(?:\?v=\w+)?"/g,
    (_, attr, path) => attr + '="' + version(path) + '"');
if (process.argv.includes('--check')) {
  if (html !== original) throw new Error('请运行 npm run version:assets 同步网页资源版本');
} else {
  writeFileSync('index.html', html);
}
