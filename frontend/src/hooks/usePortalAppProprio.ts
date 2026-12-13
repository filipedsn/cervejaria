import { useEffect } from 'react';
import { APP_NAME } from '../lib/brand';

/** O build gera mais de um link de manifest; o navegador usa o primeiro, então todos mudam juntos. */
function usarManifest(href: string) {
  document.querySelectorAll('link[rel="manifest"]').forEach((link) => link.setAttribute('href', href));
}

/** Nome que o iPhone sugere para o ícone. */
function usarNomeNoIphone(nome: string) {
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', nome);
}

/**
 * Portal instalado na tela inicial é um app separado do app da equipe, cujo ícone abre "/".
 * portal.webmanifest não tem start_url de propósito: o navegador usa o endereço desta página,
 * e o ícone volta ao mesmo ponto de venda.
 */
export function usePortalAppProprio(nomeDoBar?: string) {
  useEffect(() => {
    usarManifest('/portal.webmanifest');
    return () => usarManifest('/manifest.webmanifest');
  }, []);

  useEffect(() => {
    if (!nomeDoBar) return;
    usarNomeNoIphone(nomeDoBar);
    return () => usarNomeNoIphone(APP_NAME);
  }, [nomeDoBar]);
}
