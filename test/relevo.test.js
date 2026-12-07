import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";

import { createServer } from "../src/server.js";
import { renderGuidePage } from "../src/render/htmlRenderer.js";
import { manifestoRelevo } from "../src/render/relevoRio.js";

const CSP =
  "script-src 'self' 'unsafe-inline' https://maps.googleapis.com https://maps.gstatic.com";

async function withServer(t) {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function pedir(base, caminho) {
  const url = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: url.hostname, port: url.port, path: caminho, method: "GET", headers: { "accept-encoding": "identity" } },
      (res) => {
        const pedacos = [];
        res.on("data", (p) => pedacos.push(p));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(pedacos) }));
      }
    );
    req.on("error", reject);
    req.end();
  });
}

test("o guia do Rio traz a seção, o pôster e o carregamento tardio", () => {
  const html = renderGuidePage("rio");
  assert.match(html, /Rio em relevo: de 1867 a hoje/);
  assert.match(html, /Veja como a cidade mudou sobre o relevo real do Rio/);
  assert.match(html, /Voar pela história/);
  assert.match(html, /Explorar em 3D/);
  assert.match(html, /Ano do mapa/);
  assert.match(html, /loading="lazy"/);
  assert.match(html, /IntersectionObserver/);
  assert.match(html, /import\("\/relevo\/relevo\.[a-f0-9]{12}\.js"\)/);
  assert.match(html, /href="#dia-1"/);
  assert.match(html, /href="#dia-5"/);
  assert.doesNotMatch(html, /fonts\.googleapis\.com\/css2\?family=Google\+Sans|cdn\.jsdelivr|unpkg\.com/);
});

test("os outros guias não ganham a seção do Rio", () => {
  for (const id of ["salvador", "gramado", "noronha"]) {
    const html = renderGuidePage(id);
    assert.equal(html.includes("Rio em relevo"), false, id);
    assert.equal(html.includes("data-relevo"), false, id);
  }
});

test("a rota de relevo aceita o nome com hash e recusa travessia", async (t) => {
  const base = await withServer(t);
  const man = manifestoRelevo();
  const ok = await pedir(base, man.poster);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers["content-type"], "image/webp");
  assert.match(ok.headers["cache-control"], /immutable/);
  assert.ok(ok.body.length > 1000);

  const modulo = await pedir(base, man.moduloUrl);
  assert.equal(modulo.status, 200);
  assert.match(modulo.headers["content-type"], /javascript/);
  assert.match(modulo.headers["cache-control"], /immutable/);

  const dados = await pedir(base, man.jsonUrl);
  assert.equal(dados.status, 200);
  const json = JSON.parse(dados.body.toString("utf8"));
  assert.equal(json.camadas.length, 4);
  assert.equal(json.marcadores[0].diaDoRoteiro, 1);

  const errado = await pedir(base, man.poster.replace(/[a-f0-9]{12}/, "0123456789ab"));
  assert.equal(errado.status, 404);

  const extensao = await pedir(base, "/relevo/rio-dem.0123456789ab.html");
  assert.equal(extensao.status, 400);

  const sobe = await pedir(base, "/relevo/../package.json");
  assert.equal(sobe.status, 400);
  const codificado = await pedir(base, "/relevo/%2e%2e/package.json");
  assert.equal(codificado.status, 400);
});

test("a CSP do guia do Rio continua igual à dos outros guias", async (t) => {
  const base = await withServer(t);
  const rio = await pedir(base, "/guias/rio");
  const salvador = await pedir(base, "/guias/salvador");
  assert.equal(rio.status, 200);
  assert.equal(rio.headers["content-security-policy"], salvador.headers["content-security-policy"]);
  assert.match(rio.headers["content-security-policy"], new RegExp(CSP.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(rio.headers["content-security-policy"], /unpkg|jsdelivr|cdnjs/);
  const html = rio.body.toString("utf8");
  assert.match(html, /Rio em relevo: de 1867 a hoje/);
  assert.match(html, /loading="lazy"/);
});

test("o viewer não puxa CDN nem a fonte do Paper Terrain", () => {
  const fonte = readFileSync(new URL("../public/relevo/relevo.js", import.meta.url), "utf8");
  assert.doesNotMatch(fonte, /unpkg|jsdelivr|cdnjs|fonts\.googleapis|Google Sans/);
  const aviso = readFileSync(new URL("../public/relevo/THIRD_PARTY_NOTICES.md", import.meta.url), "utf8");
  assert.match(aviso, /Alexander Chen/);
  assert.match(aviso, /MIT/);
});
