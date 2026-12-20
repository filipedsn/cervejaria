export function validatePasswordPair(
  senha: string,
  confirmar: string,
  opts: { optional?: boolean; minLength?: number } = {},
): string | null {
  const minLength = opts.minLength ?? 6;

  if (opts.optional) {
    if (!senha && !confirmar) return null;
    if (senha && !confirmar) return 'Confirme a senha';
    if (!senha && confirmar) return 'Informe a senha';
  }

  if (senha.length < minLength) {
    return `Senha deve ter no mínimo ${minLength} caracteres`;
  }
  if (senha !== confirmar) {
    return 'As senhas não coincidem';
  }
  return null;
}

interface PasswordWithConfirmFieldsProps {
  senha: string;
  confirmar: string;
  onSenhaChange: (value: string) => void;
  onConfirmarChange: (value: string) => void;
  senhaLabel?: string;
  confirmLabel?: string;
  /** Quando false, senha é opcional (edição). Se preenchida, confirmação é obrigatória. */
  required?: boolean;
  minLength?: number;
  className?: string;
  /** Telas de entrar (fundo escuro fixo): classes próprias do rótulo e do campo. */
  labelClassName?: string;
  inputClassName?: string;
  senhaPlaceholder?: string;
  confirmPlaceholder?: string;
  /** Liga rótulo e campo pelo id (só onde não há outro par igual na tela). */
  idPrefix?: string;
}

export function PasswordWithConfirmFields({
  senha,
  confirmar,
  onSenhaChange,
  onConfirmarChange,
  senhaLabel = 'Senha',
  confirmLabel = 'Confirmar senha',
  required = true,
  minLength = 6,
  className = '',
  labelClassName = 'label',
  inputClassName = 'input',
  senhaPlaceholder,
  confirmPlaceholder,
  idPrefix,
}: PasswordWithConfirmFieldsProps) {
  const idSenha = idPrefix ? `${idPrefix}-senha` : undefined;
  const idConfirmar = idPrefix ? `${idPrefix}-confirmar` : undefined;
  return (
    <div className={`space-y-4 ${className}`}>
      <div>
        <label className={labelClassName} htmlFor={idSenha}>{senhaLabel}</label>
        <input
          id={idSenha}
          type="password"
          className={inputClassName}
          value={senha}
          onChange={(e) => onSenhaChange(e.target.value)}
          required={required}
          minLength={required ? minLength : undefined}
          autoComplete="new-password"
          placeholder={senhaPlaceholder ?? (required ? undefined : 'Deixe vazio para manter a senha atual')}
        />
      </div>
      <div>
        <label className={labelClassName} htmlFor={idConfirmar}>{confirmLabel}</label>
        <input
          id={idConfirmar}
          type="password"
          className={inputClassName}
          value={confirmar}
          onChange={(e) => onConfirmarChange(e.target.value)}
          required={required}
          minLength={required ? minLength : undefined}
          autoComplete="new-password"
          placeholder={confirmPlaceholder ?? (required ? undefined : 'Repita a nova senha')}
        />
      </div>
    </div>
  );
}
