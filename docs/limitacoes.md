# Limitações

- O InfraCanvas usa dados declarados. Ele não substitui auditorias, testes de carga ou medições reais. A exposição, o backup e a redundância exigem confirmação humana.
- A detecção de portas descreve um modelo estático de publicação. Opções de socket, namespaces, DNAT e regras efetivas do sistema podem produzir comportamentos diferentes.
- A análise e as imagens usam a geometria declarada. A resolução PNG é limitada a 4096 pixels no maior eixo e diagramas muito esparsos podem ficar pouco legíveis.
- Projetos aceitam até 300 componentes, 1200 conexões, 64 portas publicadas por componente e 2 MB por importação. SVG e PNG são enquadrados pelo conteúdo.
- Alterações recentes entram no IndexedDB após o debounce. Fechar o navegador abruptamente pode interromper uma transação. Falhas de armazenamento aparecem na barra superior. O JSON preserva a cópia em memória.
- Revisões transacionais detectam alterações entre abas. Ao encontrar conflito, exporte ou duplique seu trabalho e recarregue a versão persistida. Registros ilegíveis permanecem no banco e podem ser exportados no menu de projetos.
- O schema atual é 1. A migração de 0 preenche configurações padrão e marca as reservas recém-introduzidas como desconhecidas.
- O aplicativo estático precisa que seus arquivos sejam carregados. Projetos e operações ficam no navegador. A versão atual não inclui service worker.
- Foram implementados foco visível, alternativa ao canvas, nomes acessíveis, diálogo modal, temas e preferência por movimento reduzido. A conformidade WCAG 2.2 AA exige avaliação manual adicional.
- A fluidez com 200 componentes precisa ser verificada em um navegador. O cálculo técnico é atualizado ao concluir a movimentação.
