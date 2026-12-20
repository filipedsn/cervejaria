// Leva para o app as fotos que o manual usa (Configurações > Ajuda).
//   GALERIA_PASTA=manual npm run qa:galeria -- --project=galeria-celular --grep "fotos do manual"
//   node scripts/qa/fotos-do-manual.mjs [--pasta=artifacts/galeria/manual]
// Converte para webp só as citadas em frontend/src/content/manual/*.md e apaga as que sobraram.
import { readFile, readdir, mkdir, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const sharp = createRequire(path.resolve('frontend/package.json'))('sharp');
const origem = process.argv.find((item) => item.startsWith('--pasta='))?.slice(8) ?? 'artifacts/galeria/manual';
const textos = 'frontend/src/content/manual';
const destino = 'frontend/public/manual/screenshots';

const usadas = new Set();
for (const arquivo of (await readdir(textos)).filter((nome) => nome.endsWith('.md'))) {
  const texto = await readFile(path.join(textos, arquivo), 'utf8');
  for (const [, foto] of texto.matchAll(/\/manual\/screenshots\/([^)\s]+)/g)) usadas.add(foto);
}

await mkdir(destino, { recursive: true });
let total = 0;
for (const foto of usadas) {
  const saida = path.join(destino, foto);
  await sharp(path.join(origem, foto.replace(/\.webp$/, '.png'))).webp({ quality: 82 }).toFile(saida);
  total += (await stat(saida)).size;
}
for (const foto of await readdir(destino)) if (!usadas.has(foto)) await rm(path.join(destino, foto));
console.log(`${usadas.size} fotos · ${Math.round(total / 1024)} KB`);
