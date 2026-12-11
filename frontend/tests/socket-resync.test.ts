import assert from 'node:assert/strict';
import test from 'node:test';
import {
  criarDetectorDeReconexao,
  OPERACAO_QUERY_KEYS_RESSINCRONIZAR,
  ressincronizarOperacao,
} from '../src/lib/socket-resync.ts';

test('a 1ª conexão não ressincroniza; a reconexão sim', () => {
  const detector = criarDetectorDeReconexao();
  assert.equal(detector.aoConectar(), false);
  assert.equal(detector.aoConectar(), true);
  assert.equal(detector.aoConectar(), true);
});

test('depois do logout a próxima conexão volta a ser a 1ª', () => {
  const detector = criarDetectorDeReconexao();
  detector.aoConectar();
  detector.reiniciar();
  assert.equal(detector.aoConectar(), false);
});

test('invalida comandas, comanda aberta, cozinha, bar, caixa, estoque e contexto', () => {
  const invalidadas: unknown[][] = [];
  const total = ressincronizarOperacao({ invalidateQueries: ({ queryKey }) => { invalidadas.push([...queryKey]); } });
  assert.equal(total, OPERACAO_QUERY_KEYS_RESSINCRONIZAR.length);
  const prefixos = invalidadas.map((key) => key[0]);
  for (const esperado of [
    'operacao-comandas',
    'operacao-comanda',
    'operacao-cozinha',
    'operacao-bar',
    'operacao-caixa',
    'operacao-estoque',
    'operacao-contexto',
    'operacao-contas-pendentes',
  ]) {
    assert.ok(prefixos.includes(esperado), `faltou ${esperado}`);
  }
  // Só prefixos: pega as variações por ponto de venda e por comanda.
  assert.ok(invalidadas.every((key) => key.length === 1));
});

test('as chaves da lista existem no código das telas', async () => {
  const { readFileSync, readdirSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const raiz = new URL('../src/', import.meta.url);
  const arquivos: string[] = [];
  const andar = (dir: string) => {
    for (const nome of readdirSync(dir)) {
      const caminho = join(dir, nome);
      if (statSync(caminho).isDirectory()) andar(caminho);
      else if (/\.tsx?$/.test(nome) && !caminho.endsWith('socket-resync.ts')) arquivos.push(readFileSync(caminho, 'utf8'));
    }
  };
  andar(raiz.pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const codigo = arquivos.join('\n');
  for (const [prefixo] of OPERACAO_QUERY_KEYS_RESSINCRONIZAR) {
    assert.ok(codigo.includes(`'${prefixo}'`), `queryKey '${prefixo}' não aparece mais no frontend`);
  }
});
