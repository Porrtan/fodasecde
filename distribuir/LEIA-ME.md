# Enviar o FodaSeCode aos amigos

Este guia é só para quem publica. O dos utilizadores é o `MANUAL.md`.

## Lançar uma versão

Use sempre um número maior do que o anterior:

```bash
./distribuir/empacotar.sh 1.0.1 "Corrige o Ctrl+clique em ficheiros PHP."
```

```bash
./distribuir/publicar.sh 1.0.1
```

O primeiro comando prepara os ficheiros; o segundo envia-os para o [repositório público dos instaladores](https://github.com/Porrtan/fodasecode-download), com a chave SSH `~/.ssh/id_ed25519_porrtan`. O ramo `main` tem a página e o manual. O ramo `versoes` tem isso e os ficheiros da última versão, e é substituído de cada vez: não guarde lá mais nada.

O endereço das atualizações está em `endereco.txt` e vai dentro do programa. O código fica no repositório privado `fodasecde`, que nunca deve ser usado aqui. Se mudar o nome do repositório dos instaladores ou o tornar privado, as instalações existentes deixam de receber versões novas.

Quem já tem o FodaSeCode vê o aviso ao abrir, ou em menos de seis horas. A quem ainda não tem, envie o instalador do sistema dele: `.run` para Linux, `.exe` para Windows. O mesmo comando prepara os dois.

## Os ficheiros

| Ficheiro | Para quê |
|---|---|
| `FodaSeCode-X.run` | Instalador completo para Linux |
| `FodaSeCode-X-instalar.exe` | Instalador completo para Windows |
| `fodasecode-X.tgz` e `fodasecode-windows-X.tgz` | O programa: é o que as atualizações descarregam |
| `ferramentas-….tgz` e `ferramentas-windows-….tgz` | Node e servidores de linguagem: só é descarregado quando muda |
| `versao.json`, `versao-windows.json` e os `.sig` | Dizem qual é a versão mais recente, com a sua assinatura |

## Avisos do Windows

O instalador não tem um certificado pago, por isso o Windows mostra "O Windows protegeu o seu PC". Avise os seus amigos: **Mais informações → Executar mesmo assim**. Alguns antivírus também podem desconfiar. Se bloquearem o ficheiro, não peça que desliguem o antivírus: confirme que o ficheiro é o seu e que o bloqueio é falso alarme.

## A chave de assinatura

Está em `~/.config/fodasecode/chave-de-assinatura`. O FodaSeCode só aceita atualizações assinadas com ela, mesmo que alguém entre na sua conta do GitHub.

- **Guarde uma cópia** num sítio seguro. Sem ela, as instalações existentes deixam de aceitar versões novas.
- **Nunca a envie a ninguém** nem a ponha no repositório.

## O que não vai no pacote

A pasta `dados/` (os seus projetos, definições e extensões) e o Intelephense, cuja licença não permite redistribuição. O script para se encontrar o caminho da sua pasta pessoal dentro do programa.
