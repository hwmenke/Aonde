/*
 * Rio em relevo — viewer 3D.
 *
 * A dissolução entre dois mapas (uMapA, uMapB, uMix) e a tampa tanh do
 * exagero vertical são adaptadas do Paper Terrain de Alexander Chen (MIT).
 * Ver public/relevo/THIRD_PARTY_NOTICES.md.
 */
const SLAB = 10.8;
const HALF = SLAB / 2;
const SEGMENTOS = 160;
const EXAGERO = 5;
const TAMPA = SLAB * 0.135;
const FOV = 32.5;

export function montar(secao) {
  const inicio = performance.now();
  const movel = window.innerWidth <= 720;
  const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduzido || !temWebGL()) {
    return plano(secao, "O relevo em 3D não está disponível neste aparelho. Dá para ver os mapas ano a ano.");
  }
  return fetch(secao.dataset.dados)
    .then((resposta) => {
      if (!resposta.ok) throw new Error("dados");
      return resposta.json();
    })
    .then((dados) => import(secao.dataset.three).then((THREE) => cena(THREE, secao, dados, movel, inicio)))
    .catch(() => plano(secao, "Não foi possível carregar o relevo em 3D. Os mapas continuam aqui, ano a ano."));
}

function temWebGL() {
  try {
    const tela = document.createElement("canvas");
    return !!(tela.getContext("webgl2") || tela.getContext("webgl"));
  } catch {
    return false;
  }
}

function plano(secao, aviso) {
  secao.classList.add("relevo--plano");
  const nota = secao.querySelector("[data-relevo-nota]");
  if (nota) {
    nota.hidden = false;
    nota.textContent = aviso;
  }
  const explorar = secao.querySelector("[data-relevo-explorar]");
  if (explorar) explorar.hidden = true;
  const poster = secao.querySelector(".relevo-poster");
  const planos = secao.querySelector(".relevo-planos");
  const imagens = planos ? [...planos.querySelectorAll("img")] : [];
  return fetch(secao.dataset.dados)
    .then((resposta) => resposta.json())
    .then((dados) => {
      secao._relevoDados = dados;
      const movel = window.innerWidth <= 720;
      for (const imagem of imagens) {
        const camada = dados.camadas.find((item) => String(item.ano) === imagem.dataset.ano);
        if (camada) imagem.src = urlDa(camada, movel, temaEscuro());
      }
      if (planos) planos.hidden = false;
      aplicarAno(secao, Number(secao.querySelector("[data-relevo-ano]").value), false);
      if (poster) poster.hidden = true;
    })
    .catch(() => {
      /* o pôster fica visível */
    });
}

function urlDa(camada, movel, escuro) {
  if (camada.rotulo === "hoje" && escuro) {
    return (movel ? camada.arquivoMovelEscuro : camada.arquivoEscuro) || camada.arquivo;
  }
  return movel ? camada.arquivoMovel : camada.arquivo;
}

function temaEscuro() {
  const tema = document.documentElement.getAttribute("data-tema");
  if (tema === "escuro") return true;
  if (tema === "claro") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function lerCor(nome, reserva) {
  const valor = getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
  return valor || reserva;
}

function parNoAno(camadas, ano) {
  if (ano <= camadas[0].ano) return { a: camadas[0], b: camadas[0], t: 1 };
  for (let i = 0; i < camadas.length - 1; i++) {
    const a = camadas[i];
    const b = camadas[i + 1];
    if (ano <= b.ano) return { a, b, t: (ano - a.ano) / (b.ano - a.ano) };
  }
  const ultima = camadas[camadas.length - 1];
  return { a: ultima, b: ultima, t: 1 };
}

function aplicarAno(secao, ano, animar) {
  const dados = secao._relevoDados;
  if (!dados) return;
  const par = parNoAno(dados.camadas, ano);
  const movel = window.innerWidth <= 720;
  const escuro = temaEscuro();
  if (secao.classList.contains("relevo--plano")) {
    const imagens = secao.querySelectorAll(".relevo-planos img");
    for (const imagem of imagens) {
      const camadaAno = Number(imagem.dataset.ano);
      let opacidade = 0;
      if (camadaAno === par.a.ano) opacidade = par.a.ano === par.b.ano ? 1 : 1 - par.t;
      if (camadaAno === par.b.ano) opacidade = par.a.ano === par.b.ano ? 1 : par.t;
      imagem.style.opacity = String(opacidade);
      imagem.style.transition = animar ? "opacity 280ms linear" : "none";
      if (opacidade > 0) imagem.src = urlDa(camadaAno === par.b.ano ? par.b : par.a, movel, escuro);
    }
  }
  if (secao._relevoMistura) secao._relevoMistura(par, movel, escuro);
  const rotulo = secao.querySelector("[data-relevo-rotulo]");
  const texto = par.b.ano === 2026 && par.t > 0.98 ? "hoje" : String(Math.round(ano));
  if (rotulo) rotulo.textContent = texto;
  const controle = secao.querySelector("[data-relevo-ano]");
  if (controle) {
    controle.setAttribute("aria-valuetext", texto);
    controle.setAttribute("aria-valuenow", String(Math.round(ano)));
  }
}

async function cena(THREE, secao, dados, movel, inicio) {
  secao._relevoDados = dados;
  const palco = secao.querySelector(".relevo-palco");
  const tela = secao.querySelector(".relevo-tela");
  const renderer = new THREE.WebGLRenderer({ canvas: tela, antialias: !movel, alpha: false });
  renderer.setPixelRatio(Math.min(movel ? 1.5 : 2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = !movel;
  if ("outputColorSpace" in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(new THREE.Color(lerCor("--bg", "#f1ddb8")));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 80);
  const luz = new THREE.DirectionalLight(0xfff6ea, 2.4);
  luz.position.set(-4, 10, 6);
  if (!movel) {
    luz.castShadow = true;
    luz.shadow.mapSize.set(1024, 1024);
  }
  scene.add(luz);
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));

  const dem = await lerDem(dados.dem);
  const malha = malhaDoRelevo(THREE, dem, dados);
  malha.traverse((objeto) => {
    if (objeto.isMesh) {
      objeto.castShadow = !movel;
      objeto.receiveShadow = !movel;
    }
  });
  scene.add(malha);
  if (!movel) {
    const chao = new THREE.Mesh(
      new THREE.PlaneGeometry(SLAB * 1.4, SLAB * 1.4),
      new THREE.ShadowMaterial({ opacity: 0.18 })
    );
    chao.rotation.x = -Math.PI / 2;
    chao.position.y = -0.02;
    chao.receiveShadow = true;
    scene.add(chao);
  }

  const texturas = new Map();
  const carregador = new THREE.TextureLoader();
  function textura(url) {
    if (!url) return Promise.resolve(null);
    if (texturas.has(url)) return texturas.get(url);
    const promessa = carregador.loadAsync(url).then((mapa) => {
      mapa.colorSpace = THREE.SRGBColorSpace;
      mapa.anisotropy = 4;
      mapa.flipY = false;
      return mapa;
    });
    texturas.set(url, promessa);
    return promessa;
  }

  const cam = { elev: 56, azim: 0, dist: movel ? 20 : 18, alvoY: 0.35 };
  let voando = false;
  let tVoo = 0;
  let primeiro = false;
  let explorar = false;

  function enquadrar() {
    const largura = palco.clientWidth || 640;
    const altura = palco.clientHeight || 480;
    renderer.setSize(largura, altura, false);
    camera.aspect = largura / altura;
    camera.updateProjectionMatrix();
  }

  function posicionarCamera() {
    const phi = (cam.elev * Math.PI) / 180;
    const theta = (cam.azim * Math.PI) / 180;
    camera.position.set(
      cam.dist * Math.cos(phi) * Math.sin(theta),
      cam.dist * Math.sin(phi),
      cam.dist * Math.cos(phi) * Math.cos(theta)
    );
    camera.lookAt(0, cam.alvoY, 0);
  }

  function projetarPinos() {
    const largura = palco.clientWidth;
    const altura = palco.clientHeight;
    for (const pino of secao.querySelectorAll(".relevo-pino")) {
      const marcador = dados.marcadores[Number(pino.dataset.i)];
      const mundo = new THREE.Vector3(
        (marcador.u - 0.5) * SLAB,
        malha.userData.alturaDe(marcador.u, marcador.v),
        (0.5 - marcador.v) * SLAB
      );
      mundo.project(camera);
      const visivel = mundo.z < 1;
      pino.hidden = !visivel;
      if (!visivel) continue;
      pino.style.left = `${((mundo.x + 1) / 2) * largura}px`;
      pino.style.top = `${((-mundo.y + 1) / 2) * altura}px`;
    }
  }

  secao._relevoMistura = (par, ehMovel, escuro) => {
    const urlB = urlDa(par.b, ehMovel, escuro);
    const urlA = par.t > 0.995 ? urlB : urlDa(par.a, ehMovel, escuro);
    const urlFinal = par.t < 0.005 ? urlA : urlB;
    Promise.all([textura(urlA), textura(urlFinal)]).then(([a, b]) => {
      const uniforms = malha.userData.material.userData;
      uniforms.uMapA.value = a;
      uniforms.uMapB.value = b || a;
      uniforms.uMix.value = par.a === par.b ? 1 : par.t;
    });
  };

  function quadro(agora) {
    if (voando) {
      const u = Math.min(1, (agora - tVoo) / 18000);
      const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
      const ano = 1867 + (2026 - 1867) * e;
      const controle = secao.querySelector("[data-relevo-ano]");
      if (controle) controle.value = String(Math.round(ano));
      aplicarAno(secao, ano, false);
      cam.azim = -50 * e;
      cam.elev = 56 - Math.sin(e * Math.PI) * 14;
      if (u >= 1) {
        voando = false;
        const botao = secao.querySelector("[data-relevo-voar]");
        if (botao) botao.textContent = "Voar pela história";
      }
    }
    posicionarCamera();
    renderer.setClearColor(new THREE.Color(lerCor("--bg", "#f1ddb8")));
    renderer.render(scene, camera);
    projetarPinos();
    if (!primeiro) {
      primeiro = true;
      const poster = secao.querySelector(".relevo-poster");
      if (poster) poster.hidden = true;
      tela.hidden = false;
      secao.dataset.quadroMs = String(Math.round(performance.now() - inicio));
    }
    requestAnimationFrame(quadro);
  }

  enquadrar();
  const inicial = parNoAno(dados.camadas, Number(secao.querySelector("[data-relevo-ano]").value) || 1867);
  const [mapaA, mapaB] = await Promise.all([
    textura(urlDa(inicial.a, movel, temaEscuro())),
    textura(urlDa(inicial.b, movel, temaEscuro()))
  ]);
  const uniforms = malha.userData.material.userData;
  uniforms.uMapA.value = mapaA;
  uniforms.uMapB.value = mapaB || mapaA;
  uniforms.uMix.value = inicial.a === inicial.b ? 1 : inicial.t;
  aplicarAno(secao, Number(secao.querySelector("[data-relevo-ano]").value) || 1867, false);
  requestAnimationFrame(quadro);
  window.addEventListener("resize", enquadrar);
  new MutationObserver(() => aplicarAno(secao, Number(secao.querySelector("[data-relevo-ano]").value), false)).observe(
    document.documentElement,
    { attributes: true, attributeFilter: ["data-tema"] }
  );

  let arrasto = null;
  palco.addEventListener("pointerdown", (evento) => {
    if (evento.pointerType !== "mouse" && !explorar) return;
    if (evento.target.closest(".relevo-pino, .relevo-card")) return;
    arrasto = { x: evento.clientX, y: evento.clientY, azim: cam.azim, elev: cam.elev };
    palco.setPointerCapture(evento.pointerId);
  });
  palco.addEventListener("pointermove", (evento) => {
    if (!arrasto) return;
    cam.azim = arrasto.azim - (evento.clientX - arrasto.x) * 0.25;
    cam.elev = Math.min(80, Math.max(18, arrasto.elev + (arrasto.y - evento.clientY) * 0.2));
  });
  palco.addEventListener("pointerup", () => {
    arrasto = null;
  });
  palco.addEventListener(
    "wheel",
    (evento) => {
      if (!explorar && evento.pointerType === "touch") return;
      evento.preventDefault();
      cam.dist = Math.min(32, Math.max(8, cam.dist + evento.deltaY * 0.01));
    },
    { passive: false }
  );

  const toques = new Map();
  palco.addEventListener("pointerdown", (evento) => {
    if (evento.pointerType === "mouse" || !explorar) return;
    toques.set(evento.pointerId, { x: evento.clientX, y: evento.clientY });
  });
  palco.addEventListener("pointermove", (evento) => {
    if (!toques.has(evento.pointerId)) return;
    toques.set(evento.pointerId, { x: evento.clientX, y: evento.clientY });
    if (toques.size === 2) {
      const [p, q] = [...toques.values()];
      const dist = Math.hypot(p.x - q.x, p.y - q.y);
      if (palco._pinça) cam.dist = Math.min(32, Math.max(8, palco._pinça.dist * (palco._pinça.px / dist)));
      else palco._pinça = { px: dist, dist: cam.dist };
    }
  });
  const soltar = (evento) => {
    toques.delete(evento.pointerId);
    if (toques.size < 2) palco._pinça = null;
  };
  palco.addEventListener("pointerup", soltar);
  palco.addEventListener("pointercancel", soltar);

  secao.querySelector("[data-relevo-explorar]")?.addEventListener("click", () => {
    explorar = !explorar;
    palco.classList.toggle("is-explorar", explorar);
    const botao = secao.querySelector("[data-relevo-explorar]");
    botao.setAttribute("aria-pressed", explorar ? "true" : "false");
    botao.textContent = explorar ? "Explorando em 3D" : "Explorar em 3D";
  });

  secao._voar3d = () => {
    const botao = secao.querySelector("[data-relevo-voar]");
    if (voando) {
      voando = false;
      botao.textContent = "Voar pela história";
      return;
    }
    voando = true;
    tVoo = performance.now();
    botao.textContent = "Pausar";
  };
}

function malhaDoRelevo(THREE, dem, dados) {
  const geometria = new THREE.PlaneGeometry(SLAB, SLAB, SEGMENTOS, SEGMENTOS);
  const pos = geometria.attributes.position;
  const pico = maximo(dem.h);
  const alturaMax = TAMPA * Math.tanh(((pico / (dados.halfKm * 2000)) * SLAB * EXAGERO) / TAMPA);
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / SLAB + 0.5;
    const v = pos.getY(i) / SLAB + 0.5;
    const amostra = bilinear(dem, u, v);
    const norm = pico > 0 ? amostra / pico : 0;
    pos.setZ(i, norm ** 0.9 * alturaMax);
  }
  geometria.computeVertexNormals();
  const branco = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  branco.needsUpdate = true;
  branco.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({ map: branco, color: 0xffffff, roughness: 0.86, metalness: 0 });
  const uMapA = { value: null };
  const uMapB = { value: null };
  const uMix = { value: 1 };
  material.userData = { uMapA, uMapB, uMix };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMapA = uMapA;
    shader.uniforms.uMapB = uMapB;
    shader.uniforms.uMix = uMix;
    shader.fragmentShader =
      "uniform sampler2D uMapA;\nuniform sampler2D uMapB;\nuniform float uMix;\n" + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      [
        "#include <map_fragment>",
        "vec4 corA = texture2D(uMapA, vMapUv);",
        "vec4 corB = texture2D(uMapB, vMapUv);",
        "diffuseColor *= mix(corA, corB, uMix);"
      ].join("\n")
    );
  };
  const grupo = new THREE.Group();
  const malha = new THREE.Mesh(geometria, material);
  grupo.add(malha);
  grupo.add(saia(THREE, geometria));
  grupo.rotation.x = -Math.PI / 2;
  grupo.userData.material = material;
  grupo.userData.alturaDe = (u, v) => {
    const amostra = bilinear(dem, u, v);
    return (pico > 0 ? (amostra / pico) ** 0.9 * alturaMax : 0) + 0.12;
  };
  return grupo;
}

function saia(THREE, geometria) {
  const pos = geometria.attributes.position;
  const lado = SEGMENTOS + 1;
  const cantos = [];
  for (let i = 0; i < lado; i++) cantos.push(i);
  for (let i = 1; i < lado; i++) cantos.push(i * lado + SEGMENTOS);
  for (let i = SEGMENTOS - 1; i >= 0; i--) cantos.push(SEGMENTOS * lado + i);
  for (let i = SEGMENTOS - 1; i >= 1; i--) cantos.push(i * lado);
  const vertices = [];
  const indices = [];
  for (let i = 0; i < cantos.length; i++) {
    const a = cantos[i];
    vertices.push(pos.getX(a), pos.getY(a), pos.getZ(a), pos.getX(a), pos.getY(a), 0);
  }
  const n = cantos.length;
  for (let i = 0; i < n; i++) {
    const i0 = i * 2;
    const i1 = ((i + 1) % n) * 2;
    indices.push(i0, i1, i0 + 1, i1, i1 + 1, i0 + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0xd6c4a8, roughness: 0.92, metalness: 0, side: THREE.DoubleSide })
  );
}

function maximo(valores) {
  let pico = 0;
  for (let i = 0; i < valores.length; i++) if (valores[i] > pico) pico = valores[i];
  return pico;
}

function bilinear(dem, u, v) {
  const x = Math.min(dem.w - 1, Math.max(0, u * (dem.w - 1)));
  const y = Math.min(dem.hgt - 1, Math.max(0, v * (dem.hgt - 1)));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(dem.w - 1, x0 + 1);
  const y1 = Math.min(dem.hgt - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const amostra = (ix, iy) => dem.h[iy * dem.w + ix];
  return (
    amostra(x0, y0) * (1 - tx) * (1 - ty) +
    amostra(x1, y0) * tx * (1 - ty) +
    amostra(x0, y1) * (1 - tx) * ty +
    amostra(x1, y1) * tx * ty
  );
}

async function lerDem(url) {
  const blob = await fetch(url).then((resposta) => resposta.blob());
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const tela = document.createElement("canvas");
  tela.width = bitmap.width;
  tela.height = bitmap.height;
  const ctx = tela.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, tela.width, tela.height).data;
  const h = new Float32Array(tela.width * tela.height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const metros = data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
    h[p] = metros < 0 ? 0 : metros;
  }
  return { h, w: tela.width, hgt: tela.height };
}

function ligarControles(secao) {
  const controle = secao.querySelector("[data-relevo-ano]");
  if (!controle || controle.dataset.ligado) return;
  controle.dataset.ligado = "1";
  controle.addEventListener("input", () => {
    const botao = secao.querySelector("[data-relevo-voar]");
    if (botao && botao.textContent === "Pausar") botao.click();
    aplicarAno(secao, Number(controle.value), !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  });
  secao.querySelector("[data-relevo-voar]")?.addEventListener("click", () => {
    if (secao._voar3d) {
      secao._voar3d();
      return;
    }
    if (!secao.classList.contains("relevo--plano")) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const atual = Number(controle.value);
      const chaves = [1867, 1900, 1941, 2026];
      const proxima = chaves.find((ano) => ano > atual + 1) ?? chaves[0];
      controle.value = String(proxima);
      aplicarAno(secao, proxima, false);
      return;
    }
    if (secao._vooPlano) {
      cancelAnimationFrame(secao._vooPlano);
      secao._vooPlano = 0;
      secao.querySelector("[data-relevo-voar]").textContent = "Voar pela história";
      return;
    }
    const t0 = performance.now();
    const botao = secao.querySelector("[data-relevo-voar]");
    botao.textContent = "Pausar";
    const passo = (agora) => {
      const u = Math.min(1, (agora - t0) / 12000);
      const ano = 1867 + (2026 - 1867) * u;
      controle.value = String(Math.round(ano));
      aplicarAno(secao, ano, false);
      if (u < 1) secao._vooPlano = requestAnimationFrame(passo);
      else {
        secao._vooPlano = 0;
        botao.textContent = "Voar pela história";
      }
    };
    secao._vooPlano = requestAnimationFrame(passo);
  });
  for (const pino of secao.querySelectorAll(".relevo-pino")) {
    pino.addEventListener("click", (evento) => {
      evento.preventDefault();
      abrirCard(secao, Number(pino.dataset.i));
    });
  }
  secao.querySelector("[data-relevo-fechar]")?.addEventListener("click", () => fecharCard(secao));
  secao.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape") fecharCard(secao);
  });
}

function abrirCard(secao, indice) {
  const dados = secao._relevoDados;
  const marcador = dados?.marcadores?.[indice];
  const card = secao.querySelector(".relevo-card");
  if (!marcador || !card) return;
  card.hidden = false;
  card.querySelector("[data-card-n]").textContent = String(marcador.n);
  card.querySelector("[data-card-nome]").textContent = marcador.nome;
  card.querySelector("[data-card-texto]").textContent = marcador.texto;
  const link = card.querySelector("[data-card-dia]");
  link.href = `#dia-${marcador.diaDoRoteiro}`;
  link.textContent = `Ver no dia ${marcador.diaDoRoteiro}`;
  secao._pinoAberto = document.activeElement;
  card.querySelector("[data-relevo-fechar]").focus();
}

function fecharCard(secao) {
  const card = secao.querySelector(".relevo-card");
  if (!card || card.hidden) return;
  card.hidden = true;
  if (secao._pinoAberto && secao._pinoAberto.focus) secao._pinoAberto.focus();
}

for (const secao of document.querySelectorAll("[data-relevo]")) ligarControles(secao);
