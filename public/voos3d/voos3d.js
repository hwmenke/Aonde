/*
 * Globo de rotas (home) e arco origem→destino (/voos/:rota).
 * Three.js vendored (data-three). Sem CDN. Decorativo + links reais do catálogo.
 */
const DPR_MAX = 1.75;
const RAIO = 1.15;

/** Coordenadas aproximadas dos aeroportos do catálogo evergreen (+ hubs). */
const COORDS = {
  GRU: [-23.4356, -46.4731],
  CGH: [-23.6273, -46.6566],
  GIG: [-22.809, -43.2506],
  SDU: [-22.9104, -43.1631],
  REC: [-8.1264, -34.9236],
  BSB: [-15.8697, -47.9208],
  CNF: [-19.6244, -43.9719],
  SSA: [-12.9086, -38.3225],
  FOR: [-3.7763, -38.5326],
  FLN: [-27.6703, -48.5525],
  IGU: [-25.5975, -54.4894],
  FEN: [-3.8546, -32.4233],
  POA: [-29.9939, -51.1711],
  CWB: [-25.5317, -49.1761],
  MCO: [28.4312, -81.3083],
  MIA: [25.7959, -80.287],
  EZE: [-34.8222, -58.5358],
  AEP: [-34.5592, -58.4156],
  SCL: [-33.393, -70.7858],
  BRC: [-41.1512, -71.1575],
  CUZ: [-13.5357, -71.9388],
  LIS: [38.7742, -9.1342],
  MAD: [40.4983, -3.5676],
  JFK: [40.6413, -73.7781],
  MVD: [-34.8384, -56.0308],
  LIM: [-12.0219, -77.1143],
  MAO: [-3.0386, -60.0497],
};

export function montar(secao) {
  const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduzido || !temWebGL()) {
    secao.classList.add("voos3d--plano");
    return Promise.resolve();
  }
  const dadosUrl = secao.dataset.dados;
  const threeUrl = secao.dataset.three;
  if (!dadosUrl || !threeUrl) {
    secao.classList.add("voos3d--plano");
    return Promise.resolve();
  }
  return fetch(dadosUrl)
    .then((r) => {
      if (!r.ok) throw new Error("dados");
      return r.json();
    })
    .then((dados) => import(threeUrl).then((THREE) => iniciar(THREE, secao, dados)))
    .catch(() => {
      secao.classList.add("voos3d--plano");
    });
}

function temWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

function lerCor(nome, reserva) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
  return v || reserva;
}

function latLonParaVec(THREE, lat, lon, r = RAIO) {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lon + 180) * Math.PI) / 180;
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta)
  );
}

function arcoPontos(THREE, a, b, altura = 0.28, n = 48) {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const dist = a.distanceTo(b);
  mid.normalize().multiplyScalar(RAIO + altura * (0.55 + dist * 0.35));
  const curva = new THREE.QuadraticBezierCurve3(a, mid, b);
  return curva.getPoints(n);
}

function iniciar(THREE, secao, dados) {
  const modo = secao.dataset.modo || "globo";
  const tela = secao.querySelector(".voos3d-tela");
  const palco = secao.querySelector(".voos3d-palco");
  const fallback = secao.querySelector(".voos3d-fallback");
  if (!tela || !palco) {
    secao.classList.add("voos3d--plano");
    return;
  }

  const lime = lerCor("--lime-2", "#a3e635");
  const limeEscuro = lerCor("--lime", "#84cc16");
  const fundo = modo === "arco" ? 0x000000 : 0x18181b;

  const renderer = new THREE.WebGLRenderer({
    canvas: tela,
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  renderer.setClearColor(fundo, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(modo === "arco" ? 42 : 38, 1, 0.1, 20);
  if (modo === "arco") {
    camera.position.set(0, 0.55, 2.55);
  } else {
    camera.position.set(0.15, 0.35, 3.05);
  }

  const raiz = new THREE.Group();
  // Americas voltadas para a câmera (Brasil no centro aproximado).
  if (modo === "arco") {
    raiz.rotation.y = (-35 * Math.PI) / 180;
    raiz.rotation.x = (18 * Math.PI) / 180;
  } else {
    raiz.rotation.y = (-48 * Math.PI) / 180;
    raiz.rotation.x = (12 * Math.PI) / 180;
  }
  scene.add(raiz);

  scene.add(new THREE.AmbientLight(0xffffff, 0.85));
  const luz = new THREE.DirectionalLight(0xffffff, 0.55);
  luz.position.set(2, 3, 4);
  scene.add(luz);

  // Esfera pontilhada (continentes estilizados via amostragem).
  const dots = pontosContinente(THREE, modo === "arco" ? 900 : 2200);
  const geoDots = new THREE.BufferGeometry().setFromPoints(dots);
  const matDots = new THREE.PointsMaterial({
    color: new THREE.Color(limeEscuro),
    size: modo === "arco" ? 0.018 : 0.014,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  raiz.add(new THREE.Points(geoDots, matDots));

  // Wireframe suave.
  const wire = new THREE.Mesh(
    new THREE.IcosahedronGeometry(RAIO * 0.995, 2),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(limeEscuro),
      wireframe: true,
      transparent: true,
      opacity: 0.12,
    })
  );
  raiz.add(wire);

  const rotasBrutas = Array.isArray(dados.rotas) ? dados.rotas : [];
  const pagina = secao.dataset.pagina || "/";
  let rotas = rotasBrutas.filter((r) => COORDS[r.o] && COORDS[r.d]);

  if (modo === "arco") {
    const o = (secao.dataset.origem || "").toUpperCase();
    const d = (secao.dataset.destino || "").toUpperCase();
    if (COORDS[o] && COORDS[d]) {
      rotas = [{ o, d, href: secao.dataset.href || "", slug: `${o.toLowerCase()}-${d.toLowerCase()}` }];
    } else {
      secao.classList.add("voos3d--plano");
      renderer.dispose();
      return;
    }
  }

  const grupoArcos = new THREE.Group();
  raiz.add(grupoArcos);
  const hitMeshes = [];
  const viajantes = [];

  for (const rota of rotas) {
    const [latO, lonO] = COORDS[rota.o];
    const [latD, lonD] = COORDS[rota.d];
    const a = latLonParaVec(THREE, latO, lonO);
    const b = latLonParaVec(THREE, latD, lonD);
    const pts = arcoPontos(THREE, a, b, modo === "arco" ? 0.38 : 0.26, modo === "arco" ? 64 : 40);
    const curve = new THREE.CatmullRomCurve3(pts);

    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const lineMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(lime),
      transparent: true,
      opacity: modo === "arco" ? 0.85 : 0.45,
    });
    grupoArcos.add(new THREE.Line(lineGeo, lineMat));

    // Hubs / destinos.
    addPonto(THREE, raiz, a, lime, modo === "arco" ? 0.035 : 0.022);
    addPonto(THREE, raiz, b, limeEscuro, modo === "arco" ? 0.032 : 0.016);

    // Tubo invisível para clique (só no globo).
    if (modo === "globo" && rota.href) {
      const tubo = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 40, 0.028, 5, false),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      tubo.userData.href = comPagina(rota.href, pagina);
      grupoArcos.add(tubo);
      hitMeshes.push(tubo);
    }

    // Partícula viajante.
    const part = new THREE.Mesh(
      new THREE.SphereGeometry(modo === "arco" ? 0.028 : 0.018, 8, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(lime) })
    );
    raiz.add(part);
    viajantes.push({
      mesh: part,
      curve,
      t: Math.random(),
      vel: 0.08 + Math.random() * 0.06,
    });
  }

  if (fallback) fallback.hidden = true;
  tela.hidden = false;
  secao.classList.add("voos3d--vivo");

  const pointer = { x: 0, y: 0, alvoX: 0, alvoY: 0 };
  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let animId = 0;
  let visivel = true;
  let paginaVisivel = document.visibilityState !== "hidden";
  let ultimo = performance.now();

  function tamanho() {
    const w = Math.max(1, palco.clientWidth);
    const h = Math.max(1, palco.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  tamanho();

  function frame(agora) {
    animId = requestAnimationFrame(frame);
    if (!visivel || !paginaVisivel) {
      ultimo = agora;
      return;
    }
    const dt = Math.min(0.05, (agora - ultimo) / 1000);
    ultimo = agora;

    if (modo === "globo") {
      raiz.rotation.y += dt * 0.12;
      pointer.x += (pointer.alvoX - pointer.x) * 0.06;
      pointer.y += (pointer.alvoY - pointer.y) * 0.06;
      raiz.rotation.x = (12 * Math.PI) / 180 + pointer.y * 0.18;
      camera.position.x = 0.15 + pointer.x * 0.25;
      camera.lookAt(0, 0, 0);
    } else {
      // Arco: oscilação leve, sem girar o planeta inteiro.
      raiz.rotation.y = (-35 * Math.PI) / 180 + Math.sin(agora * 0.00035) * 0.08;
      camera.lookAt(0, 0.15, 0);
    }

    for (const v of viajantes) {
      v.t = (v.t + v.vel * dt) % 1;
      const p = v.curve.getPointAt(v.t);
      v.mesh.position.copy(p);
    }

    renderer.render(scene, camera);
  }
  animId = requestAnimationFrame(frame);

  function onPointer(e) {
    const rect = tela.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    pointer.alvoX = nx;
    pointer.alvoY = ny;
  }

  function onClick(e) {
    if (!hitMeshes.length) return;
    const rect = tela.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(hitMeshes, false);
    if (hits.length && hits[0].object.userData.href) {
      window.location.href = hits[0].object.userData.href;
    }
  }

  function onMoveCursor(e) {
    if (!hitMeshes.length) return;
    const rect = tela.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(hitMeshes, false);
    tela.style.cursor = hits.length ? "pointer" : "default";
  }

  const ro = new ResizeObserver(tamanho);
  ro.observe(palco);

  const io = new IntersectionObserver(
    (ents) => {
      for (const ent of ents) visivel = ent.isIntersecting;
    },
    { threshold: 0.05 }
  );
  io.observe(secao);

  function onVis() {
    paginaVisivel = document.visibilityState !== "hidden";
  }
  document.addEventListener("visibilitychange", onVis);

  if (modo === "globo") {
    palco.addEventListener("pointermove", onPointer, { passive: true });
    tela.addEventListener("click", onClick);
    tela.addEventListener("pointermove", onMoveCursor, { passive: true });
  }

  secao._voos3dDispose = () => {
    cancelAnimationFrame(animId);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    palco.removeEventListener("pointermove", onPointer);
    tela.removeEventListener("click", onClick);
    tela.removeEventListener("pointermove", onMoveCursor);
    renderer.dispose();
  };
}

function addPonto(THREE, raiz, pos, cor, r) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(r, 10, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(cor) })
  );
  m.position.copy(pos);
  raiz.add(m);
}

function comPagina(href, pagina) {
  if (!href) return href;
  if (!pagina || !/^\/[A-Za-z0-9/_-]{0,80}$/.test(pagina)) return href;
  const sep = href.includes("?") ? "&" : "?";
  return `${href}${sep}pagina=${encodeURIComponent(pagina)}`;
}

/** Amostragem esparsa de "terra" nas Américas + um pouco da Europa/África. */
function pontosContinente(THREE, n) {
  const out = [];
  let tentativas = 0;
  while (out.length < n && tentativas < n * 40) {
    tentativas++;
    const u = Math.random();
    const v = Math.random();
    const lat = 55 - u * 110; // 55N .. -55S
    const lon = -120 + v * 130; // -120 .. 10
    if (!terraAmericas(lat, lon)) continue;
    out.push(latLonParaVec(THREE, lat, lon, RAIO * 1.002));
  }
  // Preenche o resto com pontos esparsos no oceano (atmosfera).
  while (out.length < n) {
    const lat = 70 - Math.random() * 140;
    const lon = -180 + Math.random() * 360;
    if (Math.random() > 0.08) continue;
    out.push(latLonParaVec(THREE, lat, lon, RAIO * 1.001));
  }
  return out;
}

/** Máscara grosseira (não geográfica) — só aparência. */
function terraAmericas(lat, lon) {
  // América do Norte
  if (lat > 15 && lat < 55 && lon > -130 && lon < -60) {
    if (lon < -100 || lat > 25) return Math.random() > 0.35;
  }
  // América Central / Caribe
  if (lat > 7 && lat < 25 && lon > -100 && lon < -60) return Math.random() > 0.45;
  // América do Sul
  if (lat > -55 && lat < 12 && lon > -82 && lon < -34) {
    const eixo = -60 + (lat + 10) * 0.15;
    if (Math.abs(lon - eixo) < 22 + Math.max(0, -lat) * 0.15) return Math.random() > 0.28;
  }
  // Europa Ocidental / NW África (rotas LIS etc.)
  if (lat > 30 && lat < 52 && lon > -12 && lon < 8) return Math.random() > 0.5;
  if (lat > 10 && lat < 35 && lon > -18 && lon < 0) return Math.random() > 0.7;
  return false;
}
