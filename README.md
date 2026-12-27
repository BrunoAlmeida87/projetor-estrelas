# projetor-estrelas

Site para projetar na parede, com um projetor, as estrelas adesivas e ajudar a decidir onde colar cada uma antes de aplicar.

## Objetivo

Abrir o site no computador ligado ao projetor, apontar para a parede e montar o desenho do céu de estrelas em tamanho real. Depois é só colar cada adesivo em cima da estrela projetada.

## Como usar

Abra o `index.html` no navegador do computador ligado ao projetor (ou publique no GitHub Pages).

1. **Calibrar**: clique em *Calibrar escala*, entre em tela cheia, meça com trena a largura A e a altura B do retângulo branco projetado na parede e clique em *Aplicar*. Confira com o *quadrado de teste de 10 × 10 cm*.
2. **Tamanho das estrelas**: meça um adesivo grande, um médio e um pequeno (largura de ponta a ponta) e informe em cm. Começa com 2 cm, 1,5 cm e 1 cm. Mudar no painel muda todas daquele tipo; selecionando uma estrela, dá para mudar só ela. O último tamanho usado fica salvo e vale para as próximas.
3. **Quadro**: é sempre a imagem inteira do projetor, calculada sozinha pela calibração. Para mudar o tamanho na parede, use o zoom e a distância do projetor e calibre de novo.
4. **Montar**: escolha a ferramenta (1 grande, 2 média, 3 pequena, 4 selecionar), clique para adicionar, arraste para mover, roda do mouse ou `R` para girar, `Del` para remover. *Distribuir aleatoriamente* cria um céu inicial com as três quantidades, com ou sem rotação, e de forma homogênea (espalhado por igual, tamanhos misturados) ou solta.
5. **Faixas de rodameio**: *Adicionar faixa* (ou `B`) coloca uma faixa na largura do quadro. Na imagem (no notebook ou no projetor), arraste para mover e puxe qualquer borda ou canto para mudar o tamanho. No painel, altura, distância do topo e cor mudam na hora.
6. **Projetar**: *Projetar em tela cheia* esconde o painel (`H` mostra de novo). Marque *Travar* para não mover nada sem querer enquanto cola.

### Usando duas telas (recomendado)

1. No Windows, `Win + P` → **Estender**.
2. Clique em *Abrir janela do projetor (2ª tela)*, arraste a janela nova para a tela do projetor e dê dois cliques (ou `F`) para tela cheia.
3. Edite pelo painel no notebook ou direto na janela do projetor (clique, arraste, `R`, `Del`, `1`–`4`); as duas janelas ficam sincronizadas.
4. Calibre com a janela do projetor já em tela cheia.

### Prévia no notebook

No notebook, o editor mostra a imagem inteira reduzida (botões `−`/`+`, *Ver quadro inteiro*, *Tamanho real*, ou roda do mouse sem estrela selecionada). A projeção é sempre em tamanho real.

O layout fica salvo no navegador e pode ser baixado/aberto como JSON.

**Importante:** não mude o zoom do navegador (Ctrl + 0 = 100%) nem a resolução depois de calibrar, e refaça a calibração se o projetor mudar de lugar ou de zoom.

## Funcionalidades

- Estrelas em três tamanhos (grande, média e pequena), com cor e tamanho ajustáveis, sobre fundo escuro na projeção.
- Tamanho de cada tipo de estrela ajustável (em cm), para bater com o adesivo real.
- Adicionar, arrastar, girar e remover cada estrela livremente.
- Quadro de projeção com tamanho ajustável (largura e altura da área na parede, em cm), com calibração para converter cm em pixels.
- Tela cheia, sem menus, na hora de projetar.
- Salvar e carregar o layout (no navegador e em arquivo JSON).
- Opção de distribuir estrelas aleatoriamente e depois ajustar à mão.

## Calibração

1. Projetar um retângulo de referência na parede.
2. Medir o retângulo com uma trena e informar a largura real em cm.
3. O site calcula a escala e passa a desenhar as estrelas no tamanho real.

O tamanho do quadro também pode ser ajustado no próprio projetor (zoom e foco); a calibração deve ser refeita sempre que o projetor mudar de lugar.

## Referência do adesivo

Papel de parede autocolante "Estrelinhas" (vinil fosco), rolo de 2,50 m x 50 cm. O anúncio não informa o tamanho de cada estrela; medir uma estrela grande e uma pequena com régua antes de calibrar.

## Tecnologia

Site estático (HTML, CSS e JavaScript puro), sem servidor e sem build, para abrir direto no navegador ou publicar no GitHub Pages.

- `index.html`: estrutura da página.
- `style.css`: aparência.
- `app.js`: toda a lógica, em seções (constantes, estado, histórico, sincronização entre janelas, desenho, painel, ações, ponteiro, teclado).
- `tests/run.js`: testes no navegador com Playwright (`node tests/run.js`).

Os tipos de estrela (grande, média, pequena) ficam definidos num único lugar, na lista `TYPES` do `app.js`. O painel, os atalhos e a distribuição saem dessa lista. As duas janelas (editor e projetor) só trocam dados quando estão na mesma versão do site (`APP_VERSION`); se uma estiver desatualizada, aparece um aviso pedindo para recarregar com Ctrl + F5.
