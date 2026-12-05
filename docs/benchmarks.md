# Benchmarks V1/V2

Medições locais de produção em CachyOS, com Node.js 26.13.1 e Chrome headless 158.0.8127.107. A V1 foi compilada a partir de `c4c6d941614015a7175d404a80eb451bde06d15d` em diretório temporário. O navegador usou servidor HTTP local e sandbox ativo. Os grafos fictícios têm 10/20, 50/100 e 200/400 componentes/conexões.

| Build | JS/CSS inicial gzip | Total gzip com HTML | Total sem gzip | Dependências de produção |
| --- | ---: | ---: | ---: | ---: |
| V1 | 23.80 kB | 26.45 kB | 70.00 kB | 0 |
| V2 | 30.19 kB | 33.15 kB | 89.11 kB | 0 |

O Vite mostra 23,81 kB gzip de JS/CSS inicial na V1 e 30,19 kB na V2, somando suas linhas já arredondadas. A tabela soma bytes gzip dos arquivos antes de arredondar. A V2 permanece abaixo da meta de 50 kB.

| Build | Nós/arestas | Load ms | Importação ms | Validação p95 ms | Análise p95 ms | PNG ms | Arraste CDP p95 ms | Intervalo p95 ms | Tarefas longas | Heap JS MiB | Registro JSON bytes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| V1 | 10/20 | 109.7 | 9.2 | 0.107 | 0.050 | 106.8 | 33.5 | 16.8 | 0 | 1.13 | 7,762 |
| V1 | 50/100 | 80.7 | 24.2 | 0.252 | 0.082 | 109.8 | 33.7 | 16.8 | 0 | 1.96 | 37,291 |
| V1 | 200/400 | 96.0 | 56.3 | 0.647 | 0.317 | 214.1 | 33.5 | 16.8 | 0 | 2.24 | 148,430 |
| V2 | 10/20 | 204.1 | 16.1 | 0.079 | 0.033 | 405.2 | 33.5 | 16.7 | 0 | 1.97 | 7,762 |
| V2 | 50/100 | 77.5 | 25.2 | 0.274 | 0.107 | 107.7 | 33.8 | 16.7 | 0 | 1.70 | 37,291 |
| V2 | 200/400 | 72.4 | 104.4 | 0.649 | 0.474 | 319.8 | 33.9 | 16.8 | 2 | 3.71 | 148,432 |

Load é o tempo de navegação até o evento load do editor inicial. A importação começa no envio CDP do arquivo e termina após detectar as contagens atualizadas. Ela inclui o custo da sondagem e exclui a espera por gravação. PNG é o tempo até o arquivo baixado ficar disponível, com sondagem de 100 ms. O heap é a leitura aproximada de JS informada pelo Chromium, separada da memória total. O tamanho persistido é o equivalente JSON do registro IndexedDB, sem o overhead físico do banco.

Validação e análise são tempos de CPU no Node, após 20 aquecimentos e 100 amostras. Os dados brutos também registram decodificação JSON e geração de SVG. O arraste amostra 20 eventos CDP até o próximo callback de animação e inclui transporte e agendamento. Intervalos entre callbacks e tarefas longas foram observados durante o gesto. As medições de navegador são uma rodada por grafo/build e variam com o ambiente.

No grafo de 200/400, o primeiro preview V2 redesenhava o SVG e chegou a 50,1 ms de intervalo p95 e 22 tarefas longas em uma rodada. Depois de atualizar somente os nós, conexões incidentes e grupos afetados, o p95 voltou a 16,8 ms com duas tarefas longas naquele fluxo. O caminho mudou antes do pointerup em todos os grafos V2. Permaneceu parado em todos os grafos V1.

## Reprodução

Na raiz do projeto, com dependências disponíveis:

```sh
npm run build
baseline_dir=$(mktemp -d)
git archive c4c6d941614015a7175d404a80eb451bde06d15d | tar -x -C "$baseline_dir"
ln -s "$PWD/node_modules" "$baseline_dir/node_modules"
npm --prefix "$baseline_dir" run build
node --experimental-strip-types scripts/benchmark.mjs "$baseline_dir"
BENCHMARK_ONLY=1 BENCHMARK_DIST="$baseline_dir/dist" CHROMIUM_BIN=/usr/bin/chromium node --experimental-strip-types tests/browser.mjs
BENCHMARK_ONLY=1 CHROMIUM_BIN=/usr/bin/chromium node --experimental-strip-types tests/browser.mjs
```

Os tempos Chromium foram coletados após o preview incremental e o novo rasterizador. A revisão final do cálculo consolidado foi revalidada no E2E. Os tamanhos e a série Node refletem o build final.

Dados brutos em [Node](benchmarks/node.json), [Chromium V1](benchmarks/chromium-v1.json) e [Chromium V2](benchmarks/chromium-v2.json).
