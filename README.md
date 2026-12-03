# InfraCanvas

Estúdio local para desenhar infraestrutura, documentar relações e revisar capacidade declarada. Crie um diagrama vazio ou comece com um dos cinco exemplos fictícios. O editor distingue conexões de rede, associações de hospedagem e grupos visuais.

## Executar

Requisitos: Node.js 22 LTS (22.12 ou superior), npm e navegador moderno. A verificação local foi feita com Node 26.13.1 e npm 12.2.3. O lockfile fixa TypeScript 5.9.3 e Vite 6.4.6.

```sh
npm ci
npm run dev
```

Abra o endereço apresentado pelo Vite. Use localhost ou HTTPS para acesso às APIs do navegador. Os projetos ficam no IndexedDB da origem atual. Dev, preview e GitHub Pages podem usar origens diferentes. Exporte JSON para transferir projetos e preservar backups antes de limpar dados do navegador.

## Fluxo de trabalho

1. Abra o seletor de projetos no topo e crie um projeto ou escolha um template.
2. Clique em um tipo na biblioteca para adicioná-lo. Também é possível arrastá-lo até o canvas.
3. Use o inspetor para preencher capacidade e reserva de um servidor. Selecione um serviço e indique hospedagem e demanda planejada.
4. Crie conexões pelo Inventário ou clique no conector inferior de um componente e depois no destino.
5. Abra um achado da análise para localizar o componente. Exporte o projeto como JSON, SVG, PNG ou Markdown.

O inventário permite operar por teclado. Use Shift/Ctrl/Cmd + clique para alternar itens da seleção e arraste a seleção em conjunto. No canvas, setas movem a seleção ou fazem panorâmica, +/− ajustam zoom e 0 enquadra. Ctrl/Cmd+Z desfaz, Ctrl/Cmd+Shift+Z refaz, Ctrl/Cmd+D duplica e Delete remove os componentes selecionados. Movimentos e edições de propriedades entram no histórico, limitado a 50 operações por projeto aberto.

## Verificação

```sh
npm run check
npm run types
npm test
npm run build
npm run preview
npm run test:e2e
npm audit --audit-level=high
```

O script E2E executa Chromium via DevTools Protocol e serve o build em loopback, sob `/infracanvas/`. Use `CHROMIUM_BIN` para escolher o executável (`CHROMIUM_PATH` também é aceito) e `CHROMIUM_NO_SANDBOX=1` somente em ambiente isolado que necessite da opção. Para capturar o exemplo inicial em 1920×1080, 1440×900, 768×1024 e 375×812:

```sh
env CHROMIUM_BIN=/usr/bin/chromium E2E_SCREENSHOTS=1 npm run test:e2e
```

As capturas ficam em `docs/screenshots/`. Defina `SCREENSHOTS_DIR` para gravá-las em outro diretório.

## Publicação estática

Execute `npm run build` e use o conteúdo de `dist/` como raiz do site. A base relativa suporta subdiretórios como `/infracanvas/`. O workflow valida alterações e prepara um artefato para publicação manual pelo GitHub Pages. O workflow de CI não faz deploy.

## Organização

- `src/domain` contém modelo, análise, planejamento e validação.
- `src/editor` monta a representação SVG compartilhada pelo canvas e pelas imagens.
- `src/persistence` implementa IndexedDB com controle de revisão.
- `src/state` mantém o histórico de operações.
- `src/templates` contém os cinco exemplos fictícios.
- `src/import-export` serializa os relatórios e rasteriza o PNG sob demanda.

A implementação usa TypeScript e SVG nativo. O registro npm ficou inacessível no ambiente de desenvolvimento e os pacotes Svelte, Svelte Flow e Playwright não estavam em cache. Os ícones SVG são específicos do projeto e os textos usam fontes do sistema. Consulte o [motor de análise](docs/analise.md), as [limitações](docs/limitacoes.md) e as [verificações da entrega](docs/verificacao.md).

Licença MIT.
