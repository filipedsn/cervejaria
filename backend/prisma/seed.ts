import '../src/lib/load-env.js';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/utils.js';
import { assertSeedPermitido, resolverSenhaAdminSeed } from '../src/lib/seed-policy.js';

// Seed só de desenvolvimento local (TAP-211): sem senha fixa de admin e sem alterar admin existente.
assertSeedPermitido();

const prisma = new PrismaClient();
const SEED_ADMIN_EMAIL = 'contato@quivercloud.com.br';

async function main() {
  const adminSenha = resolverSenhaAdminSeed();
  const adminSenhaHash = await hashPassword(adminSenha.senha);
  const demoSenhaHash = await hashPassword('123456');

  const adminExistente = await prisma.usuario.findUnique({ where: { email: SEED_ADMIN_EMAIL }, select: { id: true } });
  await prisma.usuario.upsert({
    where: { email: SEED_ADMIN_EMAIL },
    update: {},
    create: {
      nome: 'Admin Quiver Cloud',
      email: SEED_ADMIN_EMAIL,
      senhaHash: adminSenhaHash,
      papel: 'ADMIN',
    },
  });

  const cervejaria = await prisma.cervejaria.upsert({
    where: { slug: 'demo-chopp' },
    update: {},
    create: {
      nome: 'Demo Chopp Móvel',
      slug: 'demo-chopp',
      usuarios: {
        create: {
          nome: 'João Dono',
          email: 'dono@demo.com',
          senhaHash: demoSenhaHash,
          papel: 'DONO',
        },
      },
    },
  });

  await prisma.configuracaoOperacional.upsert({
    where: { cervejariaId: cervejaria.id },
    update: {},
    create: { cervejariaId: cervejaria.id, setupCompletedAt: new Date(), tapsEnabled: true },
  });

  // Modelo canônico: exatamente um PDV ativo com configuração própria.
  const pontoVenda = await prisma.pontoVenda.findFirst({ where: { cervejariaId: cervejaria.id, ativo: true }, orderBy: { createdAt: 'asc' } })
    ?? await prisma.pontoVenda.create({ data: { cervejariaId: cervejaria.id, nome: 'Principal', ativo: true, usaCaixa: true } });
  await prisma.configuracaoPontoVenda.upsert({
    where: { pontoVendaId: pontoVenda.id },
    update: {},
    create: {
      cervejariaId: cervejaria.id,
      pontoVendaId: pontoVenda.id,
      tapsEnabled: true,
      inventoryEnabled: false,
      kitchenEnabled: false,
      kitchenItemsChargeAtLaunch: false,
      allowCloseComandaWithPendingKitchenOrders: false,
      whatsappPedidoProntoEnabled: false,
      whatsappPedidoProntoNaCozinha: false,
    },
  });

  await prisma.usuario.upsert({
    where: { email: 'atendente@demo.com' },
    update: {},
    create: {
      nome: 'Maria Atendente',
      email: 'atendente@demo.com',
      senhaHash: demoSenhaHash,
      papel: 'ATENDENTE',
      cervejariaId: cervejaria.id,
    },
  });

  const produtos = [
    {
      nome: 'Pilsen',
      descricao: 'Cerveja leve e refrescante',
      cor: '#F5C842',
      estilo: 'Pilsen',
      precos: [
        { volumeMl: 300, preco: 8 },
        { volumeMl: 500, preco: 12 },
        { volumeMl: 700, preco: 16 },
      ],
    },
    {
      nome: 'IPA',
      descricao: 'Amargor marcante, notas cítricas',
      cor: '#E67E22',
      estilo: 'IPA',
      precos: [
        { volumeMl: 300, preco: 10 },
        { volumeMl: 500, preco: 15 },
        { volumeMl: 700, preco: 20 },
      ],
    },
    {
      nome: 'Weiss',
      descricao: 'Trigo, levemente frutada',
      cor: '#FAD7A0',
      estilo: 'Weiss',
      precos: [
        { volumeMl: 300, preco: 9 },
        { volumeMl: 500, preco: 14 },
        { volumeMl: 700, preco: 18 },
      ],
    },
  ];

  for (const p of produtos) {
    const existing = await prisma.produto.findFirst({
      where: { cervejariaId: cervejaria.id, nome: p.nome },
    });
    if (!existing) {
      await prisma.produto.create({
        data: {
          nome: p.nome,
          descricao: p.descricao,
          cor: p.cor,
          estilo: p.estilo,
          cervejariaId: cervejaria.id,
          pontoVendaId: pontoVenda.id,
          precos: { create: p.precos },
        },
      });
    }
  }

  const createdProdutos = await prisma.produto.findMany({
    where: { cervejariaId: cervejaria.id },
    orderBy: { nome: 'asc' },
  });

  for (let i = 0; i < Math.min(4, createdProdutos.length); i++) {
    const tapNum = i + 1;
    await prisma.tap.upsert({
      where: { pontoVendaId_numero: { pontoVendaId: pontoVenda.id, numero: tapNum } },
      update: { produtoId: createdProdutos[i % createdProdutos.length].id },
      create: {
        numero: tapNum,
        nome: `Tap ${tapNum}`,
        produtoId: createdProdutos[i % createdProdutos.length].id,
        cervejariaId: cervejaria.id,
        pontoVendaId: pontoVenda.id,
      },
    });
  }

  console.log('Seed concluído!');
  if (adminExistente) {
    console.log(`Login admin: ${SEED_ADMIN_EMAIL} (já existia; senha não foi alterada)`);
  } else if (adminSenha.gerada) {
    console.log(`Login admin: ${SEED_ADMIN_EMAIL} / ${adminSenha.senha} (gerada agora; guarde, não será mostrada de novo)`);
  } else {
    console.log(`Login admin: ${SEED_ADMIN_EMAIL} / senha de SEED_ADMIN_PASSWORD`);
  }
  console.log('Login dono: dono@demo.com / 123456');
  console.log('Login atendente: atendente@demo.com / 123456');
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
