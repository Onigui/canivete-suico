# Canivete Suíço 🇨🇭☀️

Um ícone que fica **sempre por cima de tudo** no Windows. Clique nele e ele abre como um sol: cada raio é uma ferramenta.

## Como usar

| Ação | O que acontece |
|---|---|
| Clique no ícone | Abre/fecha o sol de ferramentas |
| Segurar e arrastar o ícone | Move o ícone para qualquer lugar (a posição fica salva) |
| Botão direito no ícone (ou na bandeja) | Menu: ferramentas, verificar atualizações, iniciar com o Windows, sair |
| `Esc` com o sol aberto | Fecha o sol |

### Ferramenta: Régua 📏

- Tamanho real: 1 cm na tela = 1 cm medido com régua ou trena. Padrão: 15 cm, horizontal.
- Arraste a régua segurando em qualquer parte dela. Ela fica sempre por cima de tudo.
- **Setas do teclado** movem a régua 1 pixel (com **Shift**, 10 pixels) para encostar o zero com precisão.
- ⚙️ **Engrenagem**: comprimento, unidade (cm, mm, polegadas), horizontal/vertical, cor, transparência e calibração.
- ✕ **X**: guarda a régua de volta no canivete.

### Ferramenta: Post-it 📝

- Clique no **Post-it** do sol para criar uma nota nova.
- **+** cria outra nota com o mesmo visual. **✕** guarda a nota na Central (ela não volta sozinha).
- Arraste pelo topo para mover; o canto inferior direito muda o tamanho.
- **Clique direito no texto:** correção ortográfica e formatação. Atalhos: Ctrl+B negrito, Ctrl+I itálico, Ctrl+U sublinhado, Ctrl+Shift+X riscado, Ctrl+Shift+H marca-texto, Ctrl+Shift+L lista.
- **📌 Fixar:** clique no alfinete e depois na janela desejada. A nota aparece enquanto aquela janela estiver aberta e à frente, acompanha a janela e some quando ela é minimizada, fechada ou coberta por outra. Nas configurações há três formas:
  - **Qualquer janela do programa** (padrão);
  - **Pelo nome da janela** (título contém um texto);
  - **Pelo endereço da aba:** `youtube.com` = qualquer página do site; endereço completo = só aquela página. Em pastas, pelo caminho.
- **⏰ Lembrete:** a nota fica guardada e pula na tela no horário marcado (uma vez, todo dia ou dias úteis).
- **Central de notas** (botão de quadradinhos na nota ou menu do ícone): abas Na tela, Guardadas e Lixeira, busca, backups, exportar e importar.
- **Segurança:** as notas ficam em `notas.json` na pasta de dados do programa, gravadas de forma atômica, com backup diário dos últimos 30 dias. Excluir manda para a Lixeira (30 dias).

### Ferramenta: Sentinela de tela 👁

- Clique na **Sentinela** do sol: a tela escurece. **Arraste** sobre a área que quer vigiar, ou **clique numa janela** para vigiar ela inteira (Esc cancela).
- Enquanto vigia, a moldura fica amarela. Quando acontece o que você pediu, a moldura fica vermelha, toca um som e aparece uma notificação.
- **Quando avisar:** quando a área **mudar** (mensagem, botão, preço, fila) ou quando ela **parar de mudar** (barra de progresso, renderização, download).
- **Em sites (Sentinela de página):** ao marcar uma área num navegador, a Sentinela abre a página numa janela dela para você marcar a área (e fazer login, se precisar). Depois vigia num navegador interno invisível: funciona com a aba em segundo plano, fechada ou com o navegador minimizado. Na tela fica só uma etiqueta; o 👁 mostra a página de novo. Dá para recarregar a página a cada X minutos.
- **Em outros programas:** a área acompanha a janela e continua vigiando mesmo com outra janela por cima. Como o Windows não desenha janelas minimizadas, ao minimizar a Sentinela coloca a janela atrás das outras e continua vigiando (opção que pode ser desligada). Avisa se a janela for fechada.
- Arraste pela etiqueta para mover a área. **❚❚** pausa, **▶** volta a vigiar com uma nova referência, **⚙️** abre as opções (nome, sensibilidade, intervalo, som, notificação, o que fazer depois de avisar, marcar outra área).
- Deixe o mouse fora da área: a seta aparece na captura, então a Sentinela espera o mouse sair para comparar.

### Ferramenta: Tradutor no lugar 🌐

- Clique no **Tradutor** do sol ou aperte **Ctrl+Alt+T** de qualquer lugar. Arraste sobre o texto (ou clique numa janela para traduzir ela inteira).
- A tradução aparece **por cima do texto original**, no mesmo lugar e com o mesmo fundo. Funciona em imagens, PDFs travados, vídeos, jogos e qualquer programa.
- Etiqueta: **Original** (ver o texto de antes), **Copiar**, **↻** (traduzir de novo), **⚙️**, **✕** (ou Esc).
- ⚙️: traduzir para (português, inglês, espanhol, francês, alemão, italiano), idioma do texto (ou detectar sozinho), mostrar no lugar ou num cartão, copiar automaticamente e ligar/desligar o atalho.
- A leitura do texto (OCR) é feita no computador, sem internet, com o Tesseract. Só o texto lido é enviado para traduzir (Google Tradutor, com MyMemory de reserva).

### Ferramenta: Calculadora de rascunho 🧮

- Um bloco onde **cada linha faz a conta sozinha**; o resultado aparece à direita (clique para copiar).
- Palavras são rótulos: `aluguel 1.200 + luz 180 + internet 99,90` → 1.479,9.
- Números brasileiros (`1.200,50`), `R$`, porcentagem (`R$ 350 - 15%`, `15% de 200`), `2 mil`.
- Horas: `8h30 até 17h45` → 9h15; `9h15 * 22` → 203h30. Datas: `hoje + 45 dias`, `25/12 - hoje` → dias.
- Parcelas: `R$ 1.200 em 10x` ou `R$ 1.200 em 10x 2% a.m.` (com juros).
- `salario = 3.500` guarda um valor; `total`, `média` e `anterior` usam as linhas de cima; `# Título` ou linha vazia separam os blocos.
- Várias folhas (menu no topo), salvas sozinhas em `calculos.json`. ⚙️: tema escuro/claro/papel, letra, casas decimais, transparência, exemplos.

### Ferramenta: Prateleira 🗄

- Um lugar para **soltar coisas enquanto você navega até o destino**: arquivos, pastas, fotos (inclusive arrastadas do navegador), textos e links. Ctrl+V também cola (arquivos copiados, prints e textos).
- Também dá para **soltar direto no ícone do canivete**: ele acende, guarda e a prateleira aparece ao lado, sem roubar o foco.
- Depois, **arraste da prateleira para o destino** (outra pasta, e-mail, WhatsApp, site). Ctrl/Shift+clique escolhe vários; **Tudo** leva todos os arquivos de uma vez.
- Duplo clique abre; botões para mostrar na pasta, copiar e tirar. Os arquivos originais nunca são apagados (a prateleira guarda só o caminho).
- Os itens ficam salvos em `prateleira.json` e voltam ao abrir. ⚙️: manter ou tirar o item depois de arrastar, ligar/desligar o soltar no ícone, onde abrir, tema e transparência.

### Ferramenta: Gravador de passo a passo ⏺

- **Gravar novo guia** → contagem de 3 s → faça a tarefa normalmente. Cada clique vira um passo com o **print do instante do clique**, um marcador no lugar clicado e uma frase pronta em português (o Windows informa o nome do botão, campo, aba ou item clicado).
- Também registra clique duplo, botão direito, arrastar (com seta), Enter/Tab/Esc/F1–F12 e atalhos como Ctrl+C. O texto digitado **não** é gravado; o passo só diz "e digite o texto".
- Barrinha no topo, que não aparece nos prints: pausar/continuar (**Ctrl+Alt+G**), capturar a tela sem clicar, **Concluir**, descartar.
- No guia: textos editáveis, observações, subir/descer/tirar passos e recorte por guia (**janela**, **tela inteira** ou **zoom no clique**). Exporta **PDF** (dois passos por página A4) ou **HTML** (uma página com as imagens dentro).
- Guias salvos em `guias/` na pasta do app. ⚙️: registrar teclas ou só cliques, contagem, recorte padrão e cor do marcador.

### Ferramenta: Preenchedor de documentos 📄

- Solte modelos **.docx** com campos `{{assim}}` (também no cabeçalho e no rodapé). Eles ficam guardados na lista; marque um ou vários para preencher todos de uma vez.
- O tipo do campo vem do nome (palavras inteiras: data, CPF, CNPJ, RG, CEP, telefone, e-mail, valor, endereço, bairro, cidade, estado) e pode ser trocado clicando nele. Máscaras e validação de CPF/CNPJ enquanto digita.
- **CEP** (ViaCEP/BrasilAPI) e **CNPJ** (BrasilAPI/ReceitaWS) preenchem os campos do **mesmo grupo** (`{{contratante_cep}}` → `contratante_*`).
- **Jeitos de escrever** depois de `|`: `reais` (R$ 1.500,00 (mil e quinhentos reais)), `extenso` (valor, número ou data), `sigla` (estado), `titulo`, `maiusculo`, `minusculo`. **Partes opcionais** com `{{#parte}}…{{/parte}}`.
- **Fichas**: guarde os dados de um bloco e use em qualquer bloco depois. Histórico de valores como sugestão.
- MAIÚSCULAS por campo (botão AA), pré-visualização, nome do arquivo com `{modelo}` e `{{campos}}`, pasta de saída, abrir a pasta e/ou mandar para a Prateleira depois de gerar.
- **Pastas** de modelos (com subpastas, arrastar para mover, ☑ para marcar a pasta toda).
- **Lote**: planilha (.xlsx, .xls, .ods, .csv) → um documento por linha, com colunas ligadas aos campos pelo nome.
- **Pegar da tela**: marque na tela onde está o dado (OCR) e o campo é preenchido; no bloco, preenche de uma vez CPF, CNPJ, CEP, telefone, e-mail, datas e valores.
- **PDF**: Word, PDF ou os dois. Conversão pelo Microsoft Word (idêntica), pelo LibreOffice ou aproximada (mammoth + Chromium), nessa ordem.
- Tudo offline (docxtemplater, PizZip e mammoth dentro do app). Dados em `documentos.json` e modelos em `documentos/modelos`.

#### Como o tamanho real é garantido

1. O programa lê o **EDID** do monitor (o tamanho físico em mm gravado de fábrica) e calcula quantos pixels há em cada milímetro, já levando em conta a escala do Windows (100%, 125%, 150%...).
2. Alguns monitores informam o tamanho errado ou não informam. Por isso existe a **calibração**, feita uma vez por monitor:
   - **Cartão**: encoste um cartão de banco (85,60 mm) sobre o retângulo e ajuste com `−`/`+`.
   - **Régua real**: diga quanto mediu a marca de 10 cm e o programa corrige sozinho.
3. Com vários monitores, cada um tem sua própria calibração. A régua se ajusta sozinha ao passar de uma tela para outra.

## Atualização automática

- O app verifica novas versões **ao abrir e a cada 2 horas**. Quando há uma, ele **oferece** a atualização e mostra as novidades.
- Também dá pra verificar manualmente: botão direito → **Verificar atualizações**.
- Depois de atualizar, aparece um aviso "O que há de novo".

### Publicar uma nova versão (para o desenvolvedor)

1. Escreva as novidades no `CHANGELOG.md` numa seção com o número da nova versão (ex.: `## [0.2.0] - 2026-12-10`).
2. Rode um destes comandos:
   ```bash
   npm run release:patch   # 0.1.0 → 0.1.1 (correções)
   npm run release:minor   # 0.1.0 → 0.2.0 (ferramenta nova)
   npm run release:major   # 0.1.0 → 1.0.0
   ```
3. O comando sobe a versão, faz o commit e envia para a `main`. O GitHub Actions percebe a versão nova, compila o instalador e publica no **Releases**. Todos os apps instalados recebem o aviso.

> Dica: escreva o `CHANGELOG.md` antes de rodar o comando, porque o texto do aviso de atualização vem de lá.

## Cronograma

Veja as fases e o padrão das ferramentas em [ROADMAP.md](ROADMAP.md).

## Adicionar uma ferramenta nova

1. Crie `src/main/tools/<id>.js` exportando `open()`, `close()` e `isOpen()` (use `ruler.js` como modelo).
2. Crie a tela em `src/renderer/<id>/`.
3. Registre em `src/main/tools.js` (id, nome, ícone SVG). Ela aparece sozinha como um novo raio do sol.
4. Atualize o `CHANGELOG.md` e rode `npm run release:minor`.

## Desenvolvimento

```bash
npm install
npm start          # roda o app
npm run check      # sintaxe + testes da matemática da régua
npm run dist       # gera o instalador localmente em dist/
```

Feito com Electron, electron-builder e electron-updater (tudo gratuito).

## Aviso do Windows na instalação

O instalador não tem assinatura digital paga, então o Windows SmartScreen pode mostrar "O Windows protegeu o computador". Clique em **Mais informações → Executar assim mesmo**. Isso aparece só na primeira instalação. As atualizações são feitas pelo próprio app.
