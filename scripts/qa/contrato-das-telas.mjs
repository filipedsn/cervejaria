/**
 * Compara o que as telas pedem ao servidor e os nomes que mandam para a observabilidade
 * com o contrato gravado antes de uma mudança visual.
 *
 * 1. rode `npm run test:e2e` (cada teste grava o que a tela pediu)
 * 2. `node scripts/qa/contrato-das-telas.mjs` compara; `--gravar` atualiza o contrato de propósito
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const CONTRATO = 'e2e/release/support/contrato-das-telas.json';
const sha = process.env.RELEASE_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const opcao = (nome) => process.argv.find((item) => item.startsWith(`--${nome}=`))?.slice(nome.length + 3);
const pasta = path.resolve(opcao('pasta') ?? path.join('artifacts/release-e2e', sha, 'contrato'));
// Os testes criam nomes com final sorteado e a tela escreve o mês: nada disso é contrato.
const limpar = (texto) => texto
  .replace(/(?<![\p{L}\d#])[\da-f]{10,}(?![\p{L}\d#])/gu, ':x')
  .replace(/(?<![\p{L}\d#])(?=[#a-f]*#)(?=[#a-f]*[a-f])[#a-f]+(?![\p{L}\d#])/gu, ':x')
  // Nome sorteado que saiu só com algarismos.
  .replace(/Cardápio #(?= |$)/gu, 'Cardápio :x')
  .replace(/\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\./g, ':mês');
// Este botão recarrega a página na hora: o envio nem sempre é capturado. O nome dele é conferido em nomesNoCodigo.
const INSTAVEIS = new Set(['click error-boundary-reload']);
const ordenar = (itens) => [...new Set(itens)].sort();

const gravacoes = {};
const leituras = [], cliques = [], paginas = [];
for (const arquivo of await readdir(pasta)) {
  const dado = JSON.parse(await readFile(path.join(pasta, arquivo), 'utf8'));
  if (dado.gravacoes.length) gravacoes[dado.id] = ordenar([...(gravacoes[dado.id] ?? []), ...dado.gravacoes.map(limpar)]);
  leituras.push(...dado.leituras.map(limpar)); cliques.push(...dado.cliques.map(limpar).filter((nome) => !INSTAVEIS.has(nome))); paginas.push(...dado.paginas.map(limpar));
}
async function* fontes(dir) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const alvo = path.join(dir, item.name);
    if (item.isDirectory()) yield* fontes(alvo); else if (item.name.endsWith('.tsx')) yield alvo;
  }
}
const nomesNoCodigo = [];
for await (const arquivo of fontes('frontend/src')) {
  for (const achado of (await readFile(arquivo, 'utf8')).matchAll(/data-audit=(?:"([^"]+)"|\{([^}]+(?:\}[^}`]*`)?)\})/g)) nomesNoCodigo.push(achado[1] ?? achado[2]);
}
const atual = {
  gravacoes: Object.fromEntries(Object.entries(gravacoes).sort(([a], [b]) => a.localeCompare(b))),
  leituras: ordenar(leituras), cliques: ordenar(cliques), paginas: ordenar(paginas), nomesNoCodigo: ordenar(nomesNoCodigo),
};
if (process.argv.includes('--gravar')) {
  await writeFile(opcao('saida') ?? CONTRATO, `${JSON.stringify(atual, null, 1)}\n`);
  console.log(`Contrato gravado: ${Object.keys(atual.gravacoes).length} cenários que gravam, ${atual.leituras.length} consultas, ${atual.cliques.length} nomes de clique, ${atual.nomesNoCodigo.length} nomes no código.`);
  process.exit(0);
}
const esperado = JSON.parse(await readFile(opcao('contra') ?? CONTRATO, 'utf8'));
const diferencas = [];
const comparar = (titulo, antes, agora) => {
  for (const item of antes) if (!agora.includes(item)) diferencas.push(`${titulo}: sumiu ${item}`);
  for (const item of agora) if (!antes.includes(item)) diferencas.push(`${titulo}: novo ${item}`);
};
for (const id of ordenar([...Object.keys(esperado.gravacoes), ...Object.keys(atual.gravacoes)])) comparar(`gravação ${id}`, esperado.gravacoes[id] ?? [], atual.gravacoes[id] ?? []);
for (const grupo of ['leituras', 'cliques', 'paginas', 'nomesNoCodigo']) comparar(grupo, esperado[grupo], atual[grupo]);
console.log(diferencas.length ? diferencas.join('\n') : 'As telas pedem e informam exatamente o que está no contrato.');
process.exit(diferencas.length ? 1 : 0);
