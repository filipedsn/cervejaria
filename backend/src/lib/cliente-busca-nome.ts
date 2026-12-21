import { prisma } from './prisma.js';

/**
 * Letras acentuadas e a letra sem acento correspondente, na mesma posição. O banco usa os
 * pares no `translate` e o termo digitado passa por {@link nomeSemAcento}; o teste confere
 * que os dois lados dão o mesmo resultado.
 */
export const LETRAS_COM_ACENTO = 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝ';
export const LETRAS_SEM_ACENTO = 'aaaaaaeeeeiiiiooooouuuucnyyaaaaaaeeeeiiiiooooouuuucny';

/** "Fábio" e "FABIO" viram "fabio". */
export function nomeSemAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
}

/** Padrão do LIKE para o termo digitado: sem acento, minúsculo e com `%`, `_` e `\` tratados como texto. */
export function padraoBuscaNome(termo: string): string | null {
  const limpo = nomeSemAcento(termo.trim());
  if (!limpo) return null;
  return `%${limpo.replace(/[\\%_]/g, (letra) => `\\${letra}`)}%`;
}

/**
 * Clientes da empresa cujo nome contém o termo, ignorando acento e maiúscula: quem digita
 * "fabio" acha "Fábio" e vice-versa. O `contains` do Prisma ignora só a maiúscula.
 */
export async function idsDeClientesPorNome(cervejariaId: string, termo: string): Promise<string[]> {
  const padrao = padraoBuscaNome(termo);
  if (!padrao) return [];
  const linhas = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM public."Cliente"
    WHERE "cervejariaId" = ${cervejariaId}
      AND ativo = true
      AND "isSistema" = false
      AND translate(lower(nome), ${LETRAS_COM_ACENTO}, ${LETRAS_SEM_ACENTO}) LIKE ${padrao}`;
  return linhas.map((linha) => linha.id);
}
