# Catálogo de regras

Cada achado apresenta código, classificação, evidência, componente e ação possível. A prioridade visual preserva a distinção entre severidade operacional e classificação. A ausência de achados indica apenas que as regras executadas não encontraram ocorrências no modelo declarado.

| Regra | Evidência avaliada |
| --- | --- |
| `reference.duplicate`, `reference.missing`, `connection.self` | IDs repetidos, extremidades ausentes e autorreferência em uma conexão. |
| `reference.zone`, `hosting.invalid` | Zona inexistente ou incompatível, ciclo ou pai inválido na cadeia de hospedagem. |
| `hosting.unknown` | Carga planejada sem raiz física associada. |
| `resource.negative`, `resource.limit` | Valor negativo ou solicitação acima do limite explícito do componente. |
| `capacity.*`, `margin.*`, `data.*` | Excesso conhecido, margem operacional abaixo do objetivo e capacidade, reserva ou demanda incompletas. |
| `database.public`, `database.exposure-unknown` | Exposição pública declarada do banco ou exposição sem declaração. |
| `database.backup` | Estratégia de backup do banco ausente. Uma relação de backup descreve destino, e a estratégia documenta a recuperação. |
| `ports.conflict`, `ports.host-unknown` | Sobreposição de portas no mesmo escopo declarado de host ou VM e portas sem escopo conhecido. |
| `security.admin-public`, `security.external` | Serviço administrativo declarado público e dependência externa no inventário. |
| `security.cross-zone-*` | Comunicação ou fluxo de dados entre zonas distintas com TLS ausente ou desconhecido. |
| `availability.single`, `availability.shared-host`, `availability.central-dependency` | Componente crítico marcado, cargas compartilhando hospedeiro físico e dependentes operacionais compartilhando destino. |
| `availability.replication-shared-host` | Réplicas conhecidas compartilhando host físico. |
| `cost.included-without-host` | Item declarado como incluso, mas sem vínculo de hospedagem. O item permanece na soma. |

As categorias do Inspetor são Erro estrutural, Risco potencial, Aviso, Informação e Não avaliado. Conectividade livre sem semântica, TLS desconhecido, ausência de carga observada e dependências alternativas limitam as inferências. A V2 analisa efeitos diretos e domínios físicos conhecidos. A existência de um backup ou de uma réplica no modelo não fornece SLA, RTO ou RPO.

Consulte o [modelo arquitetural](modelo.md), [capacidade e custos](capacidade-custos.md) e [segurança e privacidade](seguranca-privacidade.md).
