import { readFileSync } from 'node:fs';
import { mergeConfig } from 'vite';
import base from './vite.config';

/**
 * Só para a prova dos testes (scripts/qa/provar-rede.mjs): troca um trecho de um arquivo na
 * memória da montagem. Nenhum arquivo do projeto é alterado e o build normal não usa isto.
 */
const { arquivo, de, para } = JSON.parse(process.env.QA_MUTACAO!) as { arquivo: string; de: string; para: string };
const normalizar = (texto: string) => texto.replace(/\r\n/g, '\n');
let aplicada = false;

export default mergeConfig(base, {
  plugins: [{
    name: 'qa-mutacao',
    enforce: 'pre' as const,
    load(id: string) {
      const caminho = id.split('?')[0]!.replace(/\\/g, '/');
      if (!caminho.endsWith(`/frontend/src/${arquivo}`)) return null;
      const codigo = normalizar(readFileSync(caminho, 'utf8'));
      if (codigo.split(de).length !== 2) this.error(`O trecho precisa aparecer exatamente uma vez em ${arquivo}`);
      aplicada = true;
      const trocado = codigo.replace(de, () => para);
      // Textos do manual entram com ?raw: a montagem espera um módulo, não o Markdown puro.
      return id.endsWith('?raw') ? `export default ${JSON.stringify(trocado)};` : trocado;
    },
    buildEnd(erro?: Error) { if (!erro && !aplicada) this.error(`A montagem não passou por ${arquivo}`); },
  }],
});
