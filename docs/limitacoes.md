# Limitações da V2

O InfraCanvas é um estúdio local de arquitetura. O editor, os cálculos e os relatórios trabalham sobre um modelo declarado. A aplicação estática pode ser hospedada em subdiretório e os dados ficam associados à origem que a serve.

- A avaliação de segurança é estática. Portas, TLS, acesso administrativo e exposição refletem o diagrama.
- As regras de confiabilidade consideram hospedagem física e dependências diretas. Localização geográfica, compartilhamento de energia, dependências alternativas e falhas transitivas exigem modelagem adicional.
- O modo de comparação usa IDs e linhagem de cópias. Projetos criados em separado podem ter componentes com nomes equivalentes e IDs diferentes.
- A movimentação de grafos densos tem custo de DOM maior que a V1, que mantinha as conexões imóveis durante o gesto. Os intervalos medidos constam nos benchmarks.
- O JSON transporta um estado confirmado por arquivo. Revisões ficam no banco local. O fluxo de recuperação de quota não foi exercitado sob pressão de disco real.
- As verificações de acessibilidade cobrem teclado, foco, texto de severidade e tamanhos de tela testados. Uma avaliação completa por tecnologia assistiva permanece em aberto.

Consulte [segurança e privacidade](seguranca-privacidade.md) para armazenamento e limites, [capacidade e custos](capacidade-custos.md) para os cálculos e [backlog V3](backlog-v3.md) para as próximas extensões.
