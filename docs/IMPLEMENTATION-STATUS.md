# InfraCanvas V2 — estado de implementação

Branch `feature/infracanvas-v2`, criada a partir de `c4c6d941614015a7175d404a80eb451bde06d15d`. A árvore inicial estava limpa. As instruções AGENTS.md foram fornecidas na sessão.

## Onda 1 — baseline e IC-01

- V1 confirmada com 18 componentes em `src/domain/model.ts` e cinco templates em `src/templates/index.ts`. A aplicação usa TypeScript, Vite, SVG e IndexedDB, sem dependências de produção.
- `npm run check` aprovou tipagem, 11 testes e build. O fluxo Chromium original também passou usando HTTP em loopback com o sandbox do navegador ativo.
- Mesmo método do relatório V1, coluna gzip do Vite em build de produção. V1 inicial 23,81 kB (JS 19,92 e CSS 3,89), exportação sob demanda 2,21 kB e HTML 0,44 kB. Após o IC-01, inicial 23,98 kB (JS 20,09 e CSS 3,89).
- IC-01 reproduzido no Chromium antes da correção e verificado durante o movimento após a correção. Veja [relatório IC-01](ic-01.md).
- Arquivos da onda: `src/main.ts`, `tests/browser.mjs` e documentação de verificação.
- Pendências da onda: perda de captura e seleção múltipla em Chromium, validação sob carga e exportação durante preview.
- Próximo passo: ampliar o teste Chromium e implementar busca, arquivamento e revisões transacionais no workspace.

## Retomada — evidências recuperadas

| Onda | Estado na retomada | Evidência e próxima verificação |
| --- | --- | --- |
| 1 | Parcialmente implementada | IC-01 confirmado individualmente antes de soltar no Chromium, inclusive em grafos de 10, 50 e 200 nós. Falta exercitar seleção múltipla e perda efetiva de captura. |
| 2 | Implementada, aguardando validação | Workspace, alinhamento, grade configurável, zonas e VM no catálogo. Busca, arquivamento e revisões verificadas antes das últimas alterações. |
| 3 | Implementada, aguardando validação | Migração de modelo, relações, capacidade física e virtual e reserva operacional cobertas pelos testes de domínio. Falta execução integrada no editor. |
| 4 | Implementada, aguardando validação | Custos, exposição declarada, confiabilidade e comparação isolada cobertos pelos testes de domínio. Falta execução integrada no editor. |
| 5 | Parcialmente implementada | Cinco templates preservados. Identidade, documentação exportada e IndexedDB v2 implementados. Faltam captura e inspeção visual, migração em navegador e atualização da documentação. |
| 6 | Parcialmente implementada | JSONs de medição V1/V2 completos em `/tmp/infracanvas-*-browser.json` e `/tmp/infracanvas-node-bench.json`. Faltam cenário integrado, pacote e verificação final. |

A interrupção ocorreu após disparar o benchmark Chromium, que terminou em segundo plano. Os resultados incluem os seis grafos comparáveis, sem processos ativos de teste ou build. Último `npm run check` aprovado com 18 testes. A branch e o HEAD permanecem conforme a baseline.

Próxima operação: completar o teste integrado Chromium com captura perdida, cenário principal, migração real e backup em contexto isolado.

## Encerramento local

| Onda | Estado final | Alterações e verificação |
| --- | --- | --- |
| 1 | Concluída e validada | Preview incremental em `src/editor/diagram.ts` e `src/main.ts`. Chromium cobre o movimento antes de soltar, múltiplos nós, zoom, pan, perda de captura, cancelamento, undo/redo, conflitos e exportação do estado confirmado. |
| 2 | Concluída e validada | Seletor de projetos, busca, arquivamento, revisões, duplicação, alinhamento, grade e nova VM. E2E valida projetos, inventário, seleção, duplicação e reabertura. |
| 3 | Concluída e validada | Modelo v2, relações e regras em `src/domain/`. Testes de domínio exercitam unidades, envelopes, migração e desconhecidos. O cenário integrado confirma 9,6 GiB planejáveis e margem de 2,1 GiB. |
| 4 | Concluída e validada | Estimador, classificação de achados e comparação em `src/domain/` e no inspetor. E2E confirma exposição declarada, domínio compartilhado, R$ 1.079,88 anuais, dois cenários isolados e o retorno ao original. |
| 5 | Concluída e validada | Cinco templates preservados, paleta blueprint, documentação, PNG limitado e IndexedDB v2. Chromium valida migração de banco, backup isolado, erro com conexão fechada, conflito e recuperação de revisão. Capturas em quatro dimensões e no cenário integrado. |
| 6 | Concluída localmente | `npm run check` passou com 19 testes. E2E Chromium passou com sandbox ativo. Benchmarks incluem V1 e V2 em 10/20, 50/100 e 200/400. Pacote com fonte e build estático acompanhado de SHA-256. |

A operação local estática e sem dependências de produção foi mantida para reduzir superfície e facilitar hospedagem. O modelo evita assumir proteções reais e distingue demanda de capacidade física. Os limites de inventário preservam a V1, enquanto projetos novos e revisões recebem limites separados. As moedas permanecem independentes e o custo permanece declarativo. A otimização do canvas respondeu a uma regressão medida e preservou a geometria compartilhada do SVG.

Riscos residuais e verificações externas pendentes: a CI remota e a hospedagem não foram executadas, a cota real do navegador não foi saturada e ainda falta avaliação completa com tecnologia assistiva. O benchmark é experimental e o PNG maior varia por ambiente. A [lista da V3](backlog-v3.md) registra melhorias proporcionais. A próxima operação externa, se autorizada, é executar a CI no GitHub a partir da branch validada. Nenhuma alteração de publicação foi realizada nesta sessão.
