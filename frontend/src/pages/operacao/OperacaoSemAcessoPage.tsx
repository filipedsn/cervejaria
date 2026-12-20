import { AvisoDeTela } from '../../components/AvisoDeTela';

export function OperacaoSemAcessoPage() {
  return (
    <AvisoDeTela
      icone="cadeado"
      titulo="Seu usuário ainda não tem acesso à operação"
      texto="Para usar comandas, cozinha, caixa ou estoque, peça ao responsável pela empresa para liberar as permissões em Configurações › Equipe."
      testId="operacao-sem-acesso"
    />
  );
}
