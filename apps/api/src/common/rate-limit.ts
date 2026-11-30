import { HttpException, HttpStatus } from '@nestjs/common';

/** Limite simples em memória (por IP, e-mail…): evita enxurrada e tentativa de senha. */
export function limiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= max) throw new HttpException('Muitas tentativas. Tente de novo mais tarde.', HttpStatus.TOO_MANY_REQUESTS);
    list.push(now);
    hits.set(key, list);
    if (hits.size > 10_000) hits.clear();
  };
}
