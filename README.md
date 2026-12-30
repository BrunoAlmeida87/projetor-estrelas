# projetor-estrelas

Site para distribuir estrelas adesivas em uma parede e projetá-las em tamanho real, servindo de gabarito para colar cada adesivo.

O notebook mostra o editor; o projetor mostra só as estrelas, sobre fundo preto. As duas janelas ficam sincronizadas.

## Como usar

Abra o `index.html` no navegador do computador ligado ao projetor (funciona sem internet) ou publique no GitHub Pages. Recomendado: Chrome ou Edge.

### 1. Ligar as duas telas

1. No Windows, `Win + P` → **Estender**.
2. Clique em **Abrir janela do projetor** e arraste a janela nova para a tela do projetor.
3. Clique em **Projetar em tela cheia** (no notebook) ou em **Tela cheia** na janela do projetor (`F`).

Sem segunda tela também funciona: a calibração e a projeção usam a própria tela, em tela cheia. `H` ou `Esc` voltam para o editor.

### 2. Calibrar

Clique em **Calibrar projetor**. São três etapas:

1. **Preparar o projetor**: posição definitiva, foco, zoom do navegador em 100% e tela cheia.
2. **Medir a projeção**: aparece na parede um retângulo com 80% da imagem. Meça com a trena a largura A e a altura B, **por fora das linhas**, e digite no notebook (vírgula ou ponto).
3. **Conferir a precisão**: cinco quadrados de 10 × 10 cm, nos cantos e no centro. Se todos medirem 10 cm, clique em **Confirmar e finalizar**.

**Testar estrelas** (ou *Testar tamanhos na parede*, na seção Estrelas) projeta uma estrela de cada tamanho para comparar com o adesivo. Os tamanhos mudam na projeção enquanto você digita, e o desenho da parede só muda em **Confirmar tamanhos**.

O estado fica sempre visível no painel e na barra inferior:

| Cor | Estado | O que fazer |
|---|---|---|
| Vermelho | Não calibrado | Calibrar |
| Amarelo | Verificar calibração | Mudou a resolução, o zoom do navegador, a escala da tela, o tamanho da janela ou a tela cheia. Desfaça a mudança ou clique em **Conferir** e meça os quadrados |
| Verde | Calibrado | Nada |

O site não tem como perceber que o **projetor foi movido** ou teve o zoom óptico alterado: nesses casos, clique em **Conferir**.

### 3. Distribuir as estrelas

Na seção **Distribuição**, informe as quantidades e clique em **Distribuir**. **Gerar nova versão** troca por outra distribuição com as mesmas configurações; `Ctrl + Z` volta à anterior.

- **Distância mínima**: espaço livre entre as pontas de uma estrela e as da outra (considera o tamanho de cada uma).
- **Margem da borda**: espaço livre entre a estrela e o limite da imagem.
- As estrelas nunca ficam sobre as faixas nem saem da área projetada.
- As distâncias nunca são reduzidas. Se não couber tudo, o site informa quantas entraram, quantas ficaram de fora e o que mudar para caber.
- Com *Substituir estrelas atuais* desligado, as novas se somam às que já existem, e *Gerar nova versão* troca só a última leva.
- Com *Distribuição homogênea* desligada, as posições são sorteadas livremente, com as mesmas regras.

### 4. Ajustar à mão

- Ferramentas: `1` grande, `2` média, `3` pequena, `4` selecionar e mover.
- Clique para colocar, arraste para mover. Ao selecionar uma estrela ou faixa, as propriedades aparecem ao lado.
- Mudar o tamanho na seção **Estrelas** muda todas daquele tipo; nas propriedades, muda só a selecionada.
- **Faixas de rodameio**: *Adicionar faixa* (`B`). Na imagem, arraste a faixa ou puxe as bordas e cantos.
- Também dá para editar direto na janela do projetor.

**Prévia da parede** (`P`, ou na seção Exibição) mostra no notebook como vai ficar, com a cor de parede que você escolher. O projetor continua com fundo preto.

### 5. Colar os adesivos

Clique em **Modo de colagem**. O projetor mostra só estrelas e faixas, e nada pode ser movido ou apagado. Escolha **Todas**, **Grandes**, **Médias** ou **Pequenas** para colar um tamanho por vez, e ligue ou desligue as faixas. No notebook, as escondidas continuam apagadas ao fundo.

O filtro só esconde: nenhuma estrela é alterada, e **Sair** devolve a exibição e o bloqueio de antes.

### Salvar

O desenho, a calibração e as configurações são salvos sozinhos neste navegador. **Salvar** e **Abrir** usam um arquivo JSON; arquivos de versões anteriores continuam abrindo. Abrir um arquivo não troca a calibração, se já houver uma: ela é do projetor, não do desenho.

### Atalhos

| Tecla | Ação |
|---|---|
| `1` `2` `3` `4` | Grande, média, pequena, selecionar e mover |
| `B` | Adiciona faixa |
| `Del` | Exclui o elemento selecionado |
| `R` / `Shift + R` | Gira 15° (roda do mouse: 5°) |
| Setas | Movem 0,5 cm (`Shift` 5 cm, `Alt` 0,1 cm) |
| `Ctrl + Z` / `Ctrl + Y` | Desfazer / refazer |
| `H` | Recolhe o painel; na projeção nesta tela, volta ao editor |
| `F` | Tela cheia |
| `G` / `P` | Grade / prévia da parede |
| `Esc` | Tira a seleção, fecha a calibração ou a prévia |

## Conferir na parede, com projetor e trena

Os testes automáticos medem os pixels desenhados, mas não a luz na parede. Antes de colar, confira:

- [ ] **Tela cheia de verdade**: a imagem ocupa toda a área do projetor, sem barras do navegador.
- [ ] **Quadrados**: os cinco medem 10 cm na largura **e** na altura. Se só um lado estiver diferente, o projetor não está de frente para a parede (a correção trapezoidal, *keystone*, também distorce).
- [ ] **Adesivos**: um de cada tamanho coincide com a projeção em *Testar estrelas*.
- [ ] **Distância grande**: a distância entre duas estrelas afastadas confere com a diferença das posições X e Y mostradas nas propriedades.
- [ ] **Independência**: dar zoom na prévia, recolher o painel e redimensionar o editor não mexe na parede.
- [ ] **Projetor parado**: marque na parede um canto da imagem com fita. Se a luz sair da marca durante a colagem, use **Conferir**.
- [ ] **Notebook sem suspensão**: desligue a suspensão automática e a proteção de tela durante a colagem.

**Limite de precisão:** nada pode ser menor que um pixel do projetor. Em uma imagem de 300 cm com 1920 pixels, cada pixel tem 0,16 cm, então uma estrela de 1 cm é desenhada com cerca de 6 pixels. Quanto menor a área projetada, mais nítido o contorno.

## Referência do adesivo

Papel de parede autocolante "Estrelinhas" (vinil fosco), rolo de 2,50 m x 50 cm. O anúncio não informa o tamanho de cada estrela: meça com régua, de ponta a ponta (as duas pontas laterais), ou use *Testar estrelas*. O site começa com 2 cm, 1,5 cm e 1 cm.

## Tecnologia

Site estático (HTML, CSS e JavaScript puro), sem servidor, sem build e sem dependências externas.

- `index.html`: estrutura da página e ícones.
- `style.css`: aparência.
- `app.js`: toda a lógica, em seções (constantes, estado, histórico, sincronização entre janelas, geometria, desenho, painel, ações, distribuição, calibração, prévia/colagem/projeção, ponteiro, teclado, arquivo).
- `distribute.js`: algoritmo de distribuição, sem nenhuma ligação com a tela. O começo do arquivo explica as etapas.
- `fonts/`: fonte Outfit (licença SIL OFL), para o site funcionar sem internet.
- `tests/`: testes automáticos.

Pontos importantes do código:

- O layout é guardado em centímetros. `S.scale` converte para pixels da parede; o zoom da prévia (`view.cam`) existe só no editor e nunca entra na projeção.
- Os tipos de estrela ficam definidos num único lugar, na lista `TYPES`.
- O modo de colagem (`S.paste`), a prévia e as telas da calibração (`view.wall`) são camadas por cima do desenho: não alteram as estrelas nem as opções de exibição.
- As duas janelas só trocam dados quando estão na mesma versão (`APP_VERSION`). Ao publicar uma versão nova, mude também o `?v=` dos arquivos no `index.html`. Se uma janela ficar desatualizada, aparece um aviso pedindo `Ctrl + F5`.

### Testes

Precisam do Node e do pacote `playwright`:

```bash
node tests/run.js
```

Só um grupo (parte do nome), ou só o algoritmo de distribuição, sem navegador:

```bash
node tests/run.js colagem
```

```bash
node tests/distribution.js
```
