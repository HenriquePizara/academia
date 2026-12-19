import { defineMiddleware } from 'astro:middleware';
import { getAuthUser } from './lib/auth';
import { isAdmin, isTreinador } from './lib/tenant';

const PUBLIC_PATHS = [
  '/',
  '/login',
  '/register',
  '/recuperar-senha',
  '/privacidade',
  '/termos',
  '/cookies',
  // PWA: instalar e offline são públicos (o link de instalação abre sem login).
  '/instalar',
  '/offline',
  '/manifest.webmanifest',
  '/sw.js',
  // Webhook do Mercado Pago: o MP chama sem sessão; a segurança é o
  // fetch-back + x-signature dentro do handler, nunca o corpo sozinho.
  '/api/webhooks/mercadopago',
];
const PUBLIC_API_PATHS = ['/api/auth/login', '/api/auth/register'];
const PUBLIC_PREFIXES = ['/api/auth/login', '/api/auth/register', '/loja/', '/api/loja/',
  // Fase 7 integração de leitura: sem sessão, autenticação é a chave
  // de API do tenant (hash no banco) conferida dentro do handler.
  '/api/integracao/',
  // Fase D captação: página pública e pré-avaliação por slug (sem
  // login; tenant resolvido pelo slug, rate limit + anti-spam na API).
  '/a/', '/pre-avaliacao/', '/api/publico/'];


// Headers de segurança (QA médios 18/12/2026) em TODAS as respostas,
// públicas e autenticadas. CSP compatível com o app real: scripts e
// estilos inline do Astro/React, fontes do Google, imagens https/data/
// blob por URL (foto de evolução, logo), PWA (manifest/service worker) e
// redirect de checkout do Mercado Pago. HSTS vem do nginx do Dokku.
const HEADERS_SEGURANCA: Record<string, string> = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' https: data: blob:",
    "media-src 'self' https: data: blob:",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self' https://www.mercadopago.com.br https://www.mercadolibre.com",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(self)',
};

function comHeadersSeguranca(res: Response): Response {
  for (const [nome, valor] of Object.entries(HEADERS_SEGURANCA)) {
    if (!res.headers.has(nome)) res.headers.set(nome, valor);
  }
  return res;
}

export const onRequest = defineMiddleware(async (context, next) => {
  // Normaliza a barra final: no prerender o pathname vem como /instalar/
  // e escapava da comparacao exata com PUBLIC_PATHS.
  const pathname = context.url.pathname.replace(/\/+$/, "") || "/";

  const isPublic =
    PUBLIC_PATHS.includes(pathname) ||
    PUBLIC_PREFIXES.some((p) => pathname.startsWith(p)) ||
    PUBLIC_API_PATHS.includes(pathname) ||
    pathname.startsWith('/_server-islands/') ||
    pathname.startsWith('/favicon') ||
    pathname.match(/\.(js|css|png|jpg|jpeg|gif|svg|webp|ico|woff2?|ttf)$/);

  if (isPublic) {
    return comHeadersSeguranca(await next());
  }

  const user = await getAuthUser(context.cookies);

  if (!user) {
    if (pathname.startsWith('/api/')) {
      return comHeadersSeguranca(new Response(JSON.stringify({ error: 'Não autenticado' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }));
    }
    return comHeadersSeguranca(context.redirect('/login', 302));
  }

  context.locals.user = user;

  // Rota exclusiva do admin da academia (Fase 1: painel só de leitura).
  if (pathname.startsWith('/app/admin') || pathname.startsWith('/api/admin')) {
    if (!isAdmin(user)) {
      if (pathname.startsWith('/api/')) {
        return comHeadersSeguranca(new Response(JSON.stringify({ error: 'Acesso restrito ao admin da academia' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }));
      }
      return comHeadersSeguranca(context.redirect('/app', 302));
    }
  }

  // Guardrail de rotas exclusivas do personal (admin também é treinador).
  if (pathname.startsWith('/app/personal') || pathname.startsWith('/api/personal')) {
    if (!isTreinador(user)) {
      if (pathname.startsWith('/api/')) {
        return comHeadersSeguranca(new Response(JSON.stringify({ error: 'Acesso restrito a treinadores' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }));
      }
      return comHeadersSeguranca(context.redirect('/app', 302));
    }
  }

  // /app redireciona por papel: admin -> /app/admin, personal -> /app/personal.
  if (pathname === '/app') {
    if (isAdmin(user)) return comHeadersSeguranca(context.redirect('/app/admin', 302));
    if (isTreinador(user)) return comHeadersSeguranca(context.redirect('/app/personal', 302));
  }

  return comHeadersSeguranca(await next());
});
