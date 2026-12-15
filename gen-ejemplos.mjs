// Genera src/core/ejemplos.ts con los ejemplos originales embebidos (base64, bytes Windows-1252).
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const root = 'ejemplos';
const out = [];
for (const cat of readdirSync(root).sort()) {
  const dir = join(root, cat);
  if (!statSync(dir).isDirectory()) continue;
  for (const f of readdirSync(dir).sort()) {
    if (!f.toLowerCase().endsWith('.dfd')) continue;
    out.push({ categoria: cat, nombre: f.replace(/\.dfd$/i, ''), base64: readFileSync(join(dir, f)).toString('base64') });
  }
}
writeFileSync('src/core/ejemplos.ts',
  '// Archivo generado por scripts-gen.mjs. Ejemplos originales de FreeDFD 1.1 (GPL).\n' +
  'export interface Ejemplo { categoria: string; nombre: string; base64: string }\n' +
  'export const EJEMPLOS: Ejemplo[] = ' + JSON.stringify(out, null, 1) + ';\n');
console.log(out.length, 'ejemplos');
