import type { ReactNode } from 'react';
import { BreweryBrand } from './BreweryBrand';
import { QuiverTapBrand } from './QuiverTapBrand';

export interface RankingHeaderProps {
  kicker?: string;
  title: string;
  subtitle?: string;
  badge?: string;
  breweryName?: string | null;
  breweryLogoUrl?: string | null;
  breweryLogoVersion?: string | number | Date | null;
  isLive?: boolean;
  /** Período do ranking: ao lado dos botões na TV, linha própria no celular. */
  periodos?: ReactNode;
  /** Tela cheia e sair. */
  children?: ReactNode;
}

export function RankingHeader({
  kicker,
  title,
  subtitle,
  badge,
  breweryName,
  breweryLogoUrl,
  breweryLogoVersion,
  isLive = true,
  periodos,
  children,
}: RankingHeaderProps) {
  return (
    <header className="tap-champions-header">
      <BreweryBrand name={breweryName} logoUrl={breweryLogoUrl} logoVersion={breweryLogoVersion} />

      <div className="tap-champions-titulos">
        {(kicker || isLive || badge) && (
          <div className="tap-champions-selos">
            {isLive && <span className="tap-champions-selo tap-champions-selo--vivo">AO VIVO</span>}
            {badge && <span className="tap-champions-selo">{badge}</span>}
            {kicker && <p className="max-sm:hidden">{kicker}</p>}
          </div>
        )}
        <h1 className="tap-champions-title">{title}</h1>
        {subtitle && (
          <p className="tap-champions-subtitle">
            {breweryName && <span className="max-sm:hidden">{breweryName} · </span>}
            {subtitle}
          </p>
        )}
      </div>

      {periodos}
      {children}
      <QuiverTapBrand />
    </header>
  );
}
