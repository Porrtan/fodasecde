# FodaSeCode: manual de utilizador

O FodaSeCode é um editor de código leve para Linux e Windows. É um único programa em Go com uma janela nativa, sem Electron.

## Instalar

### Linux

Precisa de Linux de 64 bits (Ubuntu 22.04, Debian 12, Fedora 36 ou mais recente) e de 600 MB livres no disco. Corra no terminal, na pasta onde guardou o ficheiro:

```bash
bash FodaSeCode-*.run
```

Instala-se só para si. Se faltar a biblioteca que desenha a janela, o instalador mostra o comando e pergunta se o pode correr; só esse passo pede a palavra-passe do sistema.

### Windows

Precisa do Windows 10 (versão 1809) ou 11, de 64 bits, e de 700 MB livres. Abra o ficheiro `FodaSeCode-…-instalar.exe` e siga as perguntas.

- **"O Windows protegeu o seu PC":** aparece porque o programa não tem assinatura paga. Se o ficheiro veio de quem lhe costuma enviar o FodaSeCode, carregue em **Mais informações → Executar mesmo assim**.
- **WebView2:** é o componente da Microsoft que desenha a janela. O Windows 11 já o traz; se faltar, o instalador propõe abrir a página oficial.

Instala-se só para si, sem precisar de administrador.

### Nos dois sistemas

O Git, o Docker e o Claude Code são opcionais: sem eles, só não funcionam os painéis respetivos.

**Atualizações:** quando há uma versão nova, aparece um aviso com "Atualizar" e "Novidades". Nada é instalado sem carregar em "Atualizar". As definições mantêm-se. Também pode procurar nas Definições (`Ctrl+,`), ou correr um instalador mais recente por cima.

## Abrir

- **Pelo menu de aplicações** ou pelo menu Iniciar: procure "FodaSeCode".
- **Pelo terminal**, em Linux, já com um projeto:

```bash
fodasecode ~/o-meu-projeto
```

Se o comando não for encontrado, termine a sessão e volte a entrar: há sistemas que só então reconhecem a pasta `~/.local/bin`.

Sem indicar pasta, o FodaSeCode abre o último projeto usado. Os separadores que tinha abertos voltam a aparecer.

Ao fechar com ficheiros por guardar, o FodaSeCode pergunta o que fazer. Se a janela não responder, clique duas vezes seguidas no X.

Se o programa ou o computador forem abaixo, o texto por guardar não se perde: é copiado à parte um segundo depois de parar de escrever e volta a aparecer quando abrir o projeto. Um ficheiro novo (`Ctrl+N`) só passa a existir no disco quando o guarda e lhe dá um nome.

## O ecrã

| Zona | O que tem |
|---|---|
| Barra à esquerda | Projetos, Ficheiros, Procurar, Git, Docker, Sites, Telemóvel, Node e scripts, Temas; em baixo, Terminal, Claude Code e Definições |
| Centro | Separadores. O botão das duas colunas divide o ecrã |
| Rodapé | Projeto, ramo do git, ícones das frameworks, versões de Node e npm, erros de português e RAM total do FodaSeCode |

Um clique num ficheiro abre-o provisoriamente (nome em itálico). Um duplo clique no separador fixa-o.

**Ficheiros:** o campo no topo da lista procura pelo nome. A lista abre as pastas sozinha e mostra o ficheiro que está a editar; desliga-se em "Seguir o ficheiro aberto", nas Definições.

**Ordem dos menus:** arraste os ícones da barra à esquerda. Com o botão direito também os move, ou repõe a ordem original. O ícone com fundo colorido é o painel aberto ao lado; um ponto pequeno indica o que está aberto noutro sítio (Docker, sites, terminal, Claude).

## Projetos

O primeiro ícone da barra à esquerda abre a lista. Cada projeto mostra o nome que lhe deu e o **ramo** em que está.

- **Trocar:** um clique abre o projeto nesta janela. `Ctrl`+clique, ou o ícone da janela, abre-o numa **nova janela**. `Ctrl+Alt+P`, ou o nome do projeto no rodapé, abre a lista em qualquer altura.
- **Guardar o atual:** o botão "Guardar" aparece no topo quando o projeto aberto ainda não está na lista. O `+` guarda outra pasta.
- **Editar:** o lápis muda o nome, a pasta, o Docker e a pergunta do backend. "Retirar da lista", no menu `…`, não apaga nada do disco.

**Docker ao abrir:** se o projeto tiver um ficheiro compose, na pasta ou em `docker/`, o FodaSeCode pergunta se os quer ligar. "Ligar sempre" e "Nunca perguntar" ficam guardados para esse projeto. Se os contentores ainda não existirem, são criados, e vê o progresso no terminal. Pergunta também antes de:

- parar um contentor de outro projeto que esteja a usar a mesma porta;
- criar contentores cujo nome substituiria os de outro projeto.

Mudar de projeto ou fechar a janela não desliga os contentores. Para isso, use o separador Docker.

**Backend:** ao abrir um frontend (Angular, Vue, React…), pode escolher um ou mais backends e abri-los noutra janela, ou só ligar o Docker deles. A escolha fica marcada para a próxima vez. Se o backend já estiver aberto, não há pergunta.

Para mudar o que acontece em todos os projetos, use as Definições (`Ctrl+,`).

## Editar código

**Ir para o sítio certo com `Ctrl`+clique:**

- **Funções, classes e variáveis:** abre a definição. Se já estiver na definição, mostra onde é usada. `F12` faz o mesmo na posição do cursor.
- **Caminhos de ficheiros:** abre o ficheiro, na linha indicada se houver (`ficheiro.ts:12`). Funciona no código, no terminal e nos caminhos que o Claude escreve. Em PHP, `view('pages.curso')` abre a view.
- **Templates de Angular:** um método abre o `.ts` do componente e `<app-lista>` abre o componente.
- `Alt+←` volta ao sítio anterior e `Alt+→` avança. Para vários cursores, use `Alt`+clique.

Em TypeScript, JavaScript, Vue, PHP e Python a definição é exata. Nas outras linguagens é procurada pelo nome; se houver várias, escolhe da lista.

**Erros:** aparecem sublinhados enquanto escreve e contados no rodapé. Clique no número, ou `F8`, para ir ao próximo. TypeScript, JavaScript, Vue, PHP e Python têm verificação completa. JSON, YAML, HTML e XML têm só a sintaxe; em CSS, SCSS e LESS só se verificam os pares de chavetas.

**Chavetas:** cada nível tem a sua cor. O par onde está o cursor fica em destaque e uma linha vertical liga quem abre a quem fecha. Nos blocos compridos, ao lado do fecho aparece a linha que o abriu; clique nela para lá ir.

**Procurar no ficheiro:** `Ctrl+F` procura e `Ctrl+H` substitui. `Enter` avança e `Shift+Enter` recua. Os botões `Aa`, `ab` e `.*` ligam maiúsculas, palavra inteira e expressões regulares.

**Formatar:** `Shift+Alt+F` arruma o ficheiro com o Prettier (JavaScript, TypeScript, Vue, HTML, CSS, JSON, YAML, Markdown e PHP), respeitando as regras do projeto se as houver. Go, Rust e Python usam o formatador da linguagem, se estiver instalado. Nas Definições pode ligar "Formatar ao guardar", que vem desligado.

**Ler Markdown:** num ficheiro `.md`, o ícone do livro no topo, ou `Ctrl+Shift+V`, abre-o formatado ao lado e acompanha o que escreve. As imagens da Internet aparecem como um botão que as abre no navegador: carregá-las sozinho diria ao outro sítio que abriu o texto.

**Codificação:** a barra de baixo mostra a do ficheiro. Além de UTF-8, abre e grava UTF-16 (o que o PowerShell do Windows cria com `>`) e Windows-1252, sem a mudar.

**Minimapa:** à direita. Clique ou arraste para andar no ficheiro. Mostra também as alterações do git e os erros.

**Git blame:** ao fim da linha atual aparece quem a escreveu, há quanto tempo e em que commit. Passe o rato por cima, ou `Ctrl+Alt+B`, para ver a mensagem completa, o que mudou, o histórico e a ligação para o GitLab ou GitHub. "Explicar" põe a pergunta no Claude sem a enviar. Por cima das classes há um resumo dos autores.

O minimapa, o blame e o resumo dos autores desligam-se nas Definições (`Ctrl+,`).

## Atalhos

| Atalho | Ação |
|---|---|
| `Ctrl+E` | Abrir ficheiro pelo nome |
| `Ctrl+Alt+P` | Mudar de projeto |
| `Ctrl+O` / `Ctrl+N` | Abrir pasta / novo ficheiro |
| `Ctrl+S` / `Ctrl+Alt+S` | Guardar / guardar tudo |
| `Shift+Alt+F` / `Ctrl+Shift+V` | Formatar / ler Markdown |
| `Ctrl+W` / `Ctrl+Tab` | Fechar / mudar de separador |
| `Ctrl+Shift+P` | Todos os comandos |
| `Ctrl+P` | Conversas do Claude (igual ao seu VS Code) |
| `Ctrl+Shift+A` | Claude Code |
| `Ctrl+Shift+E` / `Ctrl+Shift+F` | Ficheiros / procurar no projeto |
| `Ctrl+Shift+G` / `Ctrl+Alt+G` | Git / gráfico de commits |
| `Ctrl+Shift+D` | Docker |
| `Ctrl+Shift+L` / `Ctrl+Shift+M` | Sites locais / telemóvel |
| `Ctrl+J` / `Ctrl+Alt+J` | Terminal / novo terminal |
| `Ctrl+Alt+T` | Mudar de tema |
| `Ctrl+B` / `Ctrl+,` | Barra lateral / definições |
| `Ctrl` com `+`, `-`, `0` | Tamanho da letra |

No editor: `Ctrl+F` procurar, `Ctrl+G` ir para a linha, `Ctrl+D` selecionar a ocorrência seguinte, `Ctrl+/` comentar, `Alt+↑` e `Alt+↓` mover a linha, `F12` ir para a definição, `F8` próximo erro, `F2` mudar o nome (exceto em PHP).

No terminal: `Ctrl+Shift+C` e `Ctrl+Shift+V` copiam e colam, e `Shift+Enter` faz o mesmo que no seu VS Code. Enquanto o terminal tem o foco, atalhos como `Ctrl+E` e `Ctrl+P` vão para a shell.

## Docker

O separador mostra os contentores agrupados por projeto, com a **RAM de cada um**, o processador (100% é a máquina inteira) e o pico desde que abriu o painel. No topo está a RAM total.

- **Contentores:** ligar, parar, reiniciar, ver registos, abrir terminal, ver ficheiros, inspecionar e remover. Um clique na porta abre o site.
- **Compose:** ligar e desligar projetos inteiros.
- **Imagens, Volumes, Redes:** ver, criar e remover.
- **Sistema:** espaço em disco e limpeza. O FodaSeCode pede sempre confirmação antes de apagar.

## Sites locais e telemóvel

`Ctrl+Shift+L` lista o que está a correr em localhost, incluindo portas de contentores. Escolha um para o ver ao lado do código. Certificados HTTPS locais não dão aviso, e o site pode falar com APIs noutras portas de localhost.

**Sites com login noutro servidor** (Keycloak, Google, Microsoft…): essas páginas não deixam que as abram dentro de outra. O FodaSeCode avisa e oferece "Abrir em janela própria", que também está no botão da janela, na barra. Aí o site usa o endereço verdadeiro e o login funciona. Em Windows, essa janela é do Edge.

Em Linux, se o computador não confiar no certificado do servidor, a janela pergunta antes de continuar. Aceite só se conhecer esse servidor. A autorização acaba quando fecha a janela, e na próxima vez terá de entrar outra vez.

`Ctrl+Shift+M` mostra o site dentro de um telemóvel, com o tamanho, o toque e a identificação do aparelho. Em **Aparelhos** escolhe os modelos; o botão ao lado roda o ecrã.

> É uma simulação para aplicações web. Não executa aplicações nativas Android ou iOS (ficheiros .apk ou .ipa).

## Claude Code

`Ctrl+Shift+A` abre o painel. Usa a sua instalação e a sua conta do Claude Code, e partilha as conversas com o VS Code.

Quando o Claude quer alterar um ficheiro ou correr um comando, aparece um cartão com **Permitir** e **Recusar**. `Esc` interrompe a resposta.

## Git

`Ctrl+Shift+G` abre o painel. De cima para baixo:

1. **Cartão do ramo:** o ramo atual e o que falta enviar ou receber. Clique no nome para mudar de ramo. Por baixo tem receber, enviar, criar ramo e stash.
2. **Mensagem e commit.** `Ctrl+Enter` faz o commit. Se não preparar ficheiros com `+`, leva tudo. A seta ao lado tem "Commit e enviar", corrigir e desfazer o último commit.
3. **Alterações.** Clique num ficheiro para comparar o antes e o depois. O botão direito tem mais opções, como preparar só alguns blocos. Para as ver por pastas, use `…` > Alterações > Agrupar por pastas.
4. **Separadores Gráfico, Ramos e Stashes.** Só um está à vista de cada vez. Clique no que está aberto, ou na seta, para o fechar: a barra desce para o fundo e as alterações ficam com o espaço todo. Arraste a linha por cima dos separadores para mudar a altura.

- **Gráfico:** clique num commit para ver a mensagem e os ficheiros. O botão direito permite criar ramo, reverter, cherry-pick ou recuar. "Ramo atual" alterna com "Todos os ramos". `Ctrl+Alt+G` abre o gráfico grande.
- **Ramos:** inclui os ramos do servidor e as etiquetas, com pesquisa.
- **Stashes:** clique num para ver os ficheiros.

No gráfico, a seta para cima marca commits por enviar e a seta para baixo os que falta receber.

O menu `…` tem todas as ações por grupos: commit, alterações, receber e enviar, ramo, stash, etiquetas, remotos e worktrees. "Mostrar registo do git" lista os comandos executados.

**Mudar de ramo com alterações por guardar:** se o git recusar, escolha "Guardar em stash" ou "Levar comigo".

**Conflitos:** aparecem no topo das alterações. "Nossa" fica com a sua versão e "Deles" com a outra; também pode editar o ficheiro e marcá-lo com ✓. Num rebase é ao contrário: "Deles" são os seus commits.

## Node, npm e frameworks

O FodaSeCode lê `.nvmrc`, `package.json` e o ficheiro de bloqueio de cada projeto e escolhe a versão do nvm adequada. Terminais e scripts já abrem com essa versão, sem mexer na sua versão predefinida.

O painel **Node e scripts** mostra as frameworks detetadas, os scripts e os avisos. Se faltar uma versão do Node, propõe instalá-la com o nvm.

## Corretor de português

Verifica mensagens no código, textos de HTML e Vue e mensagens de commit. Ignora nomes de variáveis e frases em inglês.

- **Sublinhado azul:** erro ortográfico.
- **Sublinhado amarelo:** forma brasileira ("usuário", "salvar", "está carregando").

Clique na palavra para ver sugestões ou juntá-la ao dicionário. Nas definições pode incluir também os comentários.

**Português do Brasil:** nas Definições, em **Português do corretor**, escolha Brasil. As formas brasileiras deixam de ser assinaladas. Se o seu sistema estiver em português do Brasil, já começa assim.

## Temas

`Ctrl+Alt+T` muda de tema e mostra o resultado enquanto escolhe. No painel **Temas e extensões**:

- **Instalados:** os seus temas, incluindo os que trouxer do VS Code.
- **Mais temas:** procura e instala a partir do Open VSX.
- **VS Code:** o estado de cada extensão que tem no VS Code.
- O botão do topo instala um ficheiro `.vsix`. O leitor de PDF só é aceite se for igual ao publicado no Open VSX, por isso precisa de Internet nesse momento.

## As suas extensões do VS Code

O FodaSeCode lê temas, ícones e imagens das extensões, mas **não executa o código delas**. O que faziam foi refeito de raiz ou substituído.

| Extensão | No FodaSeCode |
|---|---|
| Claude Code | Painel próprio, com as mesmas conversas |
| Docker e Container Tools | Separador Docker |
| dPlanets, Duotone, Material Icon Theme | Os originais |
| Pokémon, gato a aplaudir | Refeitos com as imagens originais |
| PDF | Visualizador original, em português |
| Vue (Volar) | Tipos nos scripts; poucos erros nos templates |
| GitLens (o blame) | Refeito de raiz |
| Pylance | Substituído pelo Pyright, porque a licença não permite usá-lo fora do VS Code |
| Python e ambientes | Corre ficheiros e deteta o ambiente virtual |
| Dev Containers | Só terminal e ficheiros do contentor |
| Depurador de Python | **Não existe.** Para pontos de paragem, use o VS Code |

## RAM

Medições num computador com 16 GB de RAM, com a janela aberta:

| Situação | RAM total |
|---|---|
| Projeto aberto, sem ficheiros | cerca de 280 MB |
| Ficheiro TypeScript ou JavaScript de um projeto grande | cerca de 440 MB |
| O mesmo, com 5 ficheiros abertos | cerca de 540 MB |

**TypeScript 7:** os projetos TypeScript e JavaScript usam a versão nova do TypeScript, que gasta muito menos RAM. Nos projetos com opções antigas no `tsconfig.json`, o FodaSeCode adapta-as só em memória; o ficheiro não muda. Os projetos com Vue continuam no servidor anterior, porque o Vue ainda precisa dele. Se um projeto mostrar erros que não devia, desligue "TypeScript 7" nas Definições.

**PHP:** na primeira vez que abrir um ficheiro PHP, o FodaSeCode pergunta se quer instalar o Intelephense. É descarregado do sítio oficial, porque a licença não permite incluí-lo. A versão gratuita é para uso pessoal. Gasta cerca de 270 MB enquanto houver ficheiros PHP abertos.

Para gastar menos, desligue **Sugestões inteligentes** nas definições. Passe o rato pelo valor no rodapé para ver a divisão.

**Proteção contra falta de RAM:** o FodaSeCode vigia a memória disponível no computador inteiro. Os limites dependem do tamanho dele:

| RAM do computador | Não liga nada pesado abaixo de | Desliga os servidores abaixo de | Volta a ligar acima de |
|---|---|---|---|
| 4 GB | 600 MB | 300 MB | 1 GB |
| 8 GB | 800 MB | 370 MB | 1,3 GB |
| 16 GB ou mais | 1,5 GB | 700 MB | 2,5 GB |

- **"Nada pesado"** são as sugestões inteligentes e o Docker automático. O aviso tem o botão "Ligar mesmo assim". Com a swap cheia, este limite sobe cerca de um terço.
- **Quando desliga os servidores,** os ficheiros abertos e as alterações por guardar não são afetados. Também acontece se o computador começar a prender por falta de memória.
- **Ao voltar a haver memória,** as sugestões ligam-se sozinhas. O Docker não: ligue-o no painel de projetos.

Enquanto estiver em pausa, a RAM no rodapé mostra um triângulo. Desliga-se nas Definições.

**Computadores mais fracos:** com menos de 6 GB de RAM ou só 2 processadores, a primeira abertura começa sem minimapa e sem os resumos de autores. Pode ligá-los nas Definições.

## Se algo correr mal

- **Docker não aparece:** confirme que o serviço está ligado e carregue em atualizar.
- **O Claude não responde:** corra `claude` no terminal e confirme a sessão.
- **Janela em branco, em Linux:** abra pelo terminal com `WEBKIT_DISABLE_DMABUF_RENDERER=1 fodasecode`.
- **Definições estragadas:** o FodaSeCode usa a última cópia boa (`definicoes.anterior.json`), avisa e guarda o ficheiro estragado ao lado, com a data no nome.
- **Repor as definições:** feche o FodaSeCode e apague `dados/definicoes.json` na pasta indicada a seguir.
- **Terminal em Windows:** usa o PowerShell 7, se o tiver, ou o que vem com o Windows.

## Onde fica tudo

Em Linux está tudo em `~/.local/share/fodasecode`; em Windows, em `%LOCALAPPDATA%\FodaSeCode`. O programa fica em `versoes/`, os servidores de linguagem em `ferramentas/` e as suas definições, temas e textos por guardar em `dados/`. Fora daí há só os atalhos e, em Linux, o comando `~/.local/bin/fodasecode`.

Para desinstalar em Windows, use **Definições → Aplicações**. Em Linux, corra:

```bash
~/.local/share/fodasecode/desinstalar.sh
```

Os seus projetos nunca são tocados. As definições só são apagadas se responder que sim.
