# Verificação da entrega

Ambiente local: Node.js 26.13.1, npm 12.2.3, Vite 6.4.6 e TypeScript 5.9.3. A CI foi configurada para Node 22 e ainda precisa executar no GitHub.

| Verificação | Resultado |
| --- | --- |
| `npm ci --offline --no-audit --logs-max=0` | 14 pacotes instalados a partir do lockfile. O npm bloqueou o postinstall opcional do esbuild e o build passou com seu binário de plataforma instalado. |
| `npm run check` | Tipos estritos, 11 testes unitários e build aprovados. |
| Build inicial | JS 19,92 kB gzip e CSS 3,89 kB gzip, total 23,81 kB gzip. O chunk de exportação sob demanda pesa 2,21 kB gzip. |
| `npm run test:e2e` | O sandbox retornou `listen EPERM` ao iniciar HTTP em 127.0.0.1. A tentativa direta do Chromium também falhou em `Crashpad setsockopt: Operation not permitted`. |
| `npm audit --audit-level=high --fetch-retries=0 --logs-max=0` | O registro público retornou `EAI_AGAIN` de DNS. Nenhum parecer de auditoria foi obtido. |
| Screenshots 1920×1080, 1440×900, 768×1024 e 375×812 | Pendentes devido aos bloqueios de loopback e Chromium. O script E2E captura dimensões reais com `E2E_SCREENSHOTS=1` ou quando `SCREENSHOTS_DIR` está definido. |

Medição pontual em Node com 200 componentes, 10 hosts e 199 conexões, após 20 aquecimentos e com 100 amostras. Planejamento e análise levaram 0,141 ms no p50 e 0,355 ms no p95. A geração da marcação SVG levou 0,249 ms no p50 e 0,802 ms no p95. As medidas excluem renderização, entrada e pintura do navegador.

Foram consultados os guias de [Svelte](https://svelte.dev/docs/svelte/overview), [exportação do Svelte Flow](https://svelteflow.dev/examples/misc/download-image), [Vite](https://vite.dev/guide/), [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB), [Vitest](https://vitest.dev/guide/) e [Playwright](https://playwright.dev/docs/test-cli). A indisponibilidade dos pacotes fora do cache local levou à combinação Vite, TypeScript, DOM/SVG nativos, executor de testes do Node e Chromium via CDP.


## Correção do E2E no CachyOS

O teste original pressionava Enter enviando apenas `rawKeyDown` e `keyUp`. O botão nativo do Chromium ativa-se no `keypress` de Enter, gerado pelo evento CDP `char`. O teste agora navega com Tab, verifica o foco na biblioteca e envia a sequência nativa completa. Também verifica que Ctrl+Z, Ctrl+D e Delete em um campo de texto preservam o diagrama e que a escrita rejeitada de uma segunda aba não altera o valor restaurado.

Após a correção, `npm run check` passou no sandbox. O comando E2E com as novas opções foi tentado e parou antes de iniciar Chromium com `listen EPERM`. A execução completa e as capturas permanecem pendentes de uma execução em ambiente que permita loopback. O mantenedor reportou `npm ci` aprovado e zero vulnerabilidades no `npm audit` local antes da correção. As dependências permanecem iguais.
