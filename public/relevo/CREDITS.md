# Créditos — Rio em relevo

Recorte Web Mercator de cerca de 13,2 km (meia-largura 6,6 km),
centrado em -22.948, -43.18 (Botafogo, entre o Corcovado e a baía).
O centro pedido no briefing (−22,95, −43,21) cai no cume do Corcovado;
a moldura anda uns 3 km para leste para o Pão de Açúcar, o Centro e o MAC
continuarem dentro do quadrado sem achatar o relevo da Zona Sul.

Relevo: tiles Terrarium do AWS Open Data (Mapzen Terrain Tiles), zoom 13.
Decodificação `altura_m = (R*256 + G + B/256) − 32768`. Valores abaixo de 0 são mar.
Dados de relevo SRTM, cortesia do U.S. Geological Survey.
Terrain Tiles © Mapzen, CC BY 4.0, via AWS Open Data.

Mapas (domínio público): Library of Congress, Geography and Map Division.

Georreferência: similaridade (rotação, escala única, translação) por mínimos
quadrados. O erro é a distância, em metros no chão, entre o marco e o
ponto em que a folha o coloca. Com dois marcos a similaridade fecha
exato neles; o resíduo aparece quando há três ou mais.

## 1867

Arquivo de origem: `Nova planta da cidade do Rio de Janeiro. LOC 2003682769.jpg`.
Erro RMS: **88.9 m**.

| Marco | Fonte | Pixel na folha | Erro (m) |
| --- | --- | --- | --- |
| Morro do Corcovado | Wikidata Q506938 (-22.9525, -43.211666666667) | 908, 896 | 13.1 |
| Mosteiro de São Bento | Wikidata Q2820360 (-22.8970349, -43.178051) | 3330, 1805 | 113.0 |
| Ilha das Cobras | Wikidata Q5997836 (-22.895833333333, -43.171666666667) | 3450, 2110 | 103.8 |

## 1900

Arquivo de origem: `Planta da cidade do Rio de Janeiro LOC 2012593122.jpg`.
Erro RMS: **0.0 m**.

| Marco | Fonte | Pixel na folha | Erro (m) |
| --- | --- | --- | --- |
| Pão de Açúcar | Wikidata Q210722 (-22.949444444444, -43.156666666667) | 345, 1290 | 0.0 |
| Morro da Urca | Wikidata Q22030730 (-22.95094, -43.16471) | 455, 1455 | 0.0 |

## 1941

Arquivo de origem: `Central area map of the city of Rio de Janeiro LOC 2012593121.jpg`.
Erro RMS: **33.6 m**.

| Marco | Fonte | Pixel na folha | Erro (m) |
| --- | --- | --- | --- |
| Mosteiro de São Bento | Wikidata Q2820360 (-22.8970349, -43.178051) | 2260, 2185 | 19.2 |
| Ilha Fiscal | Wikidata Q985128 (-22.896902, -43.166404) | 1745, 2660 | 28.4 |
| Ilha das Cobras | Wikidata Q5997836 (-22.895833333333, -43.171666666667) | 1985, 2505 | 47.1 |

## Marcadores do roteiro

Coordenadas publicadas no Wikidata. O texto é o do guia do Rio.

| Dia | Nome | Fonte |
| --- | --- | --- |
| 1 | Copacabana e Ipanema | Wikidata Q202730 (-22.967033, -43.180697) |
| 1 | Pedra do Arpoador | Wikidata Q775787 (-22.990556, -43.191667) |
| 2 | Cristo Redentor | Wikidata Q79961 (-22.951916, -43.210464) |
| 2 | Santa Teresa e Escadaria Selarón | Wikidata Q2200939 (-22.915406, -43.179414) |
| 3 | Pão de Açúcar | Wikidata Q210722 (-22.949444, -43.156667) |
| 3 | Centro histórico | Wikidata Q1968538 (-22.908987, -43.176666) |
| 4 | Jardim Botânico | Wikidata Q45242 (-22.9675, -43.223889) |
| 5 | MAC de Niterói | Wikidata Q1573239 (-22.907778, -43.126111) |

