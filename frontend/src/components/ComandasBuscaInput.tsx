import { IconSearch } from './NavIcons';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function ComandasBuscaInput({
  value,
  onChange,
  placeholder = 'Buscar comanda...',
}: Props) {
  return (
    <div className="relative">
      <IconSearch className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted" />
      <input
        type="search"
        className="input w-full !pl-11"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Buscar comandas"
        autoComplete="off"
        data-audit-search=""
      />
    </div>
  );
}
