import {
  checkForServiceWorkerUpdate,
  scheduleVisibleServiceWorkerUpdateChecks,
} from './pwa-update-checks';
import { marcarAtualizacaoPendente, recarregarSeSeguro } from './pwa-reload';

function bindUpdateChecks(registration: ServiceWorkerRegistration) {
  checkForServiceWorkerUpdate(registration);

  // Clientes com o PWA aberto podem ficar dias sem navegar ou recuperar foco.
  // Verifica periodicamente para aplicar releases sem depender de fechar o app.
  scheduleVisibleServiceWorkerUpdateChecks(
    registration,
    () => document.visibilityState === 'visible',
    (callback, intervalMs) => window.setInterval(callback, intervalMs),
  );

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkForServiceWorkerUpdate(registration);
    } else {
      // App em segundo plano: se não há venda aberta, é a hora de trocar de versão.
      recarregarSeSeguro();
    }
  });

  window.addEventListener('focus', () => checkForServiceWorkerUpdate(registration));

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) checkForServiceWorkerUpdate(registration);
  });
}

/**
 * TAP-225: quando um SW novo assume o controle, a página não recarrega no meio
 * de uma venda. Marca a atualização como pendente e recarrega já se a tela está
 * livre; senão, o aviso "Nova versão disponível" fica visível e a recarga
 * acontece na próxima navegação segura ou no clique (PwaUpdateBanner).
 *
 * Na 1ª instalação (nenhum SW ativo quando a página abriu) a página já é a
 * versão nova: o SW só assume o controle, sem recarga nem aviso.
 */
function bindControllerChange() {
  let primeiraInstalacao = !navigator.serviceWorker.controller;
  void navigator.serviceWorker.getRegistration().then((registration) => {
    if (registration?.active) primeiraInstalacao = false;
  }).catch(() => {});

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (primeiraInstalacao) {
      primeiraInstalacao = false;
      return;
    }
    marcarAtualizacaoPendente();
    recarregarSeSeguro();
  });
}

/** Verifica atualizações do PWA ao abrir o atalho ou retornar ao app. */
export function initPwaUpdateChecks(): void {
  if (!('serviceWorker' in navigator)) return;
  // Em DEV o SW fica desligado (vite.config devOptions.enabled=false).
  if (!import.meta.env.PROD) return;

  bindControllerChange();

  // Registro direto (sem o helper virtual:pwa-register): o modo autoUpdate do
  // helper recarrega a página sozinho quando o SW novo ativa, sem olhar a tela.
  navigator.serviceWorker
    .register('/sw.js', { scope: '/', type: 'classic' })
    .then((registration) => bindUpdateChecks(registration))
    .catch(() => {
      // Sem SW (navegador sem suporte, modo privado): o app segue sem PWA offline.
    });
}
