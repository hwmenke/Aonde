/** Coordenadas aproximadas (lat, lon) dos aeroportos do catálogo + hubs. */
export const AEROPORTO_COORDS = Object.freeze({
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
});

/** Distância ortodrômica em km (arredondada). */
export function distanciaKm(origem, destino) {
  const a = AEROPORTO_COORDS[String(origem || "").toUpperCase()];
  const b = AEROPORTO_COORDS[String(destino || "").toUpperCase()];
  if (!a || !b) return null;
  const R = 6371;
  const toR = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toR;
  const dLon = (b[1] - a[1]) * toR;
  const lat1 = a[0] * toR;
  const lat2 = b[0] * toR;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}
