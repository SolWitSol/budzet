// Builds two versions from the same source:
//  - dist/budzet.html: one self-contained file (inline CSS + JS), openable by double click, data on this computer;
//  - docs/: the online version for GitHub Pages (PWA + Firebase sync), configured in docs/config.js.
// ES modules cannot be loaded from file://, so each module is wrapped in a function scope
// and imports are rewritten to read from a small in-file registry.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, 'src');
const jsRoot = join(src, 'js');
const IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*'([^']+)';\s*$/gm;
const EXPORT_RE = /^export\s+(?:async\s+)?(?:function\s*\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm;

const order = [];
const seen = new Set();
function visit(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const code = readFileSync(file, 'utf8');
  for (const [, , spec] of code.matchAll(IMPORT_RE)) visit(resolve(dirname(file), spec));
  order.push(file);
}
visit(join(jsRoot, 'app.js'));

const modules = order.map((file) => {
  const id = relative(jsRoot, file).replaceAll('\\', '/');
  let code = readFileSync(file, 'utf8');
  const exports = [...code.matchAll(EXPORT_RE)].map((m) => m[1]);
  code = code.replace(IMPORT_RE, (_, names, spec) => {
    const dep = relative(jsRoot, resolve(dirname(file), spec)).replaceAll('\\', '/');
    return `const {${names}} = __modules['${dep}'];`;
  });
  if (/^\s*import\s/m.test(code)) throw new Error(`Unsupported import syntax in ${id}`);
  code = code.replace(/^export\s+/gm, '');
  return `// ---- ${id} ----\n__modules['${id}'] = (() => {\n${code}\nreturn { ${exports.join(', ')} };\n})();`;
});

const script = `'use strict';\n(() => {\nconst __modules = {};\n${modules.join('\n\n')}\n})();`;
const styles = ['tokens.css', 'base.css', 'components.css', 'mobile.css'].map((f) => readFileSync(join(src, 'css', f), 'utf8')).join('\n');
const template = readFileSync(join(src, 'index.html'), 'utf8');
if (script.includes('</script')) throw new Error('Script contains a closing script tag');
const html = template.replace('/*__STYLES__*/', () => styles).replace('/*__SCRIPTS__*/', () => script);

mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist', 'budzet.html'), html);
console.log(`dist/budzet.html: ${(html.length / 1024).toFixed(1)} KB, ${order.length} modules`);

// ---------- online version (GitHub Pages serves the docs/ folder) ----------
const webSrc = join(src, 'web');
const out = resolve(root, process.env.WEB_OUT || 'docs');
mkdirSync(join(out, 'icons'), { recursive: true });
const webHtml = readFileSync(join(webSrc, 'index.html'), 'utf8').replace('/*__STYLES__*/', () => styles);
const version = createHash('sha256').update(script + webHtml).digest('hex').slice(0, 12);
writeFileSync(join(out, 'index.html'), webHtml.replace('__VERSION__', version));
writeFileSync(join(out, 'app.js'), script);
writeFileSync(join(out, 'sw.js'), readFileSync(join(webSrc, 'sw.js'), 'utf8').replace('__VERSION__', version));
for (const f of ['manifest.webmanifest', 'firestore.rules']) copyFileSync(join(webSrc, f), join(out, f));
for (const f of readdirSync(join(webSrc, 'icons'))) copyFileSync(join(webSrc, 'icons', f), join(out, 'icons', f));
writeFileSync(join(out, '.nojekyll'), '');
// config.js is filled in by the user – never overwrite it.
if (!existsSync(join(out, 'config.js'))) copyFileSync(join(webSrc, 'config.js'), join(out, 'config.js'));
console.log(`${relative(root, out)}/: online version ${version}`);
