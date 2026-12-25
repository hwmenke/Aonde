/*
 * Globo de rotas (home) e banner plano origem→destino (/voos/:rota).
 * Three.js vendored (data-three). Sem CDN. Land dots: Natural Earth 110m.
 */
const DPR_MAX = 1.75;
const RAIO = 1.12;
const HUBS = new Set(["GRU", "GIG", "CGH", "BSB", "CNF", "REC", "SSA", "FOR"]);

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
    .then((dados) =>
      Promise.all([
        import(threeUrl),
        dados.land ? fetch(dados.land).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null),
      ]).then(([THREE, land]) => iniciar(THREE, secao, dados, land))
    )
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

function unpackLand(land) {
  if (!land || !Array.isArray(land.dots)) return [];
  const scale = land.scale || 100;
  const out = [];
  for (let i = 0; i + 1 < land.dots.length; i += 2) {
    out.push([land.dots[i] / scale, land.dots[i + 1] / scale]);
  }
  return out;
}

function arcoEsferico(THREE, a, b, altura = 0.32, n = 64) {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const dist = a.distanceTo(b);
  mid.normalize().multiplyScalar(RAIO + altura * (0.5 + dist * 0.4));
  return new THREE.QuadraticBezierCurve3(a, mid, b);
}

function tuboBrilhante(THREE, curve, segs, raio, cor, opac) {
  const geo = new THREE.TubeGeometry(curve, segs, raio, 8, false);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(cor),
    transparent: true,
    opacity: opac,
    depthWrite: false,
  });
  return new THREE.Mesh(geo, mat);
}

function makePlane(THREE, cor) {
  const g = new THREE.BufferGeometry();
  const s = 0.045;
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        s * 1.6, 0, 0,
        -s, s * 0.55, 0,
        -s, -s * 0.55, 0,
        -s * 0.2, 0, 0,
        -s * 1.1, s * 0.95, 0,
        -s * 0.55, 0, 0,
        -s * 0.2, 0, 0,
        -s * 1.1, -s * 0.95, 0,
        -s * 0.55, 0, 0,
      ],
      3
    )
  );
  g.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(cor), side: THREE.DoubleSide }));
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

  const lime = lerCor("--lime-2", "#a3e635");
  const limeEscuro = lerCor("--lime", "#84cc16");

  const renderer = new THREE.WebGLRenderer({
    canvas: tela,
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 20);
  camera.position.set(0.05, 0.12, 2.85);

  const raiz = new THREE.Group();
  // América do Sul de frente (lon ≈ −50°).
  raiz.rotation.y = (-50 * Math.PI) / 180;
  raiz.rotation.x = (8 * Math.PI) / 180;
  scene.add(raiz);

  scene.add(new THREE.AmbientLight(0xffffff, 0.9));

  // Oceano escuro (sem wireframe) — contraste para a terra pontilhada.
  const oceano = new THREE.Mesh(
    new THREE.SphereGeometry(RAIO * 0.992, 64, 64),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color("#071208"),
      transparent: true,
      opacity: 0.55,
    })
  );
  raiz.add(oceano);

  // Atmosfera / rim.
  const atm = new THREE.Mesh(
    new THREE.SphereGeometry(RAIO * 1.07, 48, 48),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(lime),
      transparent: true,
      opacity: 0.2,
      side: THREE.BackSide,
      depthWrite: false,
    })
  );
  raiz.add(atm);

  const landPts = unpackLand(land);
  if (landPts.length) {
    const pos = new Float32Array(landPts.length * 3);
    for (let i = 0; i < landPts.length; i++) {
      const v = latLonParaVec(THREE, landPts[i][0], landPts[i][1], RAIO * 1.005);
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
          color: new THREE.Color(lime),
          size: 0.03,
          sizeAttenuation: true,
          transparent: true,
          opacity: 1,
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
    const curve = arcoEsferico(THREE, a, b, 0.3 + (idx % 3) * 0.04, 56);

    // Glow largo + núcleo fino (lime + branco).
    grupoArcos.add(tuboBrilhante(THREE, curve, 56, 0.018, lime, 0.3));
    grupoArcos.add(tuboBrilhante(THREE, curve, 56, 0.007, "#ffffff", 0.85));
    grupoArcos.add(tuboBrilhante(THREE, curve, 56, 0.0045, lime, 1));

    if (rota.href) {
      const hit = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 40, 0.032, 6, false),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hit.userData.href = comPagina(rota.href, pagina);
      grupoArcos.add(hit);
      hitMeshes.push(hit);
    }

    addHub(THREE, raiz, a, lime, HUBS.has(rota.o), pulsos, hubsVistos, rota.o);
    addHub(THREE, raiz, b, "#ffffff", false, pulsos, hubsVistos, rota.d);

    const plane = makePlane(THREE, lime);
    raiz.add(plane);
    // Cauda cometa (pontos).
    const trailN = 14;
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(trailN * 3), 3));
    const trail = new THREE.Points(
      trailGeo,
      new THREE.PointsMaterial({
        color: new THREE.Color(lime),
        size: 0.02,
        transparent: true,
        opacity: 0.7,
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
      t: (idx * 0.13) % 1,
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
  const baseY = (-50 * Math.PI) / 180;
  const baseX = (8 * Math.PI) / 180;

  function tamanho() {
    const w = Math.max(1, palco.clientWidth);
    const h = Math.max(1, palco.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_MAX));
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

    // América do Sul de frente, com oscilação leve (não gira o globo inteiro).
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
      v.mesh.lookAt(p2);
      const arr = v.trail.geometry.attributes.position.array;
      for (let i = 0; i < v.trailN; i++) {
        const tt = (v.t - i * 0.018 + 1) % 1;
        const q = v.curve.getPointAt(tt);
        arr[i * 3] = q.x;
        arr[i * 3 + 1] = q.y;
        arr[i * 3 + 2] = q.z;
      }
      v.trail.geometry.attributes.position.needsUpdate = true;
    }

    for (const p of pulsos) {
      const s = 1 + (Math.sin(agora * 0.003 + p.phase) * 0.5 + 0.5) * 0.85;
      p.ring.scale.setScalar(s);
      p.ring.material.opacity = 0.35 * (1.4 - s * 0.55);
    }

    atm.material.opacity = 0.12 + Math.sin(agora * 0.001) * 0.03;
    renderer.render(scene, camera);
  }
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

function addHub(THREE, raiz, pos, cor, pulse, pulsos, vistos, code) {
  if (vistos.has(code)) return;
  vistos.add(code);
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(HUBS.has(code) ? 0.028 : 0.016, 12, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(cor) })
  );
  m.position.copy(pos);
  raiz.add(m);
  if (pulse) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.032, 0.042, 24),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(cor),
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.position.copy(pos);
    ring.lookAt(0, 0, 0);
    raiz.add(ring);
    pulsos.push({ ring, phase: Math.random() * Math.PI * 2 });
  }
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
  // Espaço normalizado do banner (preenche a faixa larga).
  const NX = 1.75;
  const NY = 0.92;

  function toXY(lat, lon) {
    return new THREE.Vector3(
      ((lon - midLon) / halfLon) * NX,
      ((lat - midLat) / halfLat) * NY,
      0
    );
  }

  const renderer = new THREE.WebGLRenderer({
    canvas: tela,
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-NX * 1.05, NX * 1.05, NY * 1.15, -NY * 1.15, 0.1, 40);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);

  const raiz = new THREE.Group();
  scene.add(raiz);

  const landPts = unpackLand(land).filter(
    ([lat, lon]) =>
      lat > midLat - halfLat * 1.2 &&
      lat < midLat + halfLat * 1.2 &&
      lon > midLon - halfLon * 1.2 &&
      lon < midLon + halfLon * 1.2
  );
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
          size: 0.045,
          sizeAttenuation: true,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        })
      )
    );
  }

  const a = toXY(latO, lonO);
  const b = toXY(latD, lonD);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  mid.y += Math.max(0.28, a.distanceTo(b) * 0.22);
  const curve = new THREE.QuadraticBezierCurve3(a, mid, b);

  raiz.add(tuboBrilhante(THREE, curve, 72, 0.045, lime, 0.35));
  raiz.add(tuboBrilhante(THREE, curve, 72, 0.018, "#ffffff", 0.95));
  raiz.add(tuboBrilhante(THREE, curve, 72, 0.011, lime, 1));

  const hubO = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 14, 14),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(lime) })
  );
  hubO.position.copy(a);
  raiz.add(hubO);
  const hubD = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 14, 14),
    new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffffff") })
  );
  hubD.position.copy(b);
  raiz.add(hubD);

  const plane = makePlane(THREE, lime);
  plane.scale.setScalar(4.2);
  raiz.add(plane);

  const trailN = 18;
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(trailN * 3), 3));
  const trail = new THREE.Points(
    trailGeo,
    new THREE.PointsMaterial({
      color: new THREE.Color(lime),
      size: 0.05,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      sizeAttenuation: true,
    })
  );
  raiz.add(trail);

  const uiO = secao.querySelector(".rota-banner-iata--o");
  const uiD = secao.querySelector(".rota-banner-iata--d");
  const uiDist = secao.querySelector(".rota-banner-dist");
  const camL = camera.left;
  const camR = camera.right;
  const camT = camera.top;
  const camB = camera.bottom;
  function posUi() {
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
    place(uiO, a, 8);
    place(uiD, b, 8);
    place(uiDist, mid, -6);
  }

  if (fallback) fallback.hidden = true;
  tela.hidden = false;
  secao.classList.add("voos3d--vivo");

  let animId = 0;
  let visivel = true;
  let paginaVisivel = document.visibilityState !== "hidden";
  let ultimo = performance.now();
  let t = 0;

  function tamanho() {
    const w = Math.max(1, palco.clientWidth);
    const h = Math.max(1, palco.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_MAX));
    renderer.setSize(w, h, false);
    // Mantém o espaço normalizado; só ajusta o aspecto da câmera.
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
    const dt = Math.min(0.05, (agora - ultimo) / 1000);
    ultimo = agora;
    t = (t + dt * 0.22) % 1;
    const p = curve.getPointAt(t);
    const p2 = curve.getPointAt(Math.min(0.999, t + 0.02));
    plane.position.copy(p);
    plane.position.z = 0.1;
    plane.lookAt(p2.x, p2.y, 0.1);
    const arr = trail.geometry.attributes.position.array;
    for (let i = 0; i < trailN; i++) {
      const tt = (t - i * 0.015 + 1) % 1;
      const q = curve.getPointAt(tt);
      arr[i * 3] = q.x;
      arr[i * 3 + 1] = q.y;
      arr[i * 3 + 2] = 0.05;
    }
    trail.geometry.attributes.position.needsUpdate = true;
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

  secao._voos3dDispose = () => {
    cancelAnimationFrame(animId);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    renderer.dispose();
  };
}

function comPagina(href, pagina) {
  if (!href) return href;
  if (!pagina || !/^\/[A-Za-z0-9/_-]{0,80}$/.test(pagina)) return href;
  const sep = href.includes("?") ? "&" : "?";
  return `${href}${sep}pagina=${encodeURIComponent(pagina)}`;
}
