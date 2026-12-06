import { createHash } from 'node:crypto';
import { addActionEntity, addActionFact, currentActionScope, setActionIdentity, setActionLabel, type ActionScope } from './action-scope.js';
import { snapshotObject } from './object-snapshot.js';

/**
 * TAP-209 — login, logout, esqueci a senha e redefinição na trilha funcional.
 * Só observa: nunca recebe senha, token nem hash de senha. No login que deu certo o
 * e-mail do usuário fica visível (decisão de produto); no login recusado o e-mail
 * digitado pode ser de outra pessoa e só entra mascarado ou como hash curto.
 */

const PAPEL: Record<string, string> = { DONO: 'dono', ATENDENTE: 'atendente', ADMIN: 'administrador' };

export type UsuarioLogin = {
  id: string;
  nome?: string | null;
  email?: string | null;
  papel?: string | null;
  cervejariaId?: string | null;
  cervejaria?: { slug?: string | null } | null;
};

export type MotivoLoginRecusado = 'credenciais_invalidas' | 'empresa_inativa';

const MOTIVO_LOGIN: Record<MotivoLoginRecusado, string> = {
  credenciais_invalidas: 'e-mail ou senha não conferem',
  empresa_inativa: 'empresa inativa',
};

function identidade(u: UsuarioLogin, scope?: ActionScope): void {
  setActionIdentity({
    actor: {
      type: 'usuario',
      id: u.id,
      ...(u.papel ? { role: u.papel } : {}),
      ...(u.nome ? { name: u.nome } : {}),
      ...(u.email ? { email: u.email } : {}),
    },
    cervejariaId: u.cervejariaId,
    slug: u.cervejaria?.slug,
  }, scope);
  addActionEntity('usuario', u.id, scope);
}

export function registrarLogin(u: UsuarioLogin, scope?: ActionScope): void {
  identidade(u, scope);
  setActionLabel('app.login.resultado', 'entrou', scope);
  const papel = u.papel ? PAPEL[u.papel] ?? u.papel.toLowerCase() : undefined;
  addActionFact(`Login de ${u.nome || 'usuário'}${papel ? ` (${papel})` : ''}`, scope);
}

/** "fulano@example.com" → "f***@e***.com". Sem @ ou sem domínio: só a primeira letra. */
export function mascararEmail(email: string): string {
  const e = email.trim().toLowerCase();
  const arroba = e.lastIndexOf('@');
  if (arroba < 1) return e ? `${e[0]}***` : '';
  const local = e.slice(0, arroba);
  const dominio = e.slice(arroba + 1);
  const ponto = dominio.lastIndexOf('.');
  const nomeDominio = ponto > 0 ? dominio.slice(0, ponto) : dominio;
  const tld = ponto > 0 ? dominio.slice(ponto) : '';
  return `${local[0]}***@${nomeDominio ? `${nomeDominio[0]}***` : '***'}${tld}`;
}

/** Hash curto e estável do e-mail normalizado: liga tentativas repetidas sem guardar o e-mail. */
export function hashCurtoEmail(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 12);
}

export function registrarLoginRecusado(
  motivo: MotivoLoginRecusado,
  c: { email?: string | null; usuario?: UsuarioLogin },
  scope: ActionScope | undefined = currentActionScope(),
): void {
  if (c.usuario) identidade(c.usuario, scope);
  setActionLabel('app.login.resultado', 'recusado', scope);
  setActionLabel('app.login.motivo', MOTIVO_LOGIN[motivo], scope);
  const email = c.email?.trim();
  if (email) {
    setActionLabel('app.login.email_mascarado', mascararEmail(email), scope);
    setActionLabel('app.login.email_hash', hashCurtoEmail(email), scope);
  }
  // "Dados enviados" sairia com o corpo da requisição (e-mail digitado inteiro): fica só o mascarado.
  if (scope) scope.objects.input = snapshotObject(email ? { email: mascararEmail(email) } : {}, 'login.entrada');
  addActionFact(`Recusado: Login — ${MOTIVO_LOGIN[motivo]}`, scope);
}

export type SessaoNoLogout = 'ativa' | 'expirada' | 'ausente';

/**
 * Logout: quem saiu, mesmo com a sessão já vencida (a tela costuma chamar o logout depois
 * de a sessão expirar). O autor só vem de credencial com assinatura válida.
 */
export function registrarLogout(
  c: { sessao: SessaoNoLogout; usuario?: UsuarioLogin },
  scope: ActionScope | undefined = currentActionScope(),
): void {
  if (c.usuario) identidade(c.usuario, scope);
  setActionLabel('app.logout.sessao', c.sessao, scope);
  const frase = !c.usuario || c.sessao === 'ausente'
    ? 'Saiu (sessão já expirada)'
    : c.sessao === 'expirada'
      ? 'Saiu do sistema (sessão já havia expirado neste aparelho)'
      : 'Saiu do sistema (sessão encerrada neste aparelho)';
  addActionFact(frase, scope);
}

/** Resposta da tela é sempre a mesma (não revela se o e-mail existe); a trilha registra o que de fato aconteceu. */
export function registrarPedidoRedefinicao(
  c: { email: string; usuarioId?: string; emailEnviado: boolean },
  scope?: ActionScope,
): void {
  const email = c.email.trim().toLowerCase();
  addActionEntity('usuario', c.usuarioId, scope);
  setActionLabel('app.login.email', email, scope);
  setActionLabel('app.senha.usuario_encontrado', Boolean(c.usuarioId), scope);
  if (c.usuarioId) setActionLabel('app.senha.email_enviado', c.emailEnviado, scope);
  const resultado = !c.usuarioId
    ? 'e-mail não cadastrado, nada enviado'
    : c.emailEnviado ? 'link enviado por e-mail' : 'link gerado, mas o e-mail não saiu';
  addActionFact(`Pedido de redefinição de senha para ${email} · ${resultado}`, scope);
}

export function registrarSenhaRedefinida(usuarioId: string, scope?: ActionScope): void {
  addActionEntity('usuario', usuarioId, scope);
  addActionFact('Senha redefinida pelo link do e-mail', scope);
}
