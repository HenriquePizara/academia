// Web Push (VAPID) — regras puras, sem banco nem rede.
// Queries/envio em push-queries.ts. Chaves VAPID só via env
// (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT), nunca no código.

export interface PushSubscriptionDados {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

// O servidor faz POST no endpoint da subscription: restringir aos
// provedores de push conhecidos evita SSRF com endpoint forjado.
const HOSTS_PUSH = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'notify.windows.com',
  'push.apple.com',
];

export function hostPushPermitido(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return HOSTS_PUSH.some((h) => host === h || host.endsWith(`.${h}`));
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

function chaveValida(v: unknown, min: number, max: number): v is string {
  return typeof v === 'string' && v.length >= min && v.length <= max && BASE64URL.test(v);
}

/** Valida a subscription que o navegador manda (PushSubscription.toJSON()). */
export function validarSubscription(
  dados: unknown,
): { ok: true; dados: PushSubscriptionDados } | { ok: false; erro: string } {
  const d = (dados ?? {}) as Record<string, any>;
  const endpoint = typeof d.endpoint === 'string' ? d.endpoint.trim() : '';
  const keys = (d.keys ?? {}) as Record<string, unknown>;
  if (!endpoint || endpoint.length > 2048) {
    return { ok: false, erro: 'Subscription inválida' };
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { ok: false, erro: 'Subscription inválida' };
  }
  if (url.protocol !== 'https:' || !hostPushPermitido(url.hostname)) {
    return { ok: false, erro: 'Provedor de push não suportado' };
  }
  if (!chaveValida(keys.p256dh, 80, 200) || !chaveValida(keys.auth, 16, 64)) {
    return { ok: false, erro: 'Chaves da subscription inválidas' };
  }
  return { ok: true, dados: { endpoint, p256dh: keys.p256dh, auth: keys.auth } };
}

/** Link da notificação: só caminho interno (sem // nem URL externa). */
export function linkInternoSeguro(link: string | null | undefined): string {
  const l = String(link ?? '').trim();
  if (/^\/(?!\/)[A-Za-z0-9\-._~/?#[\]@!$&'()*+,;=%]*$/.test(l) && l.length <= 255) return l;
  return '/app/comunicacao';
}

export interface PushPayload {
  titulo: string;
  texto: string;
  link: string;
  tag: string;
}

export function montarPayloadPush(
  titulo: string,
  texto: string | null | undefined,
  link: string | null | undefined,
  tipo?: string,
): PushPayload {
  return {
    titulo: String(titulo ?? 'Academia').trim().slice(0, 120) || 'Academia',
    texto: String(texto ?? '').trim().slice(0, 300),
    link: linkInternoSeguro(link),
    tag: `academia-${String(tipo ?? 'aviso').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'aviso'}`,
  };
}

/**
 * Config VAPID do ambiente. Sem chaves válidas retorna null e o push
 * fica desligado sem quebrar o app (notificação in-app continua).
 */
export function resolverConfigVapid(
  env: Record<string, string | undefined> = process.env,
): VapidConfig | null {
  const publicKey = (env.VAPID_PUBLIC_KEY ?? '').trim();
  const privateKey = (env.VAPID_PRIVATE_KEY ?? '').trim();
  if (!chaveValida(publicKey, 80, 200) || !chaveValida(privateKey, 40, 100)) return null;
  const subjectBruto = (env.VAPID_SUBJECT ?? '').trim();
  const subject = /^(mailto:|https:\/\/)/.test(subjectBruto)
    ? subjectBruto
    : 'https://academia.wbmonster.com.br';
  return { publicKey, privateKey, subject };
}

/** 404/410 do provedor = subscription morta: apagar do banco. */
export function subscriptionExpirada(statusCode: number | undefined | null): boolean {
  return statusCode === 404 || statusCode === 410;
}
