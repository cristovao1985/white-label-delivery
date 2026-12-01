export interface Point {
  lat: number;
  lng: number;
}

/** Distância em linha reta (km). */
export function haversineKm(a: Point, b: Point) {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Pelas ruas o caminho é maior que a linha reta. Fator médio usado só para estimar
 * os km (a ordem das paradas não depende dele).
 */
export const ROAD_FACTOR = 1.3;

/** Comprimento do percurso: loja → paradas na ordem dada (→ loja, se roundTrip). */
export function tourKm(start: Point, stops: Point[], roundTrip: boolean) {
  let km = 0;
  let prev = start;
  for (const p of stops) {
    km += haversineKm(prev, p);
    prev = p;
  }
  if (roundTrip && stops.length) km += haversineKm(prev, start);
  return km;
}

/**
 * Melhor ordem de entrega saindo da loja e voltando a ela (o entregador volta para a próxima rota).
 * Vizinho mais próximo para começar + 2-opt (desfaz cruzamentos) até não melhorar mais.
 * Rotas de delivery têm poucas paradas (até 30), então isso chega no ótimo ou muito perto, em milissegundos.
 * Devolve os índices de `stops` na ordem de visita.
 */
export function optimizeTour(start: Point, stops: Point[]): number[] {
  const n = stops.length;
  if (n <= 1) return stops.map((_, i) => i);

  // pontos: 0 = loja, 1..n = paradas
  const pts = [start, ...stops];
  const d = pts.map((a) => pts.map((b) => haversineKm(a, b)));

  // vizinho mais próximo
  const tour = [0];
  const left = new Set(stops.map((_, i) => i + 1));
  while (left.size) {
    const last = tour[tour.length - 1];
    let best = -1;
    for (const j of left) if (best === -1 || d[last][j] < d[last][best]) best = j;
    tour.push(best);
    left.delete(best);
  }
  tour.push(0); // volta para a loja

  // 2-opt: inverte trechos enquanto encurtar o percurso
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 1000) {
    improved = false;
    for (let i = 1; i < tour.length - 2; i++) {
      for (let k = i + 1; k < tour.length - 1; k++) {
        const a = tour[i - 1];
        const b = tour[i];
        const c = tour[k];
        const e = tour[k + 1];
        if (d[a][c] + d[b][e] < d[a][b] + d[c][e] - 1e-9) {
          tour.splice(i, k - i + 1, ...tour.slice(i, k + 1).reverse());
          improved = true;
        }
      }
    }
  }

  // a volta tem o mesmo tamanho nos dois sentidos; escolhe o que entrega tudo mais cedo
  // (menor caminho até a última parada: quem está perto da loja recebe primeiro)
  const order = tour.slice(1, -1).map((i) => i - 1);
  const reversed = [...order].reverse();
  const open = (o: number[]) => tourKm(start, o.map((i) => stops[i]), false);
  return open(reversed) < open(order) - 1e-9 ? reversed : order;
}
