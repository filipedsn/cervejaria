/**
 * TAP-209 — simulação de um dia de operação no DEV (API :3002) para validar a trilha funcional.
 *
 * Roteiro inspirado numa quarta-feira real (caixa à tarde, pico 18h–20h, maioria dos pedidos pelo
 * portal do cliente, espetinhos com opcionais na cozinha, bebidas sem preparo, vendas instantâneas,
 * conta pendente, cancelamentos, desconto e pagamentos misturados) e nas exceções do dia a dia:
 * senha errada, permissão negada, dado inválido, fechar comanda com pedido na cozinha, cancelar
 * de novo, receber acima do saldo, telefone inválido no portal, sessão de portal ausente.
 *
 * Clientes, telefones e atendente são fictícios ("Sim …", 2790002xxxx, sim-atendente-*@example.invalid).
 * O dono entra com credenciais passadas por variável de ambiente (nunca gravadas nem exibidas).
 *
 * Uso (de backend/):
 *   SIM_EMAIL=... SIM_SENHA=... node --import ../scripts/node24-tsx-host.mjs --import tsx \
 *     scripts/obs/functional-simulacao-dia-dev.ts <slug> [--encerrar-caixa-esquecido | --usar-caixa-aberto]
 *
 * Com caixa já aberto: --encerrar-caixa-esquecido tenta o encerramento administrativo;
 * --usar-caixa-aberto opera dentro dele (sem abrir) e só tenta fechar no fim.
 */
import { randomBytes, randomUUID } from 'node:crypto';

const BASE = 'http://127.0.0.1:3002';
const [slug, ...flags] = process.argv.slice(2);
const encerrarEsquecido = flags.includes('--encerrar-caixa-esquecido');
const usarCaixaAberto = flags.includes('--usar-caixa-aberto');
const email = process.env.SIM_EMAIL;
const senha = process.env.SIM_SENHA;
if (!slug || !email || !senha) throw new Error('uso: SIM_EMAIL=… SIM_SENHA=… functional-simulacao-dia-dev.ts <slug>');
if (new URL(BASE).hostname !== '127.0.0.1') throw new Error('DEV_ONLY');

type Jar = { nome: string; cookie: string };
type Step = { step: string; ator: string; method: string; path: string; status: number; esperado: 'ok' | 'excecao'; correlationId: string; note?: string };
const steps: Step[] = [];

async function call<T = any>(jar: Jar, step: string, method: string, path: string, body?: unknown, ok: number[] = [200, 201, 204]): Promise<T> {
  const correlationId = randomUUID();
  const res = await fetch(BASE + path, {
    method,
    headers: { cookie: jar.cookie, 'x-correlation-id': correlationId, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = text;
  try { data = JSON.parse(text); } catch { /* texto */ }
  const esperado = ok.some((s) => s >= 400) ? 'excecao' : 'ok';
  const entry: Step = { step, ator: jar.nome, method, path: path.split('?')[0]!, status: res.status, esperado, correlationId };
  if (data && typeof data === 'object' && 'error' in data) entry.note = String(data.error).slice(0, 160);
  steps.push(entry);
  if (res.status === 429 && !ok.includes(429)) {
    // Limite de segurança do portal (10 aberturas/min por IP): a tentativa barrada fica na trilha; espera e repete.
    entry.esperado = 'excecao';
    await new Promise((r) => setTimeout(r, (Number(res.headers.get('retry-after')) || 10) * 1000 + 500));
    return call<T>(jar, step, method, path, body, ok);
  }
  if (!ok.includes(res.status)) throw Object.assign(new Error(`${step}: HTTP ${res.status} ${entry.note ?? text.slice(0, 160)}`), { data });
  const set = res.headers.getSetCookie();
  if (set.length) {
    const atual = new Map(jar.cookie.split('; ').filter(Boolean).map((c) => [c.split('=')[0], c] as const));
    for (const c of set) { const kv = c.split(';', 1)[0]!; atual.set(kv.split('=')[0], kv); }
    jar.cookie = [...atual.values()].filter((c) => !/=$/.test(c)).join('; ');
  }
  return data as T;
}

const dono: Jar = { nome: 'dono', cookie: '' };
const atendente: Jar = { nome: 'atendente', cookie: '' };
const anonimo: Jar = { nome: 'anônimo', cookie: '' };
const reais = (n: number) => Math.round(n * 100) / 100;
const pick = <T>(arr: T[], i: number) => arr[i % arr.length]!;
const fone = (i: number) => `2790002${String(4000 + i).padStart(4, '0')}`;
const sufixo = randomUUID().slice(0, 4);

type Produto = { id: string; nome: string; precoUnit?: number; preco?: number; exigePreparo?: boolean; ativo?: boolean; gruposOpcionais?: Array<{ opcoes: Array<{ id: string; precoAdicional: number }> }> };
type Pedido = { id: string; status: string; itens: Array<{ id: string; produtoId: string; quantidade: number; status?: string }> };
type Detalhe = { id: string; numero: number; total: number; pedidos: Pedido[] };

const caixaEsperado = { dinheiro: 0, pix: 0, debito: 0, credito: 0, sangria: 0, suprimento: 0 };
function registrarPagamento(forma: string, valor: number) {
  if (forma === 'DINHEIRO') caixaEsperado.dinheiro += valor;
  if (forma === 'PIX') caixaEsperado.pix += valor;
  if (forma === 'CARTAO_DEBITO') caixaEsperado.debito += valor;
  if (forma === 'CARTAO_CREDITO') caixaEsperado.credito += valor;
}

async function main() {
  // ---- 16h20: dono chega ----
  await call(anonimo, 'login com senha errada', 'POST', '/api/auth/login', { email, senha: randomBytes(9).toString('base64url') }, [401]);
  await call(dono, 'login do dono', 'POST', '/api/auth/login', { email, senha });
  const me = await call(dono, 'quem está logado', 'GET', '/api/auth/me');
  const ctx = await call(dono, 'contexto da operação', 'GET', '/api/operacao/contexto');
  await call(dono, 'bloqueio de escrita', 'GET', '/api/operacao/write-freeze-status', undefined, [200, 403]);
  await call(dono, 'dashboard', 'GET', '/api/operacao/dashboard');
  const pvs = await call<Array<{ id: string; nome: string }>>(dono, 'pontos de venda', 'GET', '/api/operacao/pontos-venda');
  const pv = pvs[0]!.id;
  const temCozinha = Boolean(ctx?.temCozinha ?? ctx?.capabilities?.kitchen ?? true);
  const controlaEstoque = Boolean(ctx?.controlaEstoque ?? ctx?.capabilities?.inventory);

  const caixaAtual = await call(dono, 'consultar caixa', 'GET', `/api/operacao/caixa?pontoVendaId=${pv}`);
  const sessaoAberta = caixaAtual?.sessao?.id ?? caixaAtual?.id;
  let caixaJaAberto = Boolean(caixaAtual?.aberto || caixaAtual?.sessao?.status === 'ABERTO');
  if (caixaJaAberto) {
    if (!encerrarEsquecido && !usarCaixaAberto) throw new Error('Há caixa aberto; use --encerrar-caixa-esquecido ou --usar-caixa-aberto.');
    if (encerrarEsquecido) {
      await call(dono, 'encerrar caixa esquecido aberto (administrativo)', 'POST', `/api/operacao/caixa/sessoes/${sessaoAberta}/encerramento-administrativo`, {
        motivo: 'Caixa de outro dia esquecido aberto; encerrado antes do turno (simulação TAP-209)',
      });
      caixaJaAberto = false;
    }
  }

  // Equipe: atendente do turno (fictício).
  const senhaAtendente = randomBytes(18).toString('base64url');
  const emailAtendente = `sim-atendente-${randomUUID().slice(0, 8)}@example.invalid`;
  await call(dono, 'cadastrar atendente do turno', 'POST', '/api/usuarios', {
    nome: `Sim Atendente ${sufixo}`, email: emailAtendente, senha: senhaAtendente,
    permissoesOperacao: ['command.operate', 'payment.receive'],
  }, [201, 400]).catch(async () => {
    await call(dono, 'cadastrar atendente do turno (sem permissões individuais)', 'POST', '/api/usuarios', { nome: `Sim Atendente ${sufixo}`, email: emailAtendente, senha: senhaAtendente });
  });
  await call(atendente, 'login do atendente', 'POST', '/api/auth/login', { email: emailAtendente, senha: senhaAtendente });
  await call(atendente, 'atendente tenta alterar capacidades (sem permissão)', 'PATCH', '/api/operacao/capacidades', { kitchen: true }, [401, 403]);

  // Produtos do cardápio.
  const lista = await call<any>(dono, 'listar produtos', 'GET', '/api/operacao/produtos');
  const produtos: Produto[] = (Array.isArray(lista) ? lista : lista.produtos ?? lista.items ?? []).filter((p: Produto) => p.ativo !== false);
  const preco = (p: Produto) => Number(p.precoUnit ?? p.preco ?? 0);
  const espetos = produtos.filter((p) => /^C\. /i.test(p.nome) && preco(p) > 0);
  const bebidas = produtos.filter((p) => /stella|refrigerante|coca|suco|água|agua/i.test(p.nome) && preco(p) > 0);
  const porcoes = produtos.filter((p) => /batata|porç/i.test(p.nome) && preco(p) > 0);
  if (!espetos.length || !bebidas.length) throw new Error(`cardápio sem espetos/bebidas reconhecíveis (${produtos.length} produtos)`);
  const comPreparo = espetos.concat(porcoes);
  const semPreparo = bebidas.filter((b) => !b.exigePreparo);

  if (controlaEstoque) {
    const usados = new Set([...comPreparo, ...bebidas, ...produtos.filter((p) => /vinagrete|jantinha/i.test(p.nome))]);
    for (const p of usados) {
      await call(dono, `entrada de estoque (${p.nome})`, 'POST', '/api/operacao/estoque/entrada', { pontoVendaId: pv, produtoId: p.id, quantidade: 60, observacao: 'Reposição do turno (simulação)' });
    }
  }

  // ---- 16h30: abre o caixa ----
  await call(dono, 'abrir caixa com troco inválido', 'POST', '/api/operacao/caixa/abrir', { pontoVendaId: pv, trocoInicial: -5 }, [400]);
  const troco = 100;
  if (caixaJaAberto) {
    await call(dono, 'abrir caixa com outro já aberto (recusado)', 'POST', '/api/operacao/caixa/abrir', { pontoVendaId: pv, trocoInicial: troco, confirmarDataDiferente: true }, [400, 409]);
  } else {
    await call(dono, 'abrir caixa', 'POST', '/api/operacao/caixa/abrir', { pontoVendaId: pv, trocoInicial: troco, produtoIds: produtos.map((p) => p.id), confirmarDataDiferente: true });
  }

  // Só o que está no cardápio do turno pode ser vendido.
  const turno = await call<any>(dono, 'consultar cardápio do turno', 'GET', `/api/operacao/caixa/cardapio?pontoVendaId=${pv}`);
  const noTurno = new Set<string>(turno?.produtoIds ?? []);
  if (noTurno.size) {
    for (const arr of [espetos, bebidas, porcoes, comPreparo, semPreparo, produtos]) {
      const keep = arr.filter((p) => noTurno.has(p.id));
      arr.splice(0, arr.length, ...keep);
    }
    if (!espetos.length || !bebidas.length) throw new Error('cardápio do turno sem espetos/bebidas');
  }

  const detalhe = (jar: Jar, id: string) => call<Detalhe>(jar, 'consultar comanda', 'GET', `/api/operacao/comandas/${id}`);
  const item = (p: Produto, quantidade: number, comOpcional = false) => ({
    produtoId: p.id, quantidade,
    ...(comOpcional && p.gruposOpcionais?.[0]?.opcoes?.[0] ? { opcionais: [{ opcionalId: p.gruposOpcionais[0].opcoes[0].id }] } : {}),
  });

  // ---- 18h: portal do cliente (QR code) ----
  const portalBase = `/api/public/cervejarias/${slug}/pontos-venda/${pv}`;
  await call(anonimo, 'cliente abre o portal', 'GET', `/api/public/cervejarias/${slug}/info`);
  await call(anonimo, 'portal: telefone inválido', 'POST', `${portalBase}/comandas`, { nome: 'Sim Cliente Errado', telefone: '123' }, [400]);
  await call(anonimo, 'portal: pedir sem sessão', 'POST', `${portalBase}/comanda/pedidos`, { itens: [{ produtoId: espetos[0]!.id, quantidade: 1 }] }, [401, 403]);
  const portal: Array<{ jar: Jar; comandaId: string }> = [];
  const idsNoPortal = new Set<string>();
  const coletarIds = (v: unknown): void => {
    if (Array.isArray(v)) { v.forEach(coletarIds); return; }
    if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) { if ((k === 'id' || k === 'produtoId') && typeof x === 'string') idsNoPortal.add(x); else coletarIds(x); }
    }
  };
  let espetosPortal = espetos;
  let bebidasPortal = semPreparo.length ? semPreparo : bebidas;
  for (let i = 0; i < 6; i++) {
    const jar: Jar = { nome: `cliente portal ${i + 1}`, cookie: '' };
    const r = await call<any>(jar, 'portal: abrir comanda', 'POST', `${portalBase}/comandas`, { nome: `Sim Cliente Portal ${i + 1} ${sufixo}`, telefone: fone(i) });
    portal.push({ jar, comandaId: r.comanda.id });
    if (i === 0) {
      coletarIds(await call(jar, 'portal: cardápio', 'GET', `${portalBase}/cardapio`));
      espetosPortal = espetos.filter((p) => idsNoPortal.has(p.id));
      // No portal deste cliente só há comida; bebida é pedida no balcão.
      bebidasPortal = comPreparo.concat(produtos.filter((p) => /vinagrete|jantinha/i.test(p.nome))).filter((p) => idsNoPortal.has(p.id) && !espetosPortal.includes(p));
      if (!espetosPortal.length) throw new Error('portal sem espetos no cardápio');
      if (!bebidasPortal.length) bebidasPortal = espetosPortal;
    }
    await call(jar, 'portal: pedido de espetinhos', 'POST', `${portalBase}/comanda/pedidos`, {
      idempotencyKey: randomUUID(),
      itens: [item(pick(espetosPortal, i), 2, true), item(pick(espetosPortal, i + 1), 1), item(pick(bebidasPortal, i), 1)],
    });
  }
  // Cliente volta ao QR com a comanda aberta (reuso).
  await call<any>({ nome: 'cliente portal 1 (outro aparelho)', cookie: '' }, 'portal: reabrir comanda já aberta', 'POST', `${portalBase}/comandas`, { nome: `Sim Cliente Portal 1 ${sufixo}`, telefone: fone(0) });
  await call(portal[0]!.jar, 'portal: consultar comanda', 'GET', `${portalBase}/comanda`);
  await call(portal[1]!.jar, 'portal: segundo pedido', 'POST', `${portalBase}/comanda/pedidos`, { idempotencyKey: randomUUID(), itens: [item(pick(espetosPortal, 3), 2, true)] });

  // ---- balcão: comandas com cliente e vendas instantâneas ----
  const balcao: string[] = [];
  for (let i = 0; i < 4; i++) {
    const c = await call<any>(atendente, 'balcão: abrir comanda com cliente', 'POST', '/api/operacao/comandas', {
      pontoVendaId: pv, tipo: 'APELIDO', identificador: `Sim Balcão ${i + 1} ${sufixo}`,
      clienteNome: `Sim Cliente Balcão ${i + 1} ${sufixo}`, clienteTelefone: fone(10 + i),
      itens: [item(pick(espetos, i + 2), 2, i % 2 === 0), item(pick(semPreparo.length ? semPreparo : bebidas, i + 1), 2)],
    });
    balcao.push(c.id);
  }
  await call(atendente, 'balcão: abrir comanda com dado inválido', 'POST', '/api/operacao/comandas', { pontoVendaId: pv, tipo: 'APELIDO', identificador: '' }, [400]);
  await call(atendente, 'balcão: lançar mais itens', 'POST', `/api/operacao/comandas/${balcao[0]}/pedidos`, { idempotencyKey: randomUUID(), itens: [item(pick(espetos, 0), 3, true)] });

  for (let i = 0; i < 3; i++) {
    const p = pick(semPreparo.length ? semPreparo : bebidas, i);
    const total = reais(preco(p) * 2);
    const forma = pick(['PIX', 'CARTAO_DEBITO', 'DINHEIRO'], i);
    await call(atendente, 'venda avulsa (bebida)', 'POST', '/api/operacao/vendas', {
      pontoVendaId: pv, itens: [{ produtoId: p.id, quantidade: 2 }],
      pagamentos: [{ forma, valor: total, ...(forma === 'DINHEIRO' ? { valorRecebido: Math.ceil(total / 10) * 10 } : {}) }],
    });
    registrarPagamento(forma, total);
  }
  await call(atendente, 'venda avulsa com pagamento a menor', 'POST', '/api/operacao/vendas', {
    pontoVendaId: pv, itens: [{ produtoId: semPreparo[0]?.id ?? bebidas[0]!.id, quantidade: 1 }], pagamentos: [{ forma: 'PIX', valor: 0.5 }],
  }, [400, 409]);

  // ---- cozinha ----
  const todas = [...portal.map((p) => p.comandaId), ...balcao];
  const fecharAntes = balcao[1]!;
  const d1 = await detalhe(dono, fecharAntes);
  // Depende da configuração da empresa: bloqueia (409) ou deixa pagar antes de a cozinha entregar.
  const jaPagas = new Set<string>();
  await call(dono, 'fechar comanda com pedido na cozinha', 'POST', `/api/operacao/comandas/${fecharAntes}/pagamentos`, { pagamentos: [{ forma: 'PIX', valor: reais(Number(d1.total)) }] }, [200, 400, 409]);
  if (steps[steps.length - 1]!.status === 200) {
    jaPagas.add(fecharAntes);
    registrarPagamento('PIX', reais(Number(d1.total)));
  } else steps[steps.length - 1]!.esperado = 'excecao';

  // Cancelamentos antes do preparo.
  const dCancel = await detalhe(dono, balcao[2]!);
  const bebidaItem = dCancel.pedidos.flatMap((p) => p.itens).find((i) => semPreparo.some((s) => s.id === i.produtoId));
  if (bebidaItem) await call(dono, 'cancelar bebida (imediato)', 'DELETE', `/api/operacao/comandas/${balcao[2]}/itens/${bebidaItem.id}`, { quantidade: 1 });
  const espetoPend = dCancel.pedidos.find((p) => p.status === 'RECEBIDO' && p.itens.some((i) => comPreparo.some((c) => c.id === i.produtoId)));
  const espetoItem = espetoPend?.itens.find((i) => comPreparo.some((c) => c.id === i.produtoId));
  if (temCozinha && espetoPend && espetoItem) {
    await call(dono, 'cancelar espetinho (pendente)', 'DELETE', `/api/operacao/comandas/${balcao[2]}/itens/${espetoItem.id}`, {});
    await call(dono, 'cancelar o mesmo espetinho de novo (recusado)', 'DELETE', `/api/operacao/comandas/${balcao[2]}/itens/${espetoItem.id}`, {}, [409]);
    await call(dono, 'cozinha confirma cancelamento', 'PATCH', `/api/operacao/cozinha/${espetoPend.id}/itens/${espetoItem.id}/confirmar-cancelamento`, {});
  }

  if (temCozinha) {
    let pedidoDaCozinha: string | undefined;
    for (const id of todas) {
      const d = await detalhe(dono, id);
      for (const pedido of d.pedidos) {
        let atual = pedido.status;
        for (const proximo of ['EM_PREPARO', 'PRONTO', 'ENTREGUE']) {
          if (['ENTREGUE', 'CANCELADO', 'CANCELAMENTO_PENDENTE'].includes(atual)) break;
          if (atual === 'PRONTO' && proximo !== 'ENTREGUE') continue;
          if (atual === 'EM_PREPARO' && proximo === 'EM_PREPARO') continue;
          await call(dono, `cozinha: ${proximo.toLowerCase()}`, 'PATCH', `/api/operacao/cozinha/${pedido.id}/status`, { status: proximo, expectedStatus: atual }, [200, 404]);
          if (steps[steps.length - 1]!.status === 404) {
            // Pedido só com itens sem preparo não vai para a cozinha: o balcão confirma que serviu.
            Object.assign(steps[steps.length - 1]!, { step: 'cozinha: pedido sem preparo (recusado)', esperado: 'excecao' });
            if (!jaPagas.has(id)) await call(dono, 'balcão: confirmar pedido servido', 'POST', `/api/operacao/comandas/${id}/atendimento-balcao`, { pedidoIds: [pedido.id] });
            break;
          }
          pedidoDaCozinha = pedido.id;
          atual = proximo;
        }
      }
    }
    await call(dono, 'cozinha: avançar com status desatualizado (recusado)', 'PATCH', `/api/operacao/cozinha/${pedidoDaCozinha}/status`, { status: 'EM_PREPARO', expectedStatus: 'RECEBIDO' }, [400, 409]);
  }

  // Cancelamento de item já entregue, com motivo.
  const dEnt = await detalhe(dono, portal[2]!.comandaId);
  const entregue = dEnt.pedidos.flatMap((p) => p.itens).find((i) => i.quantidade >= 2);
  if (entregue) {
    await call(dono, 'cancelar item entregue com motivo', 'DELETE', `/api/operacao/comandas/${portal[2]!.comandaId}/itens/${entregue.id}`, {
      quantidade: 1, quantidadeEsperada: entregue.quantidade, motivo: 'Espetinho caiu no chão', tratamentoEstoque: 'PREPARADO_ENTREGUE_OU_PERDIDO', idempotencyKey: randomUUID(),
    });
  }

  // Cliente do portal pede a conta.
  for (const p of portal.slice(0, 4)) await call(p.jar, 'portal: pedir a conta', 'POST', `${portalBase}/comanda/solicitar-pagamento`, {});

  // ---- 20h: sangria ----
  await call(dono, 'sangria com valor inválido', 'POST', '/api/operacao/caixa/movimentos', { pontoVendaId: pv, tipo: 'SANGRIA', valor: 0 }, [400]);
  await call(dono, 'suprimento de troco', 'POST', '/api/operacao/caixa/movimentos', { pontoVendaId: pv, tipo: 'SUPRIMENTO', valor: 50, observacao: 'Troco extra' });
  caixaEsperado.suprimento += 50;

  // ---- pagamentos ----
  await call(dono, 'desconto na comanda', 'PATCH', `/api/operacao/comandas/${portal[3]!.comandaId}/desconto`, { desconto: 5 });
  const formas = ['CARTAO_CREDITO', 'PIX', 'CARTAO_DEBITO', 'CARTAO_CREDITO', 'DINHEIRO'];
  const pendente = portal[5]!.comandaId;
  let contaPendenteValor = 0;
  for (const [i, id] of todas.entries()) {
    if (jaPagas.has(id)) continue;
    const d = await detalhe(dono, id);
    const total = reais(Number(d.total));
    if (id === pendente) {
      await call(dono, 'fechar comanda deixando pendente (fiado)', 'POST', `/api/operacao/comandas/${id}/pagamentos`, { deixarPendente: true });
      contaPendenteValor = total;
      continue;
    }
    if (i === 0) {
      await call(dono, 'pagar a mais no cartão (recusado)', 'POST', `/api/operacao/comandas/${id}/pagamentos`, { pagamentos: [{ forma: 'CARTAO_CREDITO', valor: total + 100 }] }, [400, 409]);
      const metade = reais(Math.floor(total / 2));
      await call(dono, 'pagamento dividido (PIX + crédito)', 'POST', `/api/operacao/comandas/${id}/pagamentos`, { pagamentos: [{ forma: 'PIX', valor: metade }, { forma: 'CARTAO_CREDITO', valor: reais(total - metade) }] });
      registrarPagamento('PIX', metade); registrarPagamento('CARTAO_CREDITO', reais(total - metade));
      continue;
    }
    const forma = pick(formas, i);
    await call(dono, `fechar comanda (${forma})`, 'POST', `/api/operacao/comandas/${id}/pagamentos`, {
      pagamentos: [{ forma, valor: total, ...(forma === 'DINHEIRO' ? { valorRecebido: Math.ceil(total / 50) * 50 } : {}) }],
    });
    registrarPagamento(forma, total);
  }

  // Comanda aberta por engano e cancelada.
  const engano = await call<any>(atendente, 'abrir comanda por engano', 'POST', '/api/operacao/comandas', { pontoVendaId: pv, tipo: 'APELIDO', identificador: `Sim Engano ${sufixo}` });
  await call(atendente, 'atendente tenta cancelar comanda', 'POST', `/api/operacao/comandas/${engano.id}/cancelar`, {}, [200, 403]).catch(() => undefined);
  const ultima = steps[steps.length - 1]!;
  if (ultima.status === 403) await call(dono, 'dono cancela comanda aberta por engano', 'POST', `/api/operacao/comandas/${engano.id}/cancelar`, {});

  // Conta pendente: cliente paga parte no mesmo dia.
  const contas = await call<any[]>(dono, 'listar contas pendentes', 'GET', '/api/operacao/contas-pendentes');
  const conta = contas.find((c) => c.comanda?.id === pendente);
  if (conta && contaPendenteValor > 2) {
    await call(dono, 'receber conta pendente acima do saldo (recusado)', 'POST', `/api/operacao/contas-pendentes/${conta.id}/pagamentos`, { pontoVendaId: pv, pagamentos: [{ forma: 'PIX', valor: contaPendenteValor + 50 }] }, [400]);
    const parte = reais(Math.floor(contaPendenteValor / 2));
    await call(dono, 'receber parte da conta pendente', 'POST', `/api/operacao/contas-pendentes/${conta.id}/pagamentos`, { pontoVendaId: pv, pagamentos: [{ forma: 'PIX', valor: parte }] });
    registrarPagamento('PIX', parte);
  }

  // ---- 23h30: fecha o caixa (R$ 2 a menos na gaveta: divergência real) ----
  await call(dono, 'sangria do fim do dia', 'POST', '/api/operacao/caixa/movimentos', { pontoVendaId: pv, tipo: 'SANGRIA', valor: 50, observacao: 'Depósito' });
  caixaEsperado.sangria += 50;
  const dinheiroGaveta = reais(troco + caixaEsperado.dinheiro + caixaEsperado.suprimento - caixaEsperado.sangria - 2);
  await call(dono, 'fechar caixa', 'POST', '/api/operacao/caixa/fechar', {
    pontoVendaId: pv, contadoDinheiro: dinheiroGaveta, contadoPix: reais(caixaEsperado.pix),
    contadoCartaoDebito: reais(caixaEsperado.debito), contadoCartaoCredito: reais(caixaEsperado.credito),
    observacaoFechamento: 'Fechamento da simulação TAP-209 (R$ 2,00 a menos na gaveta de propósito)',
  }, [200, 201, 400, 409]); // 400/409: comandas ou pedidos de outros turnos ainda abertos
  await call(dono, 'dashboard depois do turno', 'GET', '/api/operacao/dashboard');
  await call(atendente, 'logout do atendente', 'POST', '/api/auth/logout', {});
  await call(dono, 'logout do dono', 'POST', '/api/auth/logout', {});
  return { usuario: me?.usuario?.papel ?? me?.papel, caixaEsperado, comandas: todas.length };
}

try {
  const r = await main();
  console.log(JSON.stringify({ ok: true, ...r, steps }, null, 2));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: (error as Error).message, steps }, null, 2));
  process.exitCode = 1;
}
