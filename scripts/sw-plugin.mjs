// Gera dist/sw.js com o hash de cada arquivo publicado (cache inteligente no aparelho).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

export function serviceWorker() {
  let outDir = 'dist';
  return {
    name: 'fv8-sw',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir; },
    writeBundle() {
      const files = {};
      const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files[relative(outDir, p).split('\\').join('/')] = createHash('sha1').update(readFileSync(p)).digest('hex').slice(0, 12); } };
      walk(outDir);
      delete files['sw.js'];
      const tpl = readFileSync(new URL('./sw-template.js', import.meta.url), 'utf8');
      writeFileSync(join(outDir, 'sw.js'), tpl.replace('__MANIFEST__', JSON.stringify(files)));
    },
  };
}
