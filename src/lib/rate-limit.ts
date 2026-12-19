/**
 * Rate limit de janela deslizante, em memória do processo.
 *
 * Escopo desta fatia (achado alto do QA de 18/12/2026): login, registro e
 * checkout público. A Academia roda em instância única no Dokku, então o
 * store em memória é suficiente aqui; restart zera os contadores e uma
 * futura escala para várias instâncias exige store compartilhado
 * (ex.: Redis/Postgres) — limitação declarada, não escondida.
 *
 * IP do cliente: quem chama passa `clientAddress` do Astro. Com
 * `security.allowedDomains` configurado, o Astro só aceita o
 * X-Forwarded-For quando o Host é o domínio permitido; no Dokku o nginx
 * sobrescreve esse header com `$remote_addr` (IP real, sem append), então
 * não dá para forjar o IP pela requisição pública. O container não expõe
 * a porta do app direto para a internet.
 */

export interface RateLimitResult {
  allowed: boolean;
  /** Segundos até a tentativa mais antiga sair da janela (0 se liberado). */
  retryAfterSeconds: number;
  remaining: number;
}

export interface RateLimitRule {
  key: string;
  limit: number;
  windowMs: number;
}

interface Bucket {
  timestamps: number[];
  windowMs: number;
}

const MAX_KEYS_PADRAO = 10_000;

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, Bucket>();

  constructor(private maxKeys: number = MAX_KEYS_PADRAO) {}

  get size(): number {
    return this.buckets.size;
  }

  private pruneBucket(bucket: Bucket, now: number): void {
    const corte = now - bucket.windowMs;
    let i = 0;
    while (i < bucket.timestamps.length && bucket.timestamps[i] <= corte) i++;
    if (i > 0) bucket.timestamps.splice(0, i);
  }

  private pruneAll(now: number): void {
    for (const [key, bucket] of this.buckets) {
      this.pruneBucket(bucket, now);
      if (bucket.timestamps.length === 0) this.buckets.delete(key);
    }
  }

  private ensureCapacity(now: number): void {
    if (this.buckets.size < this.maxKeys) return;
    this.pruneAll(now);
    // Teto de memória: despeja as chaves mais antigas (ordem de inserção).
    while (this.buckets.size >= this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }

  /**
   * Registra uma tentativa se TODAS as regras permitirem (tudo ou nada).
   * Tentativa bloqueada não é registrada: insistir não estende o bloqueio
   * nem vira ferramenta para travar a conta de outra pessoa por mais tempo.
   */
  consumeAll(rules: RateLimitRule[], now: number = Date.now()): RateLimitResult {
    let retryAfterSeconds = 0;
    let remaining = Number.POSITIVE_INFINITY;

    for (const rule of rules) {
      const bucket = this.buckets.get(rule.key);
      if (!bucket) {
        remaining = Math.min(remaining, rule.limit - 1);
        continue;
      }
      bucket.windowMs = rule.windowMs;
      this.pruneBucket(bucket, now);
      if (bucket.timestamps.length === 0) {
        this.buckets.delete(rule.key);
        remaining = Math.min(remaining, rule.limit - 1);
        continue;
      }
      if (bucket.timestamps.length >= rule.limit) {
        const liberaEm = bucket.timestamps[0] + rule.windowMs;
        retryAfterSeconds = Math.max(
          retryAfterSeconds,
          Math.max(1, Math.ceil((liberaEm - now) / 1000)),
        );
      } else {
        remaining = Math.min(remaining, rule.limit - bucket.timestamps.length - 1);
      }
    }

    if (retryAfterSeconds > 0) {
      return { allowed: false, retryAfterSeconds, remaining: 0 };
    }

    for (const rule of rules) {
      let bucket = this.buckets.get(rule.key);
      if (!bucket) {
        this.ensureCapacity(now);
        bucket = { timestamps: [], windowMs: rule.windowMs };
        this.buckets.set(rule.key, bucket);
      }
      bucket.windowMs = rule.windowMs;
      bucket.timestamps.push(now);
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Number.isFinite(remaining) ? remaining : 0,
    };
  }

  consume(key: string, limit: number, windowMs: number, now: number = Date.now()): RateLimitResult {
    return this.consumeAll([{ key, limit, windowMs }], now);
  }

  /** Limpa uma chave (ex.: login com sucesso limpa o contador da conta). */
  clear(key: string): void {
    this.buckets.delete(key);
  }
}

/** Instância única do processo (ver limitação no topo do arquivo). */
export const rateLimiter = new SlidingWindowRateLimiter();

export const RATE_LIMITS = {
  /** Por IP + e-mail: trava força bruta contra uma conta. */
  loginConta: { limit: 20, windowMs: 15 * 60_000 },
  /** Por IP: trava credential stuffing varrendo vários e-mails. */
  loginIp: { limit: 100, windowMs: 15 * 60_000 },
  registro: { limit: 10, windowMs: 60 * 60_000 },
  checkout: { limit: 30, windowMs: 60 * 60_000 },
  /** Fase D: formulários públicos (pré-avaliação/aula experimental) por IP+slug. */
  publico: { limit: 10, windowMs: 60 * 60_000 },
} as const;

export function normalizarIp(clientAddress: string | undefined | null): string {
  const ip = (clientAddress ?? '').trim().toLowerCase();
  if (!ip) return 'desconhecido';
  const semPrefixo = ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip;
  return semPrefixo.slice(0, 64);
}

export function chaveLoginConta(ip: string, email: string): string {
  return `login:conta:${ip}:${email.trim().toLowerCase()}`;
}

export function chaveLoginIp(ip: string): string {
  return `login:ip:${ip}`;
}

export function chaveRegistro(ip: string): string {
  return `registro:ip:${ip}`;
}

export function chaveCheckout(ip: string): string {
  return `checkout:ip:${ip}`;
}

export function chavePublico(ip: string, slug: string, tipo: string): string {
  return `publico:${tipo}:${ip}:${slug.slice(0, 100)}`;
}

/** 429 genérico em pt-BR, sem vazar se o e-mail existe ou qual regra pegou. */
export function respostaRateLimit(retryAfterSeconds: number): Response {
  return Response.json(
    { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' },
    {
      status: 429,
      headers: {
        'Retry-After': String(Math.max(1, retryAfterSeconds)),
        'Cache-Control': 'no-store',
      },
    },
  );
}
