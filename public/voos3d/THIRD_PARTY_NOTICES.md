# Avisos de terceiros — voos 3D

Three.js r170 (`three-r170.module.min.js`) é o build oficial dos autores do
Three.js, sob a licença MIT (copyright 2010-2024). O módulo `voos3d.js` deste
diretório é código do Aonde; só o runtime Three.js é de terceiros.

O mesmo arquivo Three.js r170 é o usado na seção “Rio em relevo” (quando
presente). Aqui ele fica em `/voos3d/` para esta animação de rotas poder
embarcar sem depender daquele PR.

`land-dots.json` é amostrado de [Natural Earth](https://www.naturalearthdata.com/)
110m land (domínio público): pontos de preenchimento, anéis de costa e uma
máscara 1-bit 360×180. O script `scripts/voos3d/build_land_dots.py` regenera o
arquivo.

## Three.js

Copyright © 2010-2024 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
