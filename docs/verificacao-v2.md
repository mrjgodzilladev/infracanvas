# Verificação e proposta de publicação

## CachyOS

Use Node.js 22.12 ou superior, npm e Chromium instalado. Os comandos foram executados com Node.js 26.13.1 e Chromium 158.0.8127.107.

```sh
npm ci
npm run check
env CHROMIUM_BIN=/usr/bin/chromium npm run test:e2e
env CHROMIUM_BIN=/usr/bin/chromium SCREENSHOTS_DIR=docs/capturas npm run test:e2e
npm run dev
```

O teste de navegador usa HTTP local e Chromium com o sandbox do navegador ativo. `npm run check` inclui TypeScript, testes de domínio e build. As dependências já estavam instaladas neste workspace. O lockfile foi preservado. A auditoria npm permanece como etapa da CI e não foi executada nesta entrega.

## Hospedagem estática

Gere `dist/` com `npm run build` e publique seu conteúdo como raiz do site, em HTTPS. A base relativa suporta subdiretórios. `npm run preview` serve uma prévia local. O mecanismo de persistência usa a origem da página. Transfira projetos entre origens por arquivos JSON.

O workflow fixa as quatro Actions por SHAs consultados diretamente nas tags públicas, restringe a permissão a leitura de conteúdo e desativa a persistência de credenciais do checkout. O workflow compila, valida e prepara artefatos. O resultado da CI remota e a disponibilidade do sandbox no runner ainda dependem de uma execução no GitHub.

## Proposta

- Versão sugerida: `v0.2.0`.
- Nome do repositório: `infracanvas`.
- Descrição: “Estúdio local-first para modelar, dimensionar, comparar e documentar arquiteturas de infraestrutura”.
- Commit sugerido: `feat: evolve InfraCanvas into a local-first architecture studio`.
- O pacote de entrega inclui fonte, testes, documentação, capturas e build estático em `dist/`.

## Resultado local

Passaram a tipagem, 19 testes de domínio e a integração em Chromium real. O cenário Horizonte verificou valores de capacidade e custos, exposição, comparação, importação isolada e os quatro formatos de exportação. O mesmo teste verificou migração IndexedDB, restauração com revisão de recuperação e falha de escrita quando a conexão de armazenamento foi fechada. As capturas incluem desktop 1920×1080, desktop 1440×900, tablet 768×1024, celular 375×812 e o cenário integrado. Desktop, tablet e celular foram inspecionados visualmente.

Verifique o pacote com `sha256sum -c infracanvas-v0.2.0.sha256` e `unzip -t infracanvas-v0.2.0.zip`.
