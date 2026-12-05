# Capacidade e custos

## Planejamento por host

A unidade canônica de CPU é mCPU, com 1.000 mCPU por vCPU. RAM e disco usam MiB inteiros. A conversão no inspetor usa 1 GB = 10⁹ bytes, 1 GiB = 2³⁰ bytes, 1 MB = 10⁶ bytes e 1 MiB = 2²⁰ bytes. O resultado é arredondado ao MiB mais próximo.

- Capacidade planejável = máximo de zero entre capacidade física menos reserva fixa, multiplicado por (1 − reserva operacional).
- Margem planejável = capacidade planejável menos alocação conhecida, quando a demanda estiver completa.
- CPU usa um limite de alocação igual à capacidade física multiplicada pelo overcommit configurado, com reserva fixa incluída na demanda. A margem planejável permanece expressa em relação à capacidade física.
- Uma VM tem capacidade interna e alocação física. Sua demanda explícita, ou sua capacidade declarada quando a demanda está ausente, consome capacidade no hospedeiro. As cargas internas consomem o orçamento da VM. Containers com filhos representam envelopes e as folhas contribuem para o cálculo. Consolidação soma apenas hosts físicos.
- Campos ausentes continuam desconhecidos. Uma demanda parcial conhecida pode indicar excesso mesmo quando o saldo exato ainda é indeterminado. A soma consolidada não substitui os achados e resultados de cada host.

No cenário Horizonte, a VPS tem 4 vCPU, 12 GiB, reserva fixa de 0 MiB e reserva operacional de 20%. Proxy, frontend, backend e banco somam 7,5 GiB. O cenário resulta em 9,6 GiB planejáveis e 2,1 GiB de margem. A alocação representa intenção de planejamento. Uso real e capacidade de tráfego exigem medição e modelo de carga.

## Estimativas

O valor informado de cada componente é um inteiro de centésimos da moeda ISO indicada. Quantidade de 1 a 100, custo multiplicado de até 10¹² centésimos por componente. Custos avulsos entram no total inicial. A anualização multiplica itens mensais por 12 e soma itens anuais na moeda original. A média mensal divide o total anual por 12 e arredonda ao centésimo mais próximo, com empate para cima. Itens marcados como incluídos e associados a um hospedeiro são excluídos da soma. Valores adicionais podem ser registrados em componentes de serviço ou anotação.

As moedas permanecem separadas. A precisão da interface usa dois decimais para todo código de moeda aceito. Data e observações são contexto fornecido pelo usuário. Horizonte confirma R$ 89,99 recorrentes por mês e R$ 1.079,88 por ano. O resultado é uma estimativa declarada.
