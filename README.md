# projetor-estrelas

Site para projetar na parede, com um projetor, as estrelas adesivas e ajudar a decidir onde colar cada uma antes de aplicar.

## Objetivo

Abrir o site no computador ligado ao projetor, apontar para a parede e montar o desenho do céu de estrelas em tamanho real. Depois é só colar cada adesivo em cima da estrela projetada.

## Funcionalidades planejadas

- Estrelas em dois tipos, como no adesivo comprado: grandes azul-acinzentadas e pequenas bege, sobre fundo escuro na projeção.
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

Site estático (HTML, CSS e JavaScript), sem servidor, para abrir direto no navegador ou publicar no GitHub Pages.
