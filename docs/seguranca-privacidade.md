# Segurança, privacidade e recuperação

O perímetro de confiança é o navegador, seu perfil e a origem que hospeda os arquivos estáticos. Projetos ficam no IndexedDB. A aplicação usa fontes do sistema e processa arquivos, análises e exportações no navegador. No uso normal, os pedidos de rede carregam os arquivos estáticos da própria origem. O código mantém zero dependências de produção.

A origem e scripts executados com seus privilégios podem acessar os projetos. Armazenamento local por si só não oferece criptografia de aplicação nem sincronização entre dispositivos. Dados podem ficar inacessíveis após limpeza do perfil, navegação privada, troca de navegador ou mudança de esquema, host ou porta da origem. Exporte JSON para fazer cópias fora do navegador. Importar o JSON em outro perfil cria uma cópia editável com novo ID de projeto. Revisões são preservadas dentro do banco local e o JSON representa uma versão confirmada por arquivo.

Importações são tratadas como dados. O importador aplica o limite de arquivo antes de ler, valida tamanho de textos, profundidade, chaves perigosas, versão, tipos, números finitos, coordenadas, cardinalidade e referências. Campos suportados são reconstruídos explicitamente. O canvas e o SVG escapam texto, usam caminhos de ícones embutidos e não interpretam HTML, recursos remotos ou código do arquivo importado. A exportação PNG limita tanto a superfície SVG de origem quanto o canvas raster. Relatórios Markdown escapam a sintaxe vinda dos dados.

O IndexedDB v2 adiciona a coleção de revisões e preserva a coleção histórica de projetos. Cada alteração compara a revisão esperada e grava em transação atômica. Quando outra aba já gravou, a edição local permanece disponível para exportação ou duplicação. A restauração exige confirmação e grava uma revisão de recuperação na mesma transação. Falhas de gravação são sinalizadas no editor. Registros ilegíveis ficam disponíveis para exportação de recuperação sem exclusão automática.

## Limites

Até 300 componentes, 1.200 conexões e 2.000.000 bytes por projeto na importação. Os limites de componentes e conexões mantêm a compatibilidade V1. O alvo de benchmark é 200/400. Novos registros têm teto de 30 projetos por origem, preservando acervos legados existentes. Revisões mantêm as mais recentes, até 20 e 8.000.000 bytes por projeto. O máximo teórico para um banco novo é aproximadamente 300 MB de payload JSON, sujeito à cota efetiva e à sobrecarga do navegador. Coordenadas dos componentes ficam em ±50.000. PNG permite até 4.096 px por eixo e 8.388.608 pixels, aproximadamente 32 MiB por buffer RGBA.

A análise estática examina somente a exposição, zonas, portas, TLS e dependências declaradas. Nenhuma regra mede conectividade ou verifica proteções reais. A presença de firewall ou proxy no diagrama não comprova proteção.
