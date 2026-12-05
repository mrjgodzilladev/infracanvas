# Modelo arquitetural

O JSON V2 tem `schemaVersion: 2`. Cada projeto, componente e conexão usa um identificador independente do nome. Duplicar cria um projeto com outro ID e preserva a linhagem e os IDs dos elementos. Importar cria uma cópia local. O projeto inclui título, objetivo, datas, configurações e viewport.

| Relação | Declaração | Direção e cardinalidade |
| --- | --- | --- |
| Hospedagem | `host` no componente | Hóspede → hospedeiro. Até um pai, vários filhos. Servidores físicos são raízes. Container, VM e servidor podem hospedar. A validação rejeita ciclos e referências incompatíveis. |
| Zona | `zone` no componente | Componente → rede privada, até uma zona por componente. Grupo visual é um rótulo separado. |
| Comunicação | Conexão `communication` | Origem → destino. Fluxos recíprocos podem ser representados por dois arcos. |
| Dependência | Conexão `dependency` | Dependente → dependência. O motor identifica serviços com destino operacional compartilhado. |
| Replicação | Conexão `replication` | Origem → réplica. Para modelos bidirecionais, declare ambos os arcos. |
| Backup | Conexão `backup` | Origem → destino de backup. A estratégia de recuperação declarada no banco é avaliada separadamente. |
| Dados | Conexão `data` | Produtor → consumidor. |
| Legada ou livre | Conexão sem tipo | Topologia visual dirigida. Não implica hospedagem, proteção ou dependência operacional. |

Uma conexão pode declarar TLS presente, ausente ou desconhecido. Exposição e uso administrativo são declarações do componente. A migração mantém coordenadas, IDs, relações declaradas e atributos da V1. Conexões antigas continuam sem tipo inferido. Os grupos visuais antigos são preservados.

O editor e a persistência usam o projeto confirmado. Durante o arraste, um projeto derivado alimenta a renderização SVG. O gesto confirmado gera uma operação no histórico local. As revisões persistidas são operações independentes do histórico de edição.

Os cinco templates originais usam dados fictícios e mantêm as premissas de cada descrição. Os atributos já declarados passam pelo mesmo validador de importação. Os valores de capacidade e custos são exemplos de planejamento.
