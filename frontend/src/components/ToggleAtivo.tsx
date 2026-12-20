function ToggleAtivo({
  ativo,
  loading,
  onToggle,
  labelAtivo = 'Desativar',
  labelInativo = 'Ativar',
}: {
  ativo: boolean;
  loading?: boolean;
  onToggle: () => void;
  labelAtivo?: string;
  labelInativo?: string;
}) {
  const label = ativo ? labelAtivo : labelInativo;

  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={loading}
      className="interruptor"
      title={label}
      aria-label={label}
      aria-pressed={ativo}
    >
      <span className="interruptor-botao" />
    </button>
  );
}

export { ToggleAtivo };
