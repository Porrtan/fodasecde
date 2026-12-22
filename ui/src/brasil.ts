// Termos do Brasil e o equivalente em português de Portugal. Só entram palavras cujo uso em PT-PT é claramente outro.
const L = `usuário:utilizador usuários:utilizadores usuária:utilizadora usuárias:utilizadoras arquivos:ficheiros
tela:ecrã telas:ecrãs celular:telemóvel celulares:telemóveis senha:palavra-passe senhas:palavras-passe
deletar:eliminar deletado:eliminado deletada:eliminada deletados:eliminados deletadas:eliminadas delete:elimine
salvar:guardar salvo:guardado salva:guardada salvos:guardados salvas:guardadas salve:guarde
cadastro:registo cadastros:registos cadastrar:registar cadastrado:registado cadastrada:registada cadastrados:registados cadastradas:registadas cadastre:registe
registro:registo registros:registos registrar:registar registrado:registado registrada:registada registrados:registados registradas:registadas registre:registe
gerenciar:gerir gerenciamento:gestão gerenciador:gestor gerenciadores:gestores gerencie:gira
acessar:aceder acesse:aceda acessado:acedido compartilhar:partilhar compartilhado:partilhado compartilhada:partilhada compartilhe:partilhe compartilhamento:partilha
time:equipa times:equipas equipe:equipa equipes:equipas ônibus:autocarro trem:comboio aeromoça:hospedeira banheiro:casa_de_banho sorvete:gelado café-da-manhã:pequeno-almoço
contato:contacto contatos:contactos contatar:contactar fato:facto fatos:factos econômico:económico econômica:económica acadêmico:académico acadêmica:académica eletrônico:eletrónico eletrônica:eletrónica eletrônicos:eletrónicos
telefônico:telefónico telefônica:telefónica número:número gênero:género gêneros:géneros anônimo:anónimo anônima:anónima sinônimo:sinónimo sinônimos:sinónimos cômodo:cómodo fenômeno:fenómeno fenômenos:fenómenos
bônus:bónus tônico:tónico patrimônio:património matrimônio:matrimónio demônio:demónio prêmio:prémio prêmios:prémios Antônio:António polêmica:polémica polêmico:polémico crônico:crónico harmônico:harmónico
recepção:receção planejamento:planeamento planejar:planear planejado:planeado planejada:planeada
financiamento:financiamento aposentadoria:reforma aposentado:reformado cartório:conservatória estoque:stock estoques:stocks
mouse:rato mouses:ratos plugar:ligar baixar:transferir baixe:transfira download:transferência
aplicativo:aplicação aplicativos:aplicações navegador:navegador printar:imprimir checar:verificar cheque:verifique checado:verificado
você:o_utilizador vocês:os_utilizadores tchau:adeus endereçamento:endereçamento logar:iniciar_sessão logado:com_sessão_iniciada logada:com_sessão_iniciada deslogar:terminar_sessão deslogado:sem_sessão conectar:ligar conectado:ligado conectada:ligada desconectar:desligar desconectado:desligado
excluir:eliminar excluído:eliminado excluída:eliminada excluídos:eliminados excluídas:eliminadas exclua:elimine exclusão:eliminação
caixinha:caixinha oficineiro:formador faxineira:empregada_de_limpeza concreto:betão quilômetro:quilómetro quilômetros:quilómetros bilhão:mil_milhões trilhão:bilião dezesseis:dezasseis dezessete:dezassete dezenove:dezanove quatorze:catorze
inscrição:inscrição xerox:fotocópia grampeador:agrafador pedágio:portagem gramado:relvado açougue:talho geladeira:frigorífico calçada:passeio terno:fato vitrine:montra mídia:média mídias:média multimídia:multimédia
funcionário:funcionário seção:secção seções:secções retornar:devolver suporte:apoio`;
export const BR = new Map<string, string>();
// Palavras ambíguas (corretas em PT-PT com outro sentido) ficam de fora para não incomodar.
const AMBIGUAS = new Set([
  'cheque',
  'concreto',
  'calçada',
  'terno',
  'excluir',
  'excluído',
  'excluída',
  'excluídos',
  'excluídas',
  'exclua',
  'exclusão',
  'excluindo',
  'retornar',
  'suporte',
  'download',
  'delete',
  'salva',
  'salvas',
  'trilhão',
  'fato',
  'fatos',
  'time',
  'times',
  'baixar',
  'baixe',
  'você',
  'vocês',
  'conectar',
  'conectado',
  'conectada',
  'aposentado',
  'arquivos',
  'cadastro',
  'cadastros',
]);
for (const p of L.split(/\s+/)) {
  const [a, b] = p.split(':');
  if (a && b && a !== b && !AMBIGUAS.has(a)) BR.set(a, b.replace(/_/g, ' '));
}
/** “está carregando” → “está a carregar”. */
export const GERUNDIO =
  /(?<![\p{L}])(estou|está|estás|estamos|estão|estava|estavam|esteja|estar)\s+(\p{L}+?)(ando|endo|indo)(?![\p{L}])/giu;
export const infinitivo = (raiz: string, t: string) => raiz + ({ ando: 'ar', endo: 'er', indo: 'ir' } as any)[t.toLowerCase()];
/** “Carregando…” sozinho é brasileiro; “carregando no botão, abre o menu” é português correto. */
export const GERUNDIO_SO = /^\s*(\p{L}+?)(ando|endo|indo)(?=(?:\s+\p{L}+){0,3}\s*(?:\.\.\.|…)\s*$)/iu;
/** “Arquivo” também existe em Portugal (o arquivo municipal); aqui só se corrige quando significa ficheiro. */
export const ARQUIVO =
  /(?:salv|guard|abr|envi|carreg|anex|selecion|escolh|baix|transfer|import|export|delet|elimin|renome)\p{L}*\s+(?:o|os|um|uns|seu|seus|este|estes|novo)?\s*(arquivos?)(?!\p{L})|(arquivos?)\s+(?:pdf|csv|xml|excel|zip|png|jpe?g)(?!\p{L})/giu;
