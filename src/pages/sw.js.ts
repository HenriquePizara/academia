// Service worker servido por endpoint (não arquivo estático) para passar
// pelo middleware e receber os headers de segurança (QA médios 18/12/2026).
// Web Push (19/12/2026): push, clique na notificação e reinscrição
// quando o provedor troca a subscription.
import type { APIRoute } from 'astro';

const SERVICE_WORKER = `
// Service worker do PWA Academia.
// Regra dura: NUNCA cachear /api/* nem HTML autenticado (/app/*).
// Cache só do shell estático (ícones, manifest, assets com hash) e da
// página /offline como reserva de navegação sem rede.
const CACHE = 'academia-shell-v2';
const SHELL = [
  '/offline',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/offline'))
    );
    return;
  }
  if (url.pathname.startsWith('/_astro/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(request, clone));
          }
          return res;
        }).catch(() => cached);
        return cached || network;
      })
    );
  }
});

// Web Push: payload JSON { titulo, texto, link, tag } vindo do servidor.
self.addEventListener('push', (event) => {
  let dados = {};
  try { dados = event.data ? event.data.json() : {}; } catch (e) { dados = {}; }
  const titulo = dados.titulo || 'Academia';
  const link = typeof dados.link === 'string' && dados.link.startsWith('/')
    ? dados.link : '/app/comunicacao';
  event.waitUntil(
    self.registration.showNotification(titulo, {
      body: dados.texto || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: dados.tag || 'academia-aviso',
      data: { link },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/app/comunicacao';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientes) => {
      for (const cliente of clientes) {
        if ('focus' in cliente) {
          if ('navigate' in cliente) cliente.navigate(link);
          return cliente.focus();
        }
      }
      return self.clients.openWindow(link);
    })
  );
});

// Provedor trocou/expirou a subscription: reinscreve com a chave atual
// e salva no servidor (cookie de login vai junto, mesma origem).
function chaveParaBytes(base64url) {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    fetch('/api/push', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((dados) => {
        if (!dados || !dados.publicKey) return null;
        return self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: chaveParaBytes(dados.publicKey),
        });
      })
      .then((sub) => {
        if (!sub) return null;
        return fetch('/api/push', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: sub.toJSON() }),
        });
      })
      .catch(() => null)
  );
});
`;

export const GET: APIRoute = () =>
  new Response(SERVICE_WORKER, {
    headers: {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  });
