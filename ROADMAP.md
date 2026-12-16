# Cronograma do Canivete Suíço

## Como trabalhamos

1. **Uma fase = uma ferramenta = uma atualização.** Quando a ferramenta fica pronta, sai uma versão nova e quem já tem o programa instalado recebe o aviso de atualização.
2. **Testar antes de seguir.** Ao fim de cada fase, testamos tudo (a ferramenta nova e as antigas). Ajustes viram versões de correção (ex.: 0.2.1, 0.2.2).
3. **Só avança com o OK.** A próxima fase só começa depois do OK do Guilherme.
4. **Ideia que não agradar é trocada.** Se chegar numa fase com ideia que não convence, pensamos numa substituta antes de construir.

## Padrão de toda ferramenta

- **✕ Fechar** e **⚙️ Configurações** sempre no canto superior direito.
- **Sempre por cima** de todos os programas, e arrastável para qualquer lugar.
- **Configurações completas:** cores, tamanho, transparência e o que mais fizer sentido para a ferramenta.
- **Instruções discretas:** uma dica curta aparece só no primeiro uso, com "Entendi", e nunca mais. Depois disso fica disponível no "?" das configurações. Nada de texto fixo poluindo a tela.
- **Lembra de tudo:** posição, tamanho e preferências ficam salvos.
- **Entra no CHANGELOG.md**, que vira o texto do aviso de atualização.

## Fases

| Fase | Versão | Ferramenta | Status |
|---|---|---|---|
| 0 | 0.1.0 | **Régua em tamanho real** + ícone flutuante + atualização automática | ✅ Aprovada |
| 1 | 0.2.x | **Post-it com contexto**: cores, tamanho, fonte, transparência; fixar num programa, janela, site ou arquivo; aparecer num horário; Central de notas, lixeira, backups e fixar pelo endereço | ✅ Aprovada (0.2.4) |
| 2 | 0.3.x | **Sentinela de tela**: marca uma área da tela e avisa quando ela mudar; vigia sites em segundo plano | 🧪 Em teste (0.3.2) |
| 3 | 0.4.0 | **Tradutor no lugar**: marca qualquer área da tela e a tradução aparece por cima do texto original, no mesmo lugar | ✅ Aprovada (0.4.1) |
| 4 | 0.5.0 | **Calculadora de rascunho**: bloco onde cada linha faz a conta sozinha (porcentagem, datas, horas, R$) | 🧪 Em teste (0.5.0) |
| 5 | 0.6.0 | **Prateleira**: solta arquivos e textos ao lado do ícone enquanto navega até o destino | 🧪 Em teste (0.6.0) |
| 7 | 0.8.0 | **Preenchedor de documentos** (a ferramenta de .docx do Guilherme, refeita dentro do canivete): modelos com {{campos}}, máscaras, CEP/CNPJ, grupos, fichas, valores por extenso | 🧪 Em teste (0.8.0) |
| 6 | 0.7.0 | **Gravador de passo a passo**: cada clique e atalho vira um passo com print; guia editável que exporta em PDF ou HTML | 🧪 Em teste (0.7.0) |

## Ideias na fila (o Guilherme decide na hora se cada uma entra)

Desde 2026-12-15, a cada ferramenta nova Claude propõe a próxima e o Guilherme decide naquele momento se ela entra ou não no canivete.

| Ideia | O que faz |
|---|---|
| **Preenchedor: lote** | Uma planilha (Excel/CSV) gera um documento por linha |
| **Preenchedor: PDF** | Gerar PDF além do .docx (idêntico com o Word instalado) |
| **Preenchedor: pegar da tela** | Marcar um CPF/CNPJ/endereço na tela e o campo é preenchido (OCR do Tradutor) |
| **Salvar a mesa** | Guarda e reabre janelas, abas e pastas de um ambiente de trabalho |
| **Cerca de foco** | Cortina suave sobre programas e sites que distraem, durante o foco |
| **"Isso cabe?"** | Objetos de anúncios em tamanho real na tela |
| **Gabarito de bancada** | Parafuso, broca, pilha, aro de anel, bitola de fio e moeda em tamanho real |
| **Cortina de privacidade** | Borra tudo menos a janela escolhida |
| **Mesa de luz** | Luz branca forte com gabarito em tamanho real |
| **Contador de tempo grudado** | Cronômetro fixado num programa ou site que conta o tempo de hoje |
| **Janela espelho** | Um pedaço de qualquer janela ao vivo numa janelinha flutuante |
| **Leitor de QR e Pix na tela** | Lê QR da tela (abre link ou copia o Pix copia e cola) e gera QR de um texto/link para o celular |
| **Prateleira → celular** | Botão com QR para baixar no celular os itens da Prateleira pela rede de casa |
| **Transferidor e esquadro** | Mede ângulos e alinhamentos na tela |
| **Leitor em voz alta** | Marca uma área e ela é lida em voz alta (usa o OCR do tradutor) |
| **Respostas prontas por site** | Textos que você repete aparecem como barrinha só no site/programa certo |

### Melhorias gerais na fila

- Atalho configurável para cada ferramenta
- Busca rápida (atalho → digita o nome da ferramenta → Enter)
- Organizar o sol: ordem dos raios, esconder ferramentas, raio "Mais"
- Ferramentas conversando entre si (tradução → Post-it, Calculadora → Prateleira, Prateleira → nota, aviso da Sentinela → área)
- Aviso da Sentinela no celular (ntfy ou Telegram, grátis)
- Indicadores no ícone (itens na Prateleira, Sentinela ativa)
- Backup geral de todas as ferramentas

## Ideias guardadas para depois

- **Contas e sincronização** (adiada em 2026-12-08): entrar com uma conta e ter as notas e configurações de todas as ferramentas em qualquer computador. Por enquanto, **Exportar/Importar** na Central de notas cobre a troca de PC. Proposta já discutida: Supabase (plano grátis, servidor em São Paulo), login por código no e-mail (Resend) ou Google, funcionamento sem internet com sincronização depois, e as duas versões guardadas quando houver conflito. Não sincronizar a calibração da régua nem a posição do ícone (dependem do monitor).

## Quando o sol encher

As ferramentas se distribuem por igual no círculo; perto da borda, ocupam todo o pedaço livre e os raios esticam se precisar. Elas só encavalam quando realmente não houver lugar. Se isso começar a acontecer com frequência (muitas ferramentas), entram as favoritas nos raios e um raio "Mais" com as demais.

## Histórico de decisões

- **2026-12-15:** aprovadas todas as ideias novas (Janela espelho, QR/Pix, Prateleira → celular, Transferidor, Leitor em voz alta, Respostas prontas e as melhorias gerais); a ordem fixa acabou: a cada ferramenta o Guilherme decide na hora a próxima. Começamos pelo Gravador de passo a passo.

- **2026-12-09:** novas ideias aprovadas (Tradutor no lugar, Calculadora de rascunho, Prateleira, Salvar a mesa, Cerca de foco); ordem: Tradutor primeiro, depois a sequência sugerida.
- **2026-12-08:** Post-it aprovado; contas adiadas (Exportar/Importar cobre por enquanto); adicionado o Contador de tempo grudado; próxima fase: Sentinela de tela.
- **2026-12-04:** descartadas ideias que o Windows ou o PowerToys já fazem bem (histórico de cópias, conta-gotas, OCR, régua de pixels, fixar janela no topo). Foco em ferramentas raras ou mal feitas por aí. O diferencial central é o **tamanho real calibrado** e o **"sempre por cima" com contexto**.
