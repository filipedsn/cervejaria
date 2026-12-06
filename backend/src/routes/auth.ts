import type { FastifyInstance } from 'fastify';
import { registrarLogin, registrarLoginRecusado, registrarLogout, registrarPedidoRedefinicao, registrarSenhaRedefinida, type SessaoNoLogout } from '../lib/functional/auth-trail.js';
import { resolveSlugByCervejariaId } from '../lib/telemetry-context.js';
import type { JwtPayload } from '../types/auth.js';

import { z } from 'zod';

import rateLimit from '@fastify/rate-limit';

import { prisma } from '../lib/prisma.js';

import { hashPassword, verifyPassword } from '../lib/utils.js';

import { generateResetToken, hashResetToken } from '../lib/tokens.js';

import { sendPasswordResetEmail } from '../lib/email.js';
import { getAppUrl } from '../lib/system-config.js';

import { formatCervejariaAuth } from '../lib/cervejaria-branding.js';

import {

  clearAuthCookie,

  setAuthCookie,

  signUserToken,

} from '../lib/session.js';

import {

  RATE_LIMIT_FORGOT_MAX,

  RATE_LIMIT_LOGIN_MAX,

  RATE_LIMIT_WINDOW,

} from '../lib/security-config.js';
import { rateLimitKeyFromRequest } from '../lib/client-network.js';
import { emitAuthEvent } from '../lib/auth-observability.js';
import { CODE_CERVEJARIA_INATIVA, MSG_CERVEJARIA_INATIVA } from '../lib/cervejaria.js';
import { PERMISSOES_OPERACAO, permissoesIndividuaisAtivas } from '../lib/operacao/permissoes.js';

function authRateLimitKey(request: {
  ip: string;
  raw?: { socket?: { remoteAddress?: string } };
  headers: Record<string, string | string[] | undefined>;
}) {
  return rateLimitKeyFromRequest({
    remoteAddress: request.raw?.socket?.remoteAddress,
    ip: request.ip,
    headers: request.headers,
  });
}

const loginSchema = z.object({

  email: z.string().email(),

  senha: z.string().min(1),

});



const forgotPasswordSchema = z.object({

  email: z.string().email(),

});



const resetPasswordSchema = z.object({

  token: z.string().min(1),

  senha: z.string().min(6),

});



function authResponse(
  usuario: {
    id: string;
    nome: string;
    email: string;
    papel: string;
    cervejariaId: string | null;
    passwordChangedAt: Date;
    podeDarDescontoOperacao?: boolean;
    permissoesOperacao?: string[];
  },
  cervejaria: Parameters<typeof formatCervejariaAuth>[0] | null,
) {
  return {
    usuario: {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
      papel: usuario.papel,
      podeDarDescontoOperacao: usuario.podeDarDescontoOperacao ?? false,
      ...(permissoesIndividuaisAtivas() ? {
        permissoesOperacao: usuario.papel === 'DONO'
          ? [...PERMISSOES_OPERACAO]
          : (usuario.permissoesOperacao ?? []),
      } : {}),
    },
    cervejaria: cervejaria ? formatCervejariaAuth(cervejaria) : null,
  };
}



export async function authRoutes(app: FastifyInstance) {

  await app.register(async (scope) => {

    await scope.register(rateLimit, {

      max: RATE_LIMIT_LOGIN_MAX,

      timeWindow: RATE_LIMIT_WINDOW,

      keyGenerator: authRateLimitKey,

    });



    scope.post('/login', async (request, reply) => {

      const body = loginSchema.parse(request.body);



      const usuario = await prisma.usuario.findUnique({

        where: { email: body.email },
        select: {
          id: true, nome: true, email: true, papel: true, cervejariaId: true,
          senhaHash: true, passwordChangedAt: true, podeDarDescontoOperacao: true,
          ...(permissoesIndividuaisAtivas() ? { permissoesOperacao: true } : {}),
          cervejaria: true,
        },

      });



      if (!usuario || !(await verifyPassword(body.senha, usuario.senhaHash))) {
        emitAuthEvent(request, 'auth.login.failed', {
          reasonCode: 'INVALID_CREDENTIALS',
          statusCode: 401,
          user: null,
          emailHint: body.email,
        });
        registrarLoginRecusado('credenciais_invalidas', { email: body.email });

        return reply.status(401).send({ error: 'E-mail ou senha inválidos' });

      }



      if (usuario.cervejaria && !usuario.cervejaria.ativo) {

        emitAuthEvent(request, 'auth.login.rejected', { reasonCode: 'TENANT_INACTIVE', user: usuario, role: usuario.papel, statusCode: 403 });

        registrarLoginRecusado('empresa_inativa', { email: body.email, usuario });

        return reply.status(403).send({ error: MSG_CERVEJARIA_INATIVA, code: CODE_CERVEJARIA_INATIVA });

      }



      const token = signUserToken(app, usuario);

      setAuthCookie(reply, token);

      emitAuthEvent(request, 'auth.login.succeeded', { user: usuario, role: usuario.papel, statusCode: 200 });

      registrarLogin(usuario);

      return authResponse(usuario, usuario.cervejaria);

    });

  });



  await app.register(async (scope) => {

    await scope.register(rateLimit, {

      max: RATE_LIMIT_FORGOT_MAX,

      timeWindow: RATE_LIMIT_WINDOW,

      keyGenerator: authRateLimitKey,

    });



    scope.post('/forgot-password', async (request) => {

      const body = forgotPasswordSchema.parse(request.body);

      const usuario = await prisma.usuario.findUnique({ where: { email: body.email }, select: { id: true, email: true } });



      if (usuario) {

        const rawToken = generateResetToken();

        const tokenHash = hashResetToken(rawToken);

        const expiresAt = new Date(Date.now() + 60 * 60 * 1000);



        await prisma.passwordResetToken.updateMany({

          where: { usuarioId: usuario.id, usedAt: null },

          data: { usedAt: new Date() },

        });



        await prisma.passwordResetToken.create({

          data: { usuarioId: usuario.id, tokenHash, expiresAt },

        });



        const appUrl = await getAppUrl();

        const resetUrl = `${appUrl}/reset-password?token=${rawToken}`;

        let emailEnviado = false;
        try {
          await sendPasswordResetEmail(usuario.email, resetUrl);
          emailEnviado = true;
        } catch (error) {
          registrarPedidoRedefinicao({ email: body.email, usuarioId: usuario.id, emailEnviado: false });
          if (process.env.NODE_ENV === 'production') throw error;
          request.log.warn({ err: error }, 'Password reset email unavailable in development; token retained');
        }
        if (emailEnviado) registrarPedidoRedefinicao({ email: body.email, usuarioId: usuario.id, emailEnviado: true });
      } else {
        registrarPedidoRedefinicao({ email: body.email, emailEnviado: false });

      }



      return { message: 'Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.' };

    });

  });



  app.post('/reset-password', async (request, reply) => {

    const body = resetPasswordSchema.parse(request.body);

    const tokenHash = hashResetToken(body.token);



      const resetToken = await prisma.passwordResetToken.findUnique({

        where: { tokenHash },

      });



    if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {

      return reply.status(400).send({ error: 'Link inválido ou expirado. Solicite um novo.' });

    }



    const senhaHash = await hashPassword(body.senha);

    const now = new Date();



    await prisma.$transaction(async (tx) => {
      // The observable Prisma client wraps delegate calls in native Promises,
      // which cannot be passed to Prisma's array transaction API. Claim the
      // one-time token inside an interactive transaction instead.
      const claimedToken = await tx.passwordResetToken.updateMany({
        where: {
          id: resetToken.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });

      if (claimedToken.count !== 1) {
        throw app.httpErrors.badRequest('Link inv\u00e1lido ou expirado. Solicite um novo.');
      }

      await tx.usuario.update({
        where: { id: resetToken.usuarioId },
        data: { senhaHash, passwordChangedAt: now },
        select: { id: true },
      });
    });



    registrarSenhaRedefinida(resetToken.usuarioId);

    return { message: 'Senha redefinida com sucesso. Faça login com a nova senha.' };

  });



  app.post('/logout', async (request, reply) => {

    let sessao: SessaoNoLogout = 'ausente';
    let quem: JwtPayload | undefined;
    try {
      await request.jwtVerify();
      quem = request.user as JwtPayload;
      sessao = 'ativa';
      emitAuthEvent(request, 'auth.logout');
    } catch {
      // Logout is intentionally idempotent. A tela costuma sair com a sessão já vencida:
      // a assinatura ainda identifica quem saiu. Só a expiração é ignorada; credencial
      // sem assinatura válida (ou de outro segredo) continua recusada e o autor fica desconhecido.
      try {
        const payload = await request.jwtVerify<JwtPayload>({ decode: {}, verify: { ignoreExpiration: true } });
        if (payload && typeof payload.sub === 'string' && typeof payload.papel === 'string') {
          quem = payload;
          sessao = 'expirada';
        }
      } catch {
        // sem sessão válida
      }
    }
    let slug: string | undefined;
    try {
      slug = quem?.cervejariaId ? await resolveSlugByCervejariaId(quem.cervejariaId) : undefined;
    } catch {
      // sem slug: a ação sai com a empresa pelo id
    }
    try {
      registrarLogout({
        sessao,
        ...(quem ? {
          usuario: {
            id: quem.sub, nome: quem.nome, email: quem.email, papel: quem.papel,
            cervejariaId: quem.cervejariaId, cervejaria: slug ? { slug } : null,
          },
        } : {}),
      });
    } catch {
      // trilha é best-effort: o logout nunca falha por ela
    }

    clearAuthCookie(reply);

    return { message: 'Logout realizado' };

  });



  app.get('/me', { preHandler: [app.authenticate] }, async (request, reply) => {

    const user = request.user;



    const usuario = await prisma.usuario.findUnique({

      where: { id: user.sub },
      select: {
        id: true, nome: true, email: true, papel: true, cervejariaId: true,
        podeDarDescontoOperacao: true,
        ...(permissoesIndividuaisAtivas() ? { permissoesOperacao: true } : {}),
        cervejaria: true,
      },

    });



    if (!usuario) {

      return reply.status(404).send({ error: 'Usuário não encontrado' });

    }



    if (usuario.cervejaria && !usuario.cervejaria.ativo) {

      return reply.status(403).send({ error: MSG_CERVEJARIA_INATIVA, code: CODE_CERVEJARIA_INATIVA });

    }



    return {
      usuario: {
        id: usuario.id,
        nome: usuario.nome,
        email: usuario.email,
        papel: usuario.papel,
        podeDarDescontoOperacao: usuario.podeDarDescontoOperacao,
        ...(permissoesIndividuaisAtivas() ? {
          permissoesOperacao: usuario.papel === 'DONO'
            ? [...PERMISSOES_OPERACAO]
            : (usuario.permissoesOperacao ?? []),
        } : {}),
      },
      cervejaria: usuario.cervejaria ? formatCervejariaAuth(usuario.cervejaria) : null,
    };

  });

}


