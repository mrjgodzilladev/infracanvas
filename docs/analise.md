# Motor de análise

As regras são determinísticas. Cada achado inclui identificador, severidade, explicação, sugestão e IDs dos componentes relevantes.

| Regra | Severidade | Condição |
| --- | --- | --- |
| `capacity.cpu`, `capacity.ram`, `capacity.disk` | Erro | Reserva e demanda conhecidas já ultrapassam a capacidade ou a política de overcommit de CPU. |
| `margin.{cpu,ram,disk}` | Atenção | O saldo físico conhecido fica abaixo da margem configurada. |
| `data.{cpu,ram,disk}` | Informação | Alguma entrada necessária ao cálculo está em branco. |
| `ports.conflict` | Erro | Porta, protocolo e bind publicado se sobrepõem no mesmo host físico. |
| `ports.host-unknown` | Informação | Há uma porta publicada sem host físico resolvido. |
| `connection.self` | Erro | Conexão aponta para a própria origem. |
| `reference.missing` | Erro | Origem ou destino ausente. |
| `hosting.invalid` | Erro | Cadeia de hospedagem com ciclo, referência ausente ou tipo incompatível. |
| `hosting.unknown` | Informação | Componente com demanda declarada ou hospedagem intermediária sem host físico. |
| `database.public` | Erro | Banco com exposição explicitamente pública. |
| `database.exposure-unknown` | Informação | Exposição do banco em branco. |
| `database.backup` | Atenção | Estratégia de backup em branco. |
| `availability.single` | Atenção | Componente explicitamente marcado como dependência sem redundância. |

CPU é armazenada em millicores. RAM e disco são armazenados em MiB inteiros. O saldo é capacidade física menos a reserva do SO e a demanda planejada conhecida de folhas hospedadas, desde que todas as parcelas estejam preenchidas. Uma célula ausente produz saldo e percentual desconhecidos. Totais conhecidos parciais continuam disponíveis. O percentual divide a demanda total pela capacidade física. Overcommit altera apenas o limiar da regra de erro de CPU.

Containers com filhos são tratados como envelopes. Sua demanda declarada fica fora da soma para evitar dupla contagem. Declare componentes filhos para representar a demanda do próprio runtime quando necessário. Os limites são campos declarativos separados. Grupos são puramente visuais.

As portas do inspetor são publicações no host. Bind aceita IPv4, IPv6 ou `*`. Wildcards `0.0.0.0` e `::` cobrem a própria família e `*` cobre ambas. Endereços IPv4 mapeados em IPv6 são normalizados. Portas internas de processos podem ser documentadas na descrição ou no rótulo de conexão. Conexões de rede podem formar ciclos.

Custos são valores mensais digitados pelo usuário, armazenados como valor × 100 e consolidados por moeda. Uma entrada explícita de zero é válida. Códigos de moeda têm três letras. O motor não realiza conversão.
