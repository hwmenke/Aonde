/*
 * Globo de rotas (home) e banner plano origem→destino (/voos/:rota).
 * Three.js vendored (data-three). Sem CDN. Land: Natural Earth 110m
 * (máscara 1-bit + costas + pontos). Lazy, DPR cap, context-loss, reduced-motion.
 */
const DPR_MAX = 1.5;
const DPR_MOBILE = 1.25;
const RAIO = 1.12;
const HUBS = new Set(["GRU", "GIG", "CGH", "BSB", "CNF", "REC", "SSA", "FOR"]);
const SENTINEL = 32767;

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
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  const recuar = () => {
    secao.classList.add("voos3d--plano");
    secao.classList.remove("voos3d--vivo");
    if (typeof secao._voos3dDispose === "function") {
      try {
        secao._voos3dDispose();
      } catch {
        /* noop */
      }
      secao._voos3dDispose = null;
    }
  };
  const onMq = () => {
    if (mq.matches) recuar();
  };
  if (mq.addEventListener) mq.addEventListener("change", onMq);
  else if (mq.addListener) mq.addListener(onMq);

  if (mq.matches || globoOcultoNoMobile(secao) || !temWebGL()) {
    secao.classList.add("voos3d--plano");
    return Promise.resolve();
  }
  const dadosUrl = secao.dataset.dados;
  const threeUrl = secao.dataset.three;
  if (!dadosUrl || !threeUrl) {
    secao.classList.add("voos3d--plano");
    return Promise.resolve();
  }
  return buscar(dadosUrl)
    .then((r) => {
      if (!r.ok) throw new Error("dados");
      return r.json();
    })
    .then((dados) =>
      esperarOcio().then(() =>
        Promise.all([
          import(threeUrl),
          dados.land ? buscar(dados.land).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null),
        ]).then(([THREE, land]) => iniciar(THREE, secao, dados, land))
      )
    )
    .catch(() => {
      secao.classList.add("voos3d--plano");
    });
}

function globoOcultoNoMobile(secao) {
  return (secao.dataset.modo || "globo") === "globo" && window.matchMedia("(max-width: 900px)").matches;
}

function qualidade() {
  const save = navigator.connection && navigator.connection.saveData;
  const cores = navigator.hardwareConcurrency || 8;
  const mobile =
    window.matchMedia("(max-width: 900px)").matches ||
    (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
  const baixo = !!(save || cores <= 4 || mobile);
  return {
    baixo,
    mobile,
    dpr: Math.min(window.devicePixelRatio || 1, baixo ? DPR_MOBILE : DPR_MAX),
    antialias: !baixo,
    esfera: baixo ? 32 : 48,
    tuboRad: baixo ? 5 : 8,
    tuboSeg: baixo ? 40 : 56,
    fps: baixo ? 30 : 60,
  };
}

function buscar(url) {
  try {
    return fetch(url, { priority: "low" });
  } catch {
    return fetch(url);
  }
}

function esperarOcio() {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(() => resolve(), { timeout: 280 });
    } else {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    }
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

function unpackLand(land) {
  if (!land || !Array.isArray(land.dots)) return [];
  const scale = land.scale || 100;
  const out = [];
  for (let i = 0; i + 1 < land.dots.length; i += 2) {
    out.push([land.dots[i] / scale, land.dots[i + 1] / scale]);
  }
  return out;
}

function unpackCoasts(land) {
  if (!land || !Array.isArray(land.coasts)) return [];
  const scale = land.scale || 100;
  const rings = [];
  let cur = [];
  const arr = land.coasts;
  for (let i = 0; i < arr.length; ) {
    const v = arr[i];
    if (v === SENTINEL) {
      if (cur.length >= 2) rings.push(cur);
      cur = [];
      i += 1;
      continue;
    }
    if (i + 1 >= arr.length) break;
    cur.push([arr[i] / scale, arr[i + 1] / scale]);
    i += 2;
  }
  if (cur.length >= 2) rings.push(cur);
  return rings;
}

function texturaMascara(THREE, land) {
  const m = land && land.mask;
  if (!m || !m.b64 || !m.w || !m.h) return null;
  let raw;
  try {
    raw = Uint8Array.from(atob(m.b64), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  const w = m.w;
  const h = m.h;
  const n = w * h;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const bit = (raw[i >> 3] >> (7 - (i & 7))) & 1;
    if (!bit) continue;
    const o = i * 4;
    data[o] = 132;
    data[o + 1] = 204;
    data[o + 2] = 22;
    data[o + 3] = 210;
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  tex.flipY = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function pontosDaMascara(land, pred) {
  const m = land && land.mask;
  if (!m || !m.b64 || !m.w || !m.h) return [];
  let raw;
  try {
    raw = Uint8Array.from(atob(m.b64), (c) => c.charCodeAt(0));
  } catch {
    return [];
  }
  const w = m.w;
  const h = m.h;
  const out = [];
  for (let y = 0; y < h; y++) {
    const lat = 90 - ((y + 0.5) * 180) / h;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!((raw[i >> 3] >> (7 - (i & 7))) & 1)) continue;
      const lon = -180 + ((x + 0.5) * 360) / w;
      if (pred && !pred(lat, lon)) continue;
      out.push([lat, lon]);
    }
  }
  return out;
}

function linhasCosta(THREE, rings, cor, r, toVec) {
  const positions = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      const a = toVec(ring[i][0], ring[i][1], r);
      const b = toVec(ring[i + 1][0], ring[i + 1][1], r);
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({
      color: new THREE.Color(cor),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    })
  );
}

function pontosCosta(THREE, rings, cor, size, toVec, r) {
  const pos = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const v = toVec(ring[i][0], ring[i][1], r);
      pos.push(v.x, v.y, v.z);
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      color: new THREE.Color(cor),
      size,
      sizeAttenuation: true,
      transparent: true,
      opacity: 1,
      depthWrite: false,
    })
  );
}

function arcoEsferico(THREE, a, b, altura = 0.32, n = 64) {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const dist = a.distanceTo(b);
  mid.normalize().multiplyScalar(RAIO + altura * (0.5 + dist * 0.4));
  return new THREE.QuadraticBezierCurve3(a, mid, b);
}

function tuboBrilhante(THREE, curve, segs, raio, cor, opac, radial) {
  const geo = new THREE.TubeGeometry(curve, segs, raio, radial || 8, false);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(cor),
    transparent: true,
    opacity: opac,
    depthWrite: false,
  });
  return new THREE.Mesh(geo, mat);
}

function canvasRadial(cor, tam, inner) {
  const c = document.createElement("canvas");
  c.width = tam;
  c.height = tam;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(tam / 2, tam / 2, inner, tam / 2, tam / 2, tam / 2 - 1);
  g.addColorStop(0, "rgba(255,255,255,0.95)");
  g.addColorStop(0.28, cor);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, tam, tam);
  return c;
}

function spriteHalo(THREE, cor, tam) {
  const tex = new THREE.CanvasTexture(canvasRadial(cor, 64, 1));
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.88 })
  );
  s.scale.set(tam, tam, 1);
  return s;
}

/** Avião sempre de frente à câmera (sprite) — legível em frame estático. */
function makePlane(THREE, cor, escala = 1) {
  const grupo = new THREE.Group();
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 160;
  const ctx = c.getContext("2d");
  ctx.translate(80, 80);
  ctx.shadowColor = cor;
  ctx.shadowBlur = 12;
  ctx.fillStyle = "#f7ffe8";
  ctx.strokeStyle = cor;
  ctx.lineWidth = 5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(54, 0);
  ctx.lineTo(-16, 18);
  ctx.lineTo(-6, 6);
  ctx.lineTo(-34, 6);
  ctx.lineTo(-42, 24);
  ctx.lineTo(-54, 24);
  ctx.lineTo(-44, 0);
  ctx.lineTo(-54, -24);
  ctx.lineTo(-42, -24);
  ctx.lineTo(-34, -6);
  ctx.lineTo(-6, -6);
  ctx.lineTo(-16, -18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = cor;
  ctx.beginPath();
  ctx.arc(22, 0, 4.5, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })
  );
  sprite.scale.set(0.3 * escala, 0.3 * escala, 1);
  const halo = spriteHalo(THREE, cor, 0.38 * escala);
  halo.material.opacity = 0.7;
  grupo.add(halo, sprite);
  grupo.userData.sprite = sprite;
  return grupo;
}

function orientarAviao(mesh, a, b) {
  const sprite = mesh.userData.sprite;
  if (sprite) sprite.material.rotation = Math.atan2(b.y - a.y, b.x - a.x);
}

function addHub(THREE, raiz, pos, cor, pulse, pulsos, vistos, code, escala = 1) {
  if (vistos.has(code)) return;
  vistos.add(code);
  const hub = HUBS.has(code);
  const g = new THREE.Group();
  g.position.copy(pos);
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry((hub ? 0.05 : 0.034) * escala, 12, 12),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(cor),
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    })
  );
  const core = new THREE.Mesh(
    new THREE.SphereGeometry((hub ? 0.026 : 0.018) * escala, 12, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffffff") })
  );
  const rim = new THREE.Mesh(
    new THREE.SphereGeometry((hub ? 0.032 : 0.022) * escala, 12, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(cor) })
  );
  g.add(halo, rim, core);
  raiz.add(g);
  if (pulse) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.038 * escala, 0.052 * escala, 28),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(cor),
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.position.copy(pos);
    ring.lookAt(0, 0, 0);
    raiz.add(ring);
    pulsos.push({ ring, phase: Math.random() * Math.PI * 2, escala });
  }
}

function rendererComum(THREE, tela, q) {
  const renderer = new THREE.WebGLRenderer({
    canvas: tela,
    antialias: q.antialias,
    alpha: true,
    powerPreference: "low-power",
    failIfMajorPerformanceCaveat: false,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  return renderer;
}

function protegerContexto(tela, secao, fallback, parar) {
  function onLost(e) {
    e.preventDefault();
    parar();
    secao.classList.add("voos3d--plano");
    secao.classList.remove("voos3d--vivo");
    if (fallback) fallback.hidden = false;
    tela.hidden = true;
  }
  tela.addEventListener("webglcontextlost", onLost);
  return () => tela.removeEventListener("webglcontextlost", onLost);
}

function iniciar(THREE, secao, dados, land) {
  const modo = secao.dataset.modo || "globo";
  if (modo === "arco") return iniciarArco(THREE, secao, land);
  return iniciarGlobo(THREE, secao, dados, land);
}

function iniciarGlobo(THREE, secao, dados, land) {
  const tela = secao.querySelector(".voos3d-tela");
  const palco = secao.querySelector(".voos3d-palco");
  const fallback = secao.querySelector(".voos3d-fallback");
  if (!tela || !palco) {
    secao.classList.add("voos3d--plano");
    return;
  }

  const q = qualidade();
  const lime = lerCor("--lime-2", "#a3e635");
  const limeEscuro = lerCor("--lime", "#84cc16");

  const renderer = rendererComum(THREE, tela, q);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 20);
  camera.position.set(0.05, 0.12, 2.85);

  const raiz = new THREE.Group();
  raiz.rotation.y = (-50 * Math.PI) / 180;
  raiz.rotation.x = (8 * Math.PI) / 180;
  scene.add(raiz);
  scene.add(new THREE.AmbientLight(0xffffff, 0.9));

  const oceano = new THREE.Mesh(
    new THREE.SphereGeometry(RAIO * 0.992, q.esfera, q.esfera),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#06100a"),
      transparent: true,
      opacity: 0.86,
    })
  );
  raiz.add(oceano);

  const texLand = texturaMascara(THREE, land);
  if (texLand) {
    raiz.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(RAIO * 1.003, q.esfera, q.esfera),
        new THREE.MeshBasicMaterial({
          map: texLand,
          transparent: true,
          opacity: 1,
          depthWrite: false,
        })
      )
    );
  }

  const atm = new THREE.Mesh(
    new THREE.SphereGeometry(RAIO * 1.07, Math.max(24, q.esfera - 8), Math.max(24, q.esfera - 8)),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(lime),
      transparent: true,
      opacity: 0.34,
      side: THREE.BackSide,
      depthWrite: false,
    })
  );
  raiz.add(atm);

  const toVec = (lat, lon, r) => latLonParaVec(THREE, lat, lon, r);
  const coasts = unpackCoasts(land);
  const costaLinha = linhasCosta(THREE, coasts, "#ecfccb", RAIO * 1.01, toVec);
  if (costaLinha) raiz.add(costaLinha);
  const costaPts = pontosCosta(THREE, coasts, lime, 0.028, toVec, RAIO * 1.012);
  if (costaPts) raiz.add(costaPts);

  const landPts = unpackLand(land);
  if (landPts.length) {
    const pos = new Float32Array(landPts.length * 3);
    for (let i = 0; i < landPts.length; i++) {
      const v = latLonParaVec(THREE, landPts[i][0], landPts[i][1], RAIO * 1.006);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    raiz.add(
      new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          color: new THREE.Color(limeEscuro),
          size: 0.022,
          sizeAttenuation: true,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
        })
      )
    );
  }

  const rotas = (Array.isArray(dados.rotas) ? dados.rotas : []).filter((r) => COORDS[r.o] && COORDS[r.d]);
  const pagina = secao.dataset.pagina || "/";
  const grupoArcos = new THREE.Group();
  raiz.add(grupoArcos);
  const hitMeshes = [];
  const viajantes = [];
  const pulsos = [];
  const hubsVistos = new Set();

  rotas.forEach((rota, idx) => {
    const [latO, lonO] = COORDS[rota.o];
    const [latD, lonD] = COORDS[rota.d];
    const a = latLonParaVec(THREE, latO, lonO);
    const b = latLonParaVec(THREE, latD, lonD);
    const curve = arcoEsferico(THREE, a, b, 0.3 + (idx % 3) * 0.04, q.tuboSeg);

    grupoArcos.add(tuboBrilhante(THREE, curve, q.tuboSeg, 0.024, lime, 0.32, q.tuboRad));
    grupoArcos.add(tuboBrilhante(THREE, curve, q.tuboSeg, 0.01, "#ffffff", 0.92, q.tuboRad));
    grupoArcos.add(tuboBrilhante(THREE, curve, q.tuboSeg, 0.006, lime, 1, q.tuboRad));

    if (rota.href) {
      const hit = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 32, 0.04, 6, false),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hit.userData.href = comPagina(rota.href, pagina);
      grupoArcos.add(hit);
      hitMeshes.push(hit);
    }

    addHub(THREE, raiz, a, lime, HUBS.has(rota.o), pulsos, hubsVistos, rota.o);
    addHub(THREE, raiz, b, "#ffffff", false, pulsos, hubsVistos, rota.d);

    if (idx >= 5) return;
    const plane = makePlane(THREE, lime, 1.15);
    raiz.add(plane);
    const trailN = 10;
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(trailN * 3), 3));
    const trail = new THREE.Points(
      trailGeo,
      new THREE.PointsMaterial({
        color: new THREE.Color(lime),
        size: 0.028,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        sizeAttenuation: true,
      })
    );
    raiz.add(trail);
    viajantes.push({
      mesh: plane,
      trail,
      trailN,
      curve,
      t: (0.38 + idx * 0.17) % 1,
      vel: 0.07 + (idx % 5) * 0.012,
    });
  });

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
  let ultimoDraw = 0;
  const minFrame = 1000 / q.fps;
  const baseY = (-50 * Math.PI) / 180;
  const baseX = (8 * Math.PI) / 180;

  function tamanho() {
    const w = Math.max(1, palco.clientWidth);
    const h = Math.max(1, palco.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.baixo ? DPR_MOBILE : DPR_MAX));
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
    if (agora - ultimoDraw < minFrame - 0.5) return;
    ultimoDraw = agora;
    const dt = Math.min(0.05, (agora - ultimo) / 1000);
    ultimo = agora;

    raiz.rotation.y = baseY + Math.sin(agora * 0.00025) * 0.12;
    pointer.x += (pointer.alvoX - pointer.x) * 0.06;
    pointer.y += (pointer.alvoY - pointer.y) * 0.06;
    raiz.rotation.x = baseX + pointer.y * 0.14;
    camera.position.x = 0.05 + pointer.x * 0.22;
    camera.lookAt(0, -0.05, 0);

    for (const v of viajantes) {
      v.t = (v.t + v.vel * dt) % 1;
      const p = v.curve.getPointAt(v.t);
      const t2 = Math.min(0.999, v.t + 0.02);
      const p2 = v.curve.getPointAt(t2);
      v.mesh.position.copy(p);
      orientarAviao(v.mesh, p, p2);
      const arr = v.trail.geometry.attributes.position.array;
      for (let i = 0; i < v.trailN; i++) {
        const tt = (v.t - i * 0.016 + 1) % 1;
        const qq = v.curve.getPointAt(tt);
        arr[i * 3] = qq.x;
        arr[i * 3 + 1] = qq.y;
        arr[i * 3 + 2] = qq.z;
      }
      v.trail.geometry.attributes.position.needsUpdate = true;
    }

    for (const p of pulsos) {
      const s = 1 + (Math.sin(agora * 0.003 + p.phase) * 0.5 + 0.5) * 0.85;
      p.ring.scale.setScalar(s);
      p.ring.material.opacity = 0.5 * (1.4 - s * 0.55);
    }

    atm.material.opacity = 0.28 + Math.sin(agora * 0.001) * 0.04;
    renderer.render(scene, camera);
  }
  camera.lookAt(0, -0.05, 0);
  for (const v of viajantes) {
    const p = v.curve.getPointAt(v.t);
    const p2 = v.curve.getPointAt(Math.min(0.999, v.t + 0.02));
    v.mesh.position.copy(p);
    orientarAviao(v.mesh, p, p2);
  }
  renderer.render(scene, camera);
  animId = requestAnimationFrame(frame);

  function onPointer(e) {
    const rect = tela.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointer.alvoX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.alvoY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
  }

  function onClick(e) {
    if (!hitMeshes.length) return;
    const rect = tela.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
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
    mouse.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    raycaster.setFromCamera(mouse, camera);
    tela.style.cursor = raycaster.intersectObjects(hitMeshes, false).length ? "pointer" : "default";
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
  palco.addEventListener("pointermove", onPointer, { passive: true });
  tela.addEventListener("click", onClick);
  tela.addEventListener("pointermove", onMoveCursor, { passive: true });

  const soltarContexto = protegerContexto(tela, secao, fallback, () => cancelAnimationFrame(animId));

  secao._voos3dDispose = () => {
    cancelAnimationFrame(animId);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    palco.removeEventListener("pointermove", onPointer);
    tela.removeEventListener("click", onClick);
    tela.removeEventListener("pointermove", onMoveCursor);
    soltarContexto();
    renderer.dispose();
  };
}

/** Banner: mapa plano zoomado às duas cidades + arco + avião. */
function iniciarArco(THREE, secao, land) {
  const tela = secao.querySelector(".voos3d-tela");
  const palco = secao.querySelector(".voos3d-palco");
  const fallback = secao.querySelector(".voos3d-fallback");
  const o = (secao.dataset.origem || "").toUpperCase();
  const d = (secao.dataset.destino || "").toUpperCase();
  if (!tela || !palco || !COORDS[o] || !COORDS[d]) {
    secao.classList.add("voos3d--plano");
    return;
  }

  const q = qualidade();
  const lime = lerCor("--lime-2", "#a3e635");
  const limeEscuro = lerCor("--lime", "#84cc16");
  const [latO, lonO] = COORDS[o];
  const [latD, lonD] = COORDS[d];

  const midLat = (latO + latD) / 2;
  const midLon = (lonO + lonD) / 2;
  const spanLat = Math.max(14, Math.abs(latD - latO) * 1.2 + 12);
  const spanLon = Math.max(16, Math.abs(lonD - lonO) * 1.2 + 14);
  const halfLon = spanLon / 2;
  const halfLat = spanLat / 2;
  const NX = 1.75;
  const NY = 0.92;

  function toXY(lat, lon) {
    return new THREE.Vector3(((lon - midLon) / halfLon) * NX, ((lat - midLat) / halfLat) * NY, 0);
  }

  const renderer = rendererComum(THREE, tela, q);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-NX * 1.05, NX * 1.05, NY * 1.15, -NY * 1.15, 0.1, 40);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);

  const raiz = new THREE.Group();
  scene.add(raiz);

  const inView = (lat, lon) =>
    lat > midLat - halfLat * 1.25 &&
    lat < midLat + halfLat * 1.25 &&
    lon > midLon - halfLon * 1.25 &&
    lon < midLon + halfLon * 1.25;

  const maskPts = pontosDaMascara(land, inView);
  if (maskPts.length) {
    const pos = new Float32Array(maskPts.length * 3);
    for (let i = 0; i < maskPts.length; i++) {
      const v = toXY(maskPts[i][0], maskPts[i][1]);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = -0.02;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    raiz.add(
      new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          color: new THREE.Color(limeEscuro),
          size: 0.07,
          sizeAttenuation: true,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        })
      )
    );
  }

  const landPts = unpackLand(land).filter(([lat, lon]) => inView(lat, lon));
  if (landPts.length) {
    const pos = new Float32Array(landPts.length * 3);
    for (let i = 0; i < landPts.length; i++) {
      const v = toXY(landPts[i][0], landPts[i][1]);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = 0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    raiz.add(
      new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          color: new THREE.Color(limeEscuro),
          size: 0.04,
          sizeAttenuation: true,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
        })
      )
    );
  }

  const coasts = unpackCoasts(land).filter((ring) => ring.some(([lat, lon]) => inView(lat, lon)));
  const costaLinha = linhasCosta(THREE, coasts, lime, 0, (lat, lon) => toXY(lat, lon));
  if (costaLinha) raiz.add(costaLinha);

  const a = toXY(latO, lonO);
  const b = toXY(latD, lonD);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  mid.y += Math.max(0.28, a.distanceTo(b) * 0.22);
  const curve = new THREE.QuadraticBezierCurve3(a, mid, b);

  raiz.add(tuboBrilhante(THREE, curve, 72, 0.07, lime, 0.28, q.tuboRad));
  raiz.add(tuboBrilhante(THREE, curve, 72, 0.032, lime, 0.45, q.tuboRad));
  raiz.add(tuboBrilhante(THREE, curve, 72, 0.016, "#ffffff", 0.98, q.tuboRad));
  raiz.add(tuboBrilhante(THREE, curve, 72, 0.01, lime, 1, q.tuboRad));

  const pulsos = [];
  const vistos = new Set();
  addHub(THREE, raiz, a, lime, true, pulsos, vistos, o, 1.55);
  addHub(THREE, raiz, b, "#ffffff", true, pulsos, vistos, d, 1.55);
  for (const p of pulsos) p.ring.lookAt(p.ring.position.x, p.ring.position.y, 1);

  const plane = makePlane(THREE, lime, 1.85);
  raiz.add(plane);

  const trailN = 16;
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(trailN * 3), 3));
  const trail = new THREE.Points(
    trailGeo,
    new THREE.PointsMaterial({
      color: new THREE.Color(lime),
      size: 0.07,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      sizeAttenuation: true,
    })
  );
  raiz.add(trail);

  const uiO = secao.querySelector(".rota-banner-iata--o");
  const uiD = secao.querySelector(".rota-banner-iata--d");
  const uiDist = secao.querySelector(".rota-banner-dist");
  let camL = camera.left;
  let camR = camera.right;
  let camT = camera.top;
  let camB = camera.bottom;
  function posUi() {
    camL = camera.left;
    camR = camera.right;
    camT = camera.top;
    camB = camera.bottom;
    const map = (v) => ({
      x: ((v.x - camL) / (camR - camL)) * 100,
      y: ((camT - v.y) / (camT - camB)) * 100,
    });
    const place = (el, v, dy = 0) => {
      if (!el) return;
      const p = map(v);
      el.style.position = "absolute";
      el.style.left = `${p.x}%`;
      el.style.top = `${Math.min(90, Math.max(8, p.y + dy))}%`;
      el.style.right = "auto";
      el.style.bottom = "auto";
      el.style.margin = "0";
      el.style.transform = "translate(-50%, -50%)";
    };
    place(uiO, a, 10);
    place(uiD, b, 10);
    place(uiDist, mid, -8);
  }

  if (fallback) fallback.hidden = true;
  tela.hidden = false;
  secao.classList.add("voos3d--vivo");

  let animId = 0;
  let visivel = true;
  let paginaVisivel = document.visibilityState !== "hidden";
  let ultimo = performance.now();
  let ultimoDraw = 0;
  const minFrame = 1000 / q.fps;
  let t = 0.42;

  function tamanho() {
    const w = Math.max(1, palco.clientWidth);
    const h = Math.max(1, palco.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.baixo ? DPR_MOBILE : DPR_MAX));
    renderer.setSize(w, h, false);
    const aspect = w / Math.max(1, h);
    const viewH = NY * 1.15;
    const viewW = Math.max(NX * 1.05, viewH * aspect);
    camera.left = -viewW;
    camera.right = viewW;
    camera.top = viewH;
    camera.bottom = -viewH;
    camera.updateProjectionMatrix();
    posUi();
  }
  tamanho();

  function frame(agora) {
    animId = requestAnimationFrame(frame);
    if (!visivel || !paginaVisivel) {
      ultimo = agora;
      return;
    }
    if (agora - ultimoDraw < minFrame - 0.5) return;
    ultimoDraw = agora;
    const dt = Math.min(0.05, (agora - ultimo) / 1000);
    ultimo = agora;
    t = (t + dt * 0.22) % 1;
    const p = curve.getPointAt(t);
    const p2 = curve.getPointAt(Math.min(0.999, t + 0.02));
    plane.position.copy(p);
    plane.position.z = 0.12;
    orientarAviao(plane, p, p2);
    const arr = trail.geometry.attributes.position.array;
    for (let i = 0; i < trailN; i++) {
      const tt = (t - i * 0.014 + 1) % 1;
      const qq = curve.getPointAt(tt);
      arr[i * 3] = qq.x;
      arr[i * 3 + 1] = qq.y;
      arr[i * 3 + 2] = 0.06;
    }
    trail.geometry.attributes.position.needsUpdate = true;
    for (const pulso of pulsos) {
      const s = 1 + (Math.sin(agora * 0.003 + pulso.phase) * 0.5 + 0.5) * 0.7;
      pulso.ring.scale.setScalar(s);
      pulso.ring.material.opacity = 0.55 * (1.35 - s * 0.5);
    }
    renderer.render(scene, camera);
  }
  {
    const p = curve.getPointAt(t);
    const p2 = curve.getPointAt(Math.min(0.999, t + 0.02));
    plane.position.copy(p);
    plane.position.z = 0.12;
    orientarAviao(plane, p, p2);
    renderer.render(scene, camera);
  }
  animId = requestAnimationFrame(frame);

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
  const soltarContexto = protegerContexto(tela, secao, fallback, () => cancelAnimationFrame(animId));

  secao._voos3dDispose = () => {
    cancelAnimationFrame(animId);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    soltarContexto();
    renderer.dispose();
  };
}

function comPagina(href, pagina) {
  if (!href) return href;
  if (!pagina || !/^\/[A-Za-z0-9/_-]{0,80}$/.test(pagina)) return href;
  const sep = href.includes("?") ? "&" : "?";
  return `${href}${sep}pagina=${encodeURIComponent(pagina)}`;
}
