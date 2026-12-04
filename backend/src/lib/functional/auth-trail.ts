import { addActionEntity, addActionFact, setActionIdentity, setActionLabel, type ActionScope } from './action-scope.js';

/**
 * TAP-209 — login, esqueci a senha e redefinição na trilha funcional.
 * Só observa: nunca recebe senha, token nem hash; o e-mail digitado já aparece
 * em Dados enviados (o e-mail do usuário fica visível por decisão de produto).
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

export function registrarLoginRecusado(
  motivo: MotivoLoginRecusado,
  c: { email?: string | null; usuario?: UsuarioLogin },
  scope?: ActionScope,
): void {
  if (c.usuario) identidade(c.usuario, scope);
  setActionLabel('app.login.resultado', 'recusado', scope);
  setActionLabel('app.login.motivo', MOTIVO_LOGIN[motivo], scope);
  setActionLabel('app.login.email', c.email?.trim().toLowerCase(), scope);
  addActionFact(`Login recusado${c.email ? ` para ${c.email.trim().toLowerCase()}` : ''}: ${MOTIVO_LOGIN[motivo]}`, scope);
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
