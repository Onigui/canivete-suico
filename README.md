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

- Clique no **Post-it** do sol: mostra as notas guardadas (ou cria a primeira).
- **+** cria outra nota com o mesmo visual. **✕** guarda a nota, sem apagar.
- Arraste pelo topo para mover; o canto inferior direito muda o tamanho.
- **📌 Fixar:** clique no alfinete e depois na janela desejada. A nota aparece enquanto aquela janela estiver aberta (em qualquer monitor), acompanha a janela quando ela se move e some só quando ela é minimizada ou fechada. Nas configurações dá para restringir a um **site**, **arquivo** ou **conversa** pelo título da janela.
- **⏰ Lembrete:** nas configurações, escolha o horário (uma vez, todo dia ou dias úteis). A nota fica guardada e pula na tela na hora marcada.
- ⚙️ **Configurações:** cor, tipo e tamanho da letra, transparência, tamanho, "usar como padrão" e excluir.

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
