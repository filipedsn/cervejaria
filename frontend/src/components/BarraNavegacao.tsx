import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTheme } from '../contexts/ThemeContext';
import { dividirMenu, IconGrid, type NavItem } from './NavIcons';
import { Modal } from './Modal';
import { ThemeSegmentedControl } from './SettingsRow';

const classesDoItem = (ativo: boolean) =>
  `barra-item flex-1 flex-col items-center justify-center gap-1 min-w-0 transition-colors ${ativo ? 'text-brand-600' : 'text-ink-faint'}`;

/**
 * Menu inferior. No celular cabem até 5 itens: passando disso, ficam os 4 primeiros e "Mais".
 * Em tela larga todos cabem, então nada fica escondido.
 */
export function BarraNavegacao({ itens, estaAtivo }: { itens: NavItem[]; estaAtivo: (item: NavItem) => boolean }) {
  const [maisAberto, setMaisAberto] = useState(false);
  const { theme, setTheme } = useTheme();
  const { principais, demais } = dividirMenu(itens);
  const fecharMais = () => setMaisAberto(false);

  return (
    <>
      <nav
        aria-label="Navegação principal"
        className="app-bottom-nav safe-area-pb"
        style={{ height: 'calc(var(--bottom-nav-height) + env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-stretch justify-around w-full max-w-6xl mx-auto h-[var(--bottom-nav-height)] px-1">
          {itens.map((item) => {
            const ativo = estaAtivo(item);
            const { Icon } = item;
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-current={ativo ? 'page' : undefined}
                className={`${classesDoItem(ativo)} ${principais.includes(item) ? 'flex' : 'hidden md:flex'}`}
              >
                <span className="barra-icone"><Icon className="w-6 h-6" strokeWidth={ativo ? 2 : 1.75} /></span>
                <span className="text-[11px] font-semibold leading-none">{item.shortLabel}</span>
              </Link>
            );
          })}
          {demais.length > 0 && (
            <button
              type="button"
              aria-label="Mais telas"
              aria-haspopup="dialog"
              aria-expanded={maisAberto}
              onClick={() => setMaisAberto(true)}
              className={`${classesDoItem(demais.some(estaAtivo))} flex md:hidden`}
            >
              <span className="barra-icone"><IconGrid className="w-6 h-6" /></span>
              <span className="text-[11px] font-semibold leading-none">Mais</span>
            </button>
          )}
        </div>
      </nav>

      <Modal open={maisAberto && demais.length > 0} onClose={fecharMais} title="Mais" compact>
        <nav aria-label="Mais telas" className="grid grid-cols-3 gap-2.5">
          {demais.map((item) => {
            const ativo = estaAtivo(item);
            const { Icon } = item;
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={fecharMais}
                aria-current={ativo ? 'page' : undefined}
                // O registro de cliques usa o mesmo nome da barra.
                data-audit={item.shortLabel}
                className={`flex min-h-[4.75rem] min-w-0 flex-col items-center justify-center gap-2 rounded-2xl border text-[13px] font-semibold ${
                  ativo ? 'opcao-escolhida' : 'border-transparent bg-surface-lighter text-ink'
                }`}
              >
                <Icon className="h-6 w-6 text-brand-600" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-4 space-y-2">
          <p className="text-sm font-semibold text-ink">Aparência</p>
          <ThemeSegmentedControl value={theme} onChange={setTheme} />
        </div>
      </Modal>
    </>
  );
}
