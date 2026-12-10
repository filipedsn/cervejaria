-- TAP-232: pagamento parcial por itens com a comanda aberta.
--
-- Fase expand: só cria tabelas novas e uma coluna opcional em Pagamento.
-- Nenhum dado existente muda. Código anterior com o schema novo lê e escreve igual
-- (a coluna nova fica nula e as tabelas novas vazias).
-- DOWN (manual): DROP TABLE "PagamentoParcialItem"; DROP TABLE "PagamentoParcial";
--   ALTER TABLE "Pagamento" DROP COLUMN "pagamentoParcialId";

ALTER TABLE "public"."Pagamento" ADD COLUMN "pagamentoParcialId" TEXT;

CREATE TABLE "public"."PagamentoParcial" (
    "id" TEXT NOT NULL,
    "comandaId" TEXT NOT NULL,
    "cervejariaId" TEXT NOT NULL,
    "sessaoCaixaId" TEXT NOT NULL,
    "valor" DECIMAL(10,2) NOT NULL,
    "registradoPorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PagamentoParcial_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."PagamentoParcialItem" (
    "id" TEXT NOT NULL,
    "pagamentoParcialId" TEXT NOT NULL,
    "itemComandaId" TEXT NOT NULL,
    "quantidade" INTEGER NOT NULL,
    "valor" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "PagamentoParcialItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PagamentoParcialItem_quantidade_check" CHECK ("quantidade" > 0)
);

CREATE INDEX "Pagamento_pagamentoParcialId_idx" ON "public"."Pagamento"("pagamentoParcialId");
CREATE INDEX "PagamentoParcial_comandaId_idx" ON "public"."PagamentoParcial"("comandaId");
CREATE INDEX "PagamentoParcialItem_pagamentoParcialId_idx" ON "public"."PagamentoParcialItem"("pagamentoParcialId");
CREATE INDEX "PagamentoParcialItem_itemComandaId_idx" ON "public"."PagamentoParcialItem"("itemComandaId");

ALTER TABLE "public"."Pagamento" ADD CONSTRAINT "Pagamento_pagamentoParcialId_fkey" FOREIGN KEY ("pagamentoParcialId") REFERENCES "public"."PagamentoParcial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."PagamentoParcial" ADD CONSTRAINT "PagamentoParcial_comandaId_fkey" FOREIGN KEY ("comandaId") REFERENCES "public"."Comanda"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."PagamentoParcialItem" ADD CONSTRAINT "PagamentoParcialItem_pagamentoParcialId_fkey" FOREIGN KEY ("pagamentoParcialId") REFERENCES "public"."PagamentoParcial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."PagamentoParcialItem" ADD CONSTRAINT "PagamentoParcialItem_itemComandaId_fkey" FOREIGN KEY ("itemComandaId") REFERENCES "public"."ItemComanda"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
