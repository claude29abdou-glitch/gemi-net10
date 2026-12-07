// Compile src/GEMI.Web/Assets/app.css (Tailwind 4) vers src/GEMI.Web/wwwroot/css/site.css.
// Poste de développement uniquement : le serveur hors ligne reçoit le CSS déjà compilé.
// Usage : node tools/css/build-css.mjs [dossier node_modules contenant postcss et @tailwindcss/postcss]
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const modulesDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(here, 'node_modules');
const require = createRequire(path.join(modulesDir, 'noop.js'));
const postcss = require('postcss');
const tailwind = require('@tailwindcss/postcss');

const input = path.join(root, 'src', 'GEMI.Web', 'Assets', 'app.css');
const output = path.join(root, 'src', 'GEMI.Web', 'wwwroot', 'css', 'site.css');
// Tailwind résout ses imports depuis le dossier du CSS : on pointe directement vers le paquet installé.
const tailwindCss = path.join(path.dirname(require.resolve('tailwindcss/package.json')), 'index.css').split(path.sep).join('/');
const css = fs.readFileSync(input, 'utf8').replace('@import "tailwindcss"', `@import "${tailwindCss}"`);
const result = await postcss([tailwind({ base: path.dirname(input), optimize: { minify: true } })]).process(css, { from: input, to: output });
fs.writeFileSync(output, result.css);
console.log(`site.css : ${(result.css.length / 1024).toFixed(0)} Ko`);
