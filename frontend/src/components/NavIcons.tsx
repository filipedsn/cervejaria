type IconProps = { className?: string; strokeWidth?: number };

export function IconWhatsApp({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20.2 11.8a8.2 8.2 0 0 1-12.1 7.1L3 20l1.2-4.8a8.2 8.2 0 1 1 16-3.4Z" />
      <path d="M8.2 7.8c.2-.5.5-.5.8-.5h.5c.2 0 .4.1.5.4l.8 1.8c.1.2.1.4-.1.6l-.6.7c-.2.2-.2.4-.1.6.6 1.1 1.5 2 2.7 2.6.2.1.4.1.6-.1l.8-1c.2-.2.4-.3.7-.2l1.7.8c.3.1.4.3.4.5 0 .4-.2 1.2-.8 1.7-.6.6-1.4.8-2.1.7-1.1-.2-2.4-.7-3.9-2-1.2-1.1-2.1-2.4-2.4-3.5-.3-1.1 0-2.1.5-2.6Z" />
    </svg>
  );
}

export function IconCalendar({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

export function IconClipboard({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <path d="M9 12h6M9 16h6" />
    </svg>
  );
}

export function IconSearch({ className = 'w-5 h-5', strokeWidth = 2 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </svg>
  );
}

export function IconPix({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m12 3.5 8.5 8.5-8.5 8.5L3.5 12z" />
    </svg>
  );
}

export function IconDinheiro({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
    </svg>
  );
}

export function IconCartao({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="M3 10h18M7 15h3" />
    </svg>
  );
}

export function IconChevronLeft({ className = 'w-5 h-5', strokeWidth = 2 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m15 5-7 7 7 7" />
    </svg>
  );
}

export function IconChevronRight({ className = 'w-5 h-5', strokeWidth = 2 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}

export function IconBarChart({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 20V10M18 20V4M6 20v-4" />
    </svg>
  );
}

/** Empresas, na administração. */
export function IconLoja({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0M9 20v-5h6v5" />
    </svg>
  );
}

export function IconSettings({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
    </svg>
  );
}

export function IconBell({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

export function IconRelogio({ className = 'w-5 h-5', strokeWidth = 2 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export function IconCadeado({ className = 'w-5 h-5', strokeWidth = 2 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/** Torneira / montagem de chope no header. */
export function IconBeerTap({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M8 4h8v3H8z" />
      <path d="M10 7v13M14 7v3" />
      <path d="M14 10h4a2 2 0 0 1 0 4h-1" />
      <path d="M7 20h6" />
    </svg>
  );
}

export function IconTv({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="5" width="18" height="13" rx="2" />
      <path d="m8 21 4-3 4 3M8 2l4 3 4-3" />
    </svg>
  );
}

export function IconEmail({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3.5 6.5 8.5 6.5 8.5-6.5" />
    </svg>
  );
}

export function IconEye({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function IconEyeOff({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </svg>
  );
}

export function IconShield({ className = 'w-4 h-4', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
    </svg>
  );
}

export function IconUsers({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

export function IconTrophy({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </svg>
  );
}

export function IconQr({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h2v2h-2zM20 14v2h-2v-2zM14 20h2v2h-2zM20 20h2v2h-2zM17 17h2v2h-2z" />
    </svg>
  );
}

export function IconPlus({ className = 'w-6 h-6', strokeWidth = 2.5 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" aria-hidden>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconTrash({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 6h18" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

export function IconPencil({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

export function IconStore({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 9.5 4.5 4h15L21 9.5" />
      <path d="M3 9.5a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 3 0" />
      <path d="M5 12v8h14v-8" />
      <path d="M10 20v-5h4v5" />
    </svg>
  );
}

export function IconCashRegister({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 10h12M6 14h4" />
      <path d="M8 6V4M16 6V4" />
    </svg>
  );
}

export function IconPackage({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 8.5 12 3 3 8.5 12 14l9-5.5Z" />
      <path d="M3 8.5V16.5L12 22l9-5.5V8.5" />
      <path d="M12 14v8" />
    </svg>
  );
}

export function IconChefHat({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 13c0-2.8 2.2-5 5-5s5 2.2 5 5" />
      <path d="M4 13h16v3a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-3Z" />
      <path d="M8 19v2M16 19v2" />
    </svg>
  );
}

export function IconCocktail({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 4h16l-8 9-8-9Z" />
      <path d="M12 13v7" />
      <path d="M8 20h8" />
      <path d="M16 4l3-2" />
    </svg>
  );
}

export function IconListMenu({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3 6h.01M3 12h.01M3 18h.01" />
    </svg>
  );
}

export function IconGrid({ className = 'w-6 h-6', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </svg>
  );
}

export type NavItem = {
  path: string;
  label: string;
  shortLabel: string;
  Icon: (props: IconProps) => ReturnType<typeof IconCalendar>;
  exact?: boolean;
  donoOnly?: boolean;
  permissionOnly?: string;
  somenteCozinha?: boolean;
  somenteBar?: boolean;
  somenteEstoque?: boolean;
  somenteAgenda?: boolean;
};

/** Navegacao do modulo cervejaria. As telas de eventos e comandas por evento sairam no TAP-219. */
export const NAV_ITEMS: NavItem[] = [
  { path: '/clientes', label: 'Clientes', shortLabel: 'Clientes', Icon: IconUsers, permissionOnly: 'clients.manage' as const },
  { path: '/configuracoes', label: 'Configurações', shortLabel: 'Config.', Icon: IconSettings, donoOnly: true as const },
];

/** Navegacao operacional do estabelecimento, adicionada por capacidade atual. */
export const NAV_ITEMS_OPERACAO: NavItem[] = [
  { path: '/operacao/comandas', label: 'Comandas', shortLabel: 'Comandas', Icon: IconClipboard, permissionOnly: 'command.read' as const },
  { path: '/operacao/catalogo', label: 'Cardápio', shortLabel: 'Cardápio', Icon: IconListMenu },
];

export function getCervejariaNavItems(contexto: {
  isDono: boolean;
  permissoesOperacao?: string[];
  operationMode: 'CAIXA' | 'EVENTO' | null;
}) {
  return NAV_ITEMS.filter(
    (item) =>
      (!('donoOnly' in item && item.donoOnly) || contexto.isDono) &&
      (!('permissionOnly' in item && item.permissionOnly) || contexto.isDono || contexto.permissoesOperacao?.includes(item.permissionOnly) === true),
  );
}

export function IconPlane({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12h20" />
      <path d="m13 12 4-8h2l-1 8" />
      <path d="m13 12 4 8h2l-1-8" />
      <path d="M7 12 4 7h2l5 5" />
    </svg>
  );
}

export function IconShoppingBag({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 8h14l1 13H4L5 8Z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

export function getOperationalModeNavItems(contexto: {
  operationMode: 'CAIXA' | 'EVENTO' | null;
  cashRegisterEnabled: boolean;
  isDono?: boolean;
  permissoesOperacao?: string[];
}) {
  const items = contexto.operationMode === 'CAIXA'
    ? NAV_ITEMS_OPERACAO
    : contexto.operationMode === 'EVENTO' ? [NAV_ITEMS_OPERACAO[1]] : [];
  return items.filter((item) => !item.permissionOnly || contexto.isDono || contexto.permissoesOperacao?.includes(item.permissionOnly) === true);
}

type OperacaoNavContext = {
  temCozinha: boolean;
  /** Ausente = Bar desligado. */
  temBar?: boolean;
  /** Ausente = Agenda ligada (compatível com tenants sem o campo). */
  temAgenda?: boolean;
  controlaEstoque: boolean;
};

/** Abas da operação, da mais usada no atendimento para a menos: no celular só as primeiras ficam na barra. */
export const CAIXA_NAV_ITEMS: NavItem[] = [
  { path: '/operacao/comandas', label: 'Comandas', shortLabel: 'Comandas', Icon: IconClipboard, permissionOnly: 'command.read' as const },
  {
    path: '/operacao/cozinha',
    label: 'Cozinha',
    shortLabel: 'Cozinha',
    Icon: IconChefHat,
    permissionOnly: 'kitchen.read' as const,
    somenteCozinha: true as const,
  },
  { path: '/operacao/catalogo', label: 'Cardápio', shortLabel: 'Cardápio', Icon: IconListMenu, permissionOnly: 'catalog.manage' as const },
  { path: '/clientes', label: 'Clientes', shortLabel: 'Clientes', Icon: IconUsers, permissionOnly: 'clients.manage' as const },
  {
    path: '/operacao/bar',
    label: 'Bar',
    shortLabel: 'Bar',
    Icon: IconCocktail,
    permissionOnly: 'bar.read' as const,
    somenteBar: true as const,
  },
  {
    path: '/operacao/estoque',
    label: 'Estoque',
    shortLabel: 'Estoque',
    Icon: IconPackage,
    permissionOnly: 'inventory.read' as const,
    somenteEstoque: true as const,
  },
  {
    path: '/operacao/dashboard',
    label: 'Quadro',
    shortLabel: 'Quadro',
    Icon: IconBarChart,
    permissionOnly: 'dashboard.read' as const,
  },
  {
    path: '/operacao/agenda',
    label: 'Agenda',
    shortLabel: 'Agenda',
    Icon: IconCalendar,
    permissionOnly: 'agenda.manage' as const,
    somenteAgenda: true as const,
  },
  {
    path: '/operacao/configuracoes',
    label: 'Configurações',
    shortLabel: 'Config.',
    Icon: IconSettings,
    donoOnly: true as const,
  },
];

const MAXIMO_NA_BARRA = 5;

/** No celular cabem até 5: todos, ou os 4 primeiros e o botão "Mais" com o restante. */
export function dividirMenu(itens: NavItem[]): { principais: NavItem[]; demais: NavItem[] } {
  if (itens.length <= MAXIMO_NA_BARRA) return { principais: itens, demais: [] };
  return { principais: itens.slice(0, MAXIMO_NA_BARRA - 1), demais: itens.slice(MAXIMO_NA_BARRA - 1) };
}

/** O caixa fica dentro de Comandas; a aba própria é só para quem opera o caixa e não vê comandas. */
const CAIXA_SEM_COMANDAS_NAV_ITEM: NavItem = { path: '/operacao/caixa', label: 'Caixa', shortLabel: 'Caixa', Icon: IconCashRegister };

type OperacaoNavFilterContext = OperacaoNavContext & { isDono: boolean; permissoesOperacao?: string[]; operationMode?: 'CAIXA' | 'EVENTO' | null };

export function getOperacaoNavItems(contexto: OperacaoNavFilterContext) {
  const pode = (permissao: string) => contexto.isDono || contexto.permissoesOperacao?.includes(permissao) === true;
  const soCaixa = !pode('command.read') && (pode('cash.open') || pode('cash.values.read'));
  const items = CAIXA_NAV_ITEMS.filter(
    (item) =>
      (!('donoOnly' in item && item.donoOnly) || contexto.isDono) &&
      (!('permissionOnly' in item && item.permissionOnly) || pode(item.permissionOnly)) &&
      (!('somenteCozinha' in item && item.somenteCozinha) || contexto.temCozinha) &&
      (!('somenteBar' in item && item.somenteBar) || contexto.temBar === true) &&
      (!('somenteEstoque' in item && item.somenteEstoque) || contexto.controlaEstoque) &&
      (!('somenteAgenda' in item && item.somenteAgenda) || contexto.temAgenda !== false),
  );
  return soCaixa ? [CAIXA_SEM_COMANDAS_NAV_ITEM, ...items] : items;
}

export function getComplementaryNavItems(contexto: OperacaoNavContext & { isDono: boolean; permissoesOperacao?: string[] }) {
  return CAIXA_NAV_ITEMS.filter((item) =>
    ((!item.permissionOnly || contexto.isDono || contexto.permissoesOperacao?.includes(item.permissionOnly) === true) &&
      ((item.somenteCozinha && contexto.temCozinha) || (item.somenteBar && contexto.temBar === true) || (item.somenteEstoque && contexto.controlaEstoque))),
  );
}

export function isOperacaoNavActive(path: string, current: string, exact?: boolean) {
  if (path === '/operacao/comandas') return current.startsWith('/operacao/comandas');
  if (path === '/operacao/dashboard') return current === path || current.startsWith('/operacao/turnos/');
  if (path === '/operacao/configuracoes') {
    return current.startsWith('/operacao/configuracoes') || current === '/operacao/equipe';
  }
  if (exact) return current === path;
  return current.startsWith(path);
}

/** Porta com seta: sair da TV e voltar à tela normal. */
export function IconSair({ className = 'w-6 h-6', strokeWidth = 2 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3M16 17l5-5-5-5M21 12H9" />
    </svg>
  );
}

export function IconTelaCheia({ className = 'w-6 h-6', strokeWidth = 2, ativa = false }: IconProps & { ativa?: boolean }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" aria-hidden>
      <path d={ativa
        ? 'M9 3H5a2 2 0 0 0-2 2v4M15 3h4a2 2 0 0 1 2 2v4M9 21H5a2 2 0 0 1-2-2v-4M15 21h4a2 2 0 0 0 2-2v-4'
        : 'M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4'} />
    </svg>
  );
}

/** Ligar e desligar: o mesmo desenho para ativar e desativar. */
export function IconPower({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3v9" />
      <path d="M17.7 6.8a8 8 0 1 1-11.4 0" />
    </svg>
  );
}

/** Lista com um "+": opcionais de um produto. */
export function IconListPlus({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 6h13M3 12h8M3 18h8" />
      <path d="M18 11v8M14 15h8" />
    </svg>
  );
}

/** Camadas: composição de um combo. */
export function IconLayers({ className = 'w-5 h-5', strokeWidth = 1.75 }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 13 9 5 9-5" />
    </svg>
  );
}
