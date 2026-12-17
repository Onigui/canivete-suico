# Novidades

Cada versão publicada precisa de uma seção aqui. O texto aparece no aviso de atualização e na página de Releases.

## [0.8.5] - 2026-12-17

- **Cópia de segurança** no menu do ícone (clique direito): guarda tudo do Canivete (notas, calculadora, prateleira, guias, modelos e fichas do Preenchedor, configurações) num arquivo na pasta Documentos, e restaura quando precisar (por exemplo, num computador novo).
- Preparação para a **Microsoft Store**: o Canivete já tem a versão da loja pronta (atualizada pela própria Store).

## [0.8.4] - 2026-12-17

- Preenchedor de documentos: **pegar da tela**. O botão ao lado de cada campo deixa marcar na tela (PDF, sistema, site, foto de documento) onde está o dado; o texto é lido e vai para o campo. Se houver mais de um (dois CPFs, por exemplo), ele pergunta qual.
- "Pegar da tela" no topo de cada bloco preenche de uma vez os campos vazios com CPF, CNPJ, CEP, telefone, e-mail, datas e valores encontrados; CEP e CNPJ achados já buscam o endereço e a empresa.
- Corrige as confusões comuns da leitura (O no lugar de 0, l no lugar de 1, S no lugar de 5) e confere os dígitos de CPF e CNPJ para não pegar outro número.

## [0.8.3] - 2026-12-16

- Preenchedor de documentos: **pastas de modelos**. "+ Pasta" cria pastas e subpastas; arraste os modelos para dentro (ou solte arquivos .docx direto numa pasta); renomeie, mova e apague pastas (os modelos nunca são apagados junto). O ☑ de uma pasta marca todos os modelos dela.
- **Lote (planilha)**: um documento por linha de uma planilha Excel (.xlsx/.xls), LibreOffice (.ods) ou CSV. As colunas são ligadas aos campos pelo nome (dá para trocar); campo sem coluna usa o valor do formulário. Entende CPF/CEP que o Excel guardou como número, datas do Excel, valores em número ou em texto e CSV salvo pelo Excel em português. Prévia dos nomes, aviso de CPF/CNPJ inválidos, progresso e pasta separada "Lote" com data e hora. Funciona com Word, PDF ou os dois.

## [0.8.2] - 2026-12-16

- Preenchedor de documentos: **PDF**. No rodapé, escolha **Word**, **PDF** ou **Word + PDF**.
- Com o Microsoft Word instalado, o PDF é feito pelo próprio Word e fica idêntico ao documento. Sem Word, usa o LibreOffice (se houver). Sem nenhum dos dois, sai uma versão aproximada (texto e estrutura), com aviso.
- As configurações mostram qual conversor este computador tem.

## [0.8.1] - 2026-12-16

- Corrigido: na 0.8.0 o app não abria ("Cannot find module 'lodash'"); faltava uma peça da biblioteca de Word no instalador.
- As bibliotecas de cada ferramenta agora carregam só quando ela é usada: se algo faltar numa ferramenta, o resto do app abre normalmente.
- Antes de cada publicação, o app empacotado passa por um autoteste (todas as bibliotecas, todas as ferramentas e um .docx preenchido de verdade).

## [0.8.0] - 2026-12-16

- Nova ferramenta: **Preenchedor de documentos** 📄 (raio novo do sol). É a ferramenta de preencher .docx, agora dentro do canivete, funcionando sem internet (só a busca de CEP e CNPJ usa a internet).
- Tudo o que ela já fazia: vários modelos de uma vez, tipo automático do campo (data, CPF, CNPJ, RG, CEP, telefone, e-mail, endereço, bairro, cidade, estado), máscaras, validação de CPF/CNPJ, busca de CEP e de CNPJ, MAIÚSCULAS, pré-visualização e temas.
- Novidades: **biblioteca de modelos** (ficam guardados), **fichas** (dados de um cliente ou empresa para preencher com um clique), **grupos** (`{{contratante_cep}}` preenche só o endereço do contratante), **valores e datas por extenso** (`{{valor|reais}}`, `{{data|extenso}}`, `{{estado|sigla}}`, `{{nome|titulo}}`), **partes opcionais** (`{{#tem_fiador}}…{{/tem_fiador}}`), campos no **cabeçalho e rodapé**, MAIÚSCULAS ligáveis por campo, tipo do campo trocável, **nome do arquivo** com campos e pasta escolhida, envio para a **Prateleira** e o que foi digitado guardado ao fechar.
- Correções em relação à versão antiga: campos que o Word "quebra" por dentro agora são lidos certo; cargo, candidata, estado civil, hotel etc. não são mais confundidos com RG, data, estado e telefone; mudar um campo depois da pré-visualização agora muda o documento; dois CEPs no mesmo documento não se misturam; dá para gerar com campos vazios (com aviso); o modelo com erro explica o problema em português.

## [0.7.2] - 2026-12-16

- App mais leve: o "vigia de janelas" (que faz o Post-it fixado aparecer junto da janela certa) agora é um programinha já compilado no instalador (**canivete-vigia.exe**, 10 KB). Antes ele rodava no PowerShell e recompilava código a cada início: eram 5 processos (PowerShell, compilador csc e cvtres, 2 Conhost) e uns 90 MB; agora é 1 processo de cerca de 17 MB, que começa em menos de um décimo do tempo.

## [0.7.1] - 2026-12-15

- O nome de cada ferramenta no sol aparece **sempre inteiro**: nomes compridos quebram em duas linhas e o nome procura um lugar livre perto do botão, sem sair da tela.
- Com o ícone num canto da tela, as ferramentas passam a usar **duas voltas** quando não cabem numa só, em vez de ficarem umas por cima das outras.

## [0.7.0] - 2026-12-15

- Nova ferramenta: **Gravador de passo a passo** ⏺ (raio novo do sol). Clique em **Gravar novo guia** e faça a tarefa: cada clique e atalho vira um passo numerado com o print do momento do clique e uma frase pronta ("Clique no botão "Salvar" em Bloco de Notas").
- Barrinha discreta no topo (não aparece nos prints) com pausar (Ctrl+Alt+G), capturar a tela sem clicar, concluir e descartar.
- No guia: edite os textos, escreva observações, mude a ordem, tire passos e escolha o recorte (janela, tela inteira ou zoom no clique). Exporte em **PDF** ou **HTML**.
- O que você digita não é gravado: o guia só diz "digite o texto".

## [0.6.1] - 2026-12-10

- Corretor do Post-it agora sugere correções **em português**. O dicionário vem junto com o programa: não depende dos idiomas instalados no Windows nem de internet.

## [0.6.0] - 2026-12-09

- Nova ferramenta: **Prateleira** 🗄 (raio novo do sol). Solte arquivos, fotos, textos ou links nela enquanto navega até o destino e depois arraste de lá para onde quiser.
- Dá para **soltar direto no ícone do canivete**: ele acende, guarda e a prateleira aparece ao lado.
- Escolha vários com Ctrl/Shift+clique ou leve tudo de uma vez pelo botão **Tudo**. Ctrl+V cola arquivos copiados, prints e textos.
- Os itens ficam guardados mesmo fechando; os arquivos originais nunca são apagados.

## [0.5.1] - 2026-12-09

- O sol agora fica **completo**: as ferramentas se distribuem por igual em volta do ícone.
- Perto da borda ou num canto, as ferramentas se espalham por todo o espaço que cabe na tela (e os raios ficam mais longos se precisar), em vez de ficarem umas por cima das outras.

## [0.5.0] - 2026-12-09

- Nova ferramenta: **Calculadora de rascunho** 🧮 (raio novo do sol).
- Cada linha faz a conta sozinha e o resultado aparece à direita: `aluguel 1.200 + luz 180` → 1.380 (palavras são só rótulos).
- Entende o jeito brasileiro: **1.200,50**, **R$**, **porcentagem** (`R$ 350 - 15%`, `15% de 200`), **mil/milhões**.
- **Horas** (`8h30 até 17h45` → 9h15, `9h15 * 22`), **datas** (`hoje + 45 dias`, `25/12 - hoje`) e **parcelas** com ou sem juros (`R$ 1.200 em 10x 2% a.m.`).
- **Valores com nome** (`salario = 3.500`), **total**, **média** e **anterior**; `# Título` separa os blocos.
- Clique num resultado para copiar. Várias **folhas**, salvas sozinhas. Temas escuro, claro e papel, tamanho da letra e transparência.

## [0.4.1] - 2026-12-09

- Corrigido: a tradução (e também notas e sentinelas) passava por cima da janela de configurações alguns segundos depois de ela abrir. Agora configurações e a Central de notas ficam sempre na frente das ferramentas.

## [0.4.0] - 2026-12-09

- Nova ferramenta: **Tradutor no lugar** 🌐 (raio novo do sol, ou **Ctrl+Alt+T** de qualquer lugar).
- Arraste sobre qualquer texto da tela (imagem, PDF travado, vídeo, jogo, qualquer programa) e a tradução aparece **por cima do original, no mesmo lugar**, com a mesma cor de fundo.
- **Original** mostra o texto de antes, **Copiar** copia a tradução e **↻** traduz de novo se a tela mudou.
- Opção de mostrar toda a tradução num **cartão**, idioma de destino (português, inglês, espanhol, francês, alemão, italiano) e copiar automaticamente.
- A leitura do texto é feita no seu computador, sem internet. Só o texto lido vai para o tradutor (Google Tradutor, com o MyMemory de reserva).

## [0.3.2] - 2026-12-09

- Corrigido: a janela da Sentinela de página abria toda preta. Agora o site abre direto numa janela comum, com a barra "Marcar a área" flutuando por cima.
- Corrigido: a etiqueta da Sentinela podia aparecer vazia (sem nome e sem situação) e mostrar botões que deviam estar escondidos.
- Saídas de emergência: Esc fecha a janela da página; "Encerrar todas as Sentinelas" no menu do ícone (botão direito).

## [0.3.1] - 2026-12-08

- **Sentinela de página:** marcou uma área num site? A Sentinela abre a página no navegador interno dela, invisível, e vigia ali. Funciona com a sua aba **em segundo plano, fechada ou com o navegador minimizado**. Se o site pedir login, entre uma vez na janela da página e ele fica salvo.
- Na tela fica só uma etiqueta pequena; o 👁 mostra a página de novo (e permite marcar outra área) sem parar de vigiar.
- Opção de **recarregar a página** a cada 1, 5, 15, 30 ou 60 minutos (para sites que não se atualizam sozinhos).
- **Programas minimizados:** o Windows não desenha janelas minimizadas; agora, ao minimizar, a Sentinela coloca a janela atrás das outras e continua vigiando (dá para desligar nas opções).
- Corrigido: a Sentinela não reconhecia a janela onde a área foi marcada e por isso só funcionava com ela à vista, na frente.
- As configurações mostram como a Sentinela está capturando (página, própria janela ou tela).

## [0.3.0] - 2026-12-08

- Nova ferramenta: **Sentinela de tela** 👁 (raio novo do sol).
- Marque uma área de qualquer programa (arrastando, ou clicando numa janela para vigiar ela inteira) e ela avisa quando a área **mudar**: chegou mensagem, terminou o download, o preço mudou, a fila andou.
- Modo **"quando parar de mudar"**: avisa quando uma barra de progresso, renderização ou cópia termina.
- O aviso vem com moldura vermelha piscando, som e notificação do Windows.
- A área pode **acompanhar a janela**: move junto com ela e continua vigiando mesmo com outra janela por cima.
- Sensibilidade (alta, média, baixa), intervalo de verificação, "parar e esperar eu ver" ou "continuar vigiando" e várias Sentinelas ao mesmo tempo.

## [0.2.4] - 2026-12-08

- Marca-texto com **6 cores** (clique direito → Marca-texto). O atalho Ctrl+Shift+H usa a última cor escolhida e nunca uma cor que some na cor da nota.
- Fechar uma nota **vazia e sem nenhuma mudança** agora apaga ela de vez, em vez de encher a Central de notas vazias. Notas com algo escrito ou configurado continuam sendo guardadas.

## [0.2.3] - 2026-12-08

- **Central de notas** (botão de quadradinhos na nota ou menu do ícone): todas as notas em abas **Na tela**, **Guardadas** e **Lixeira**, com busca.
- Notas mais seguras: arquivo próprio gravado à prova de queda de energia, **backup automático diário** (30 dias), exportar e importar.
- **✕ agora guarda de verdade:** a nota vai para a Central e não volta sozinha. O raio do sol cria uma nota nova.
- **Excluir manda para a Lixeira**, com "Desfazer". A Lixeira guarda por 30 dias; apagar de vez só por lá.
- **Fixar pelo endereço da aba:** escreva `youtube.com` para aparecer em qualquer página do site, ou o endereço completo para uma página só. Nas pastas, pelo caminho da pasta.
- **Clique direito no texto:** sugestões de correção, adicionar ao dicionário e formatação (negrito, itálico, sublinhado, riscado, marca-texto, lista).
- Corrigido: nota fixada continuava por cima quando outro programa cobria a janela dela.
- Corrigido: nota piscava e pulava de lugar enquanto era arrastada.

## [0.2.2] - 2026-12-04

- Post-it: notas fixadas agora aparecem **todas ao mesmo tempo**, cada uma na sua janela, em qualquer monitor.
- A nota só some quando a janela dela é **minimizada ou fechada**, e volta quando a janela é restaurada.
- Com duas janelas do mesmo programa abertas, a nota acompanha a que está em uso.

## [0.2.1] - 2026-12-04

- Corrigido: o ícone piscava rapidamente fora do lugar (à esquerda e acima) ao abrir o sol.
- Perto da borda da tela, o sol agora abre as ferramentas em leque para o lado livre, sem mover o ícone.

## [0.2.0] - 2026-12-04

- Nova ferramenta: **Post-it** 📝 (é só clicar no raio novo do sol).
- Notas sempre por cima de tudo, com cores, tipo e tamanho da letra, transparência e tamanho da nota.
- **📌 Fixar numa janela:** a nota gruda num programa, site, arquivo ou conversa. Ela só aparece quando ele está em uso e acompanha a janela quando você a move.
- **⏰ Lembrete:** a nota fica guardada e pula na tela no horário marcado (uma vez, todo dia ou em dias úteis).
- **+** cria outra nota com o mesmo visual; **✕** guarda a nota sem apagar.
- Dicas rápidas no primeiro uso de cada ferramenta e seção "Como usar" nas configurações.

## [0.1.0] - 2026-12-03

- Primeira versão do Canivete Suíço.
- Ícone flutuante sempre por cima de tudo: clique para abrir o "sol" de ferramentas, segure e arraste para mudar de lugar, botão direito para o menu.
- Nova ferramenta: **Régua** em tamanho real (15 cm por padrão), arrastável, com ajuste de comprimento, unidade (cm, mm, polegadas), posição horizontal/vertical, cor e transparência.
- Calibração da régua por cartão de banco ou por régua real; detecção automática do tamanho físico do monitor.
- Setas do teclado movem a régua 1 pixel (Shift = 10) para encostar o zero com precisão.
- Atualização automática com aviso de novidades e opção manual.
