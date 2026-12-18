// Service worker servido por endpoint (não arquivo estático) para passar
// pelo middleware e receber os headers de segurança (QA médios 18/12/2026).
// O conteúdo é o mesmo do antigo public/sw.js.
import type { APIRoute } from 'astro';

const SERVICE_WORKER = "// Service worker do PWA Academia.\n// Regra dura: NUNCA cachear /api/* nem HTML autenticado (/app/*).\n// Cache s\u00f3 do shell est\u00e1tico (\u00edcones, manifest, assets com hash) e da\n// p\u00e1gina /offline como reserva de navega\u00e7\u00e3o sem rede.\nconst CACHE = 'academia-shell-v1';\nconst SHELL = [\n  '/offline',\n  '/manifest.webmanifest',\n  '/icons/icon-192.png',\n  '/icons/icon-512.png',\n  '/icons/icon-maskable-512.png',\n  '/icons/apple-touch-icon.png',\n];\n\nself.addEventListener('install', (event) => {\n  event.waitUntil(\n    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())\n  );\n});\n\nself.addEventListener('activate', (event) => {\n  event.waitUntil(\n    caches.keys()\n      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))\n      .then(() => self.clients.claim())\n  );\n});\n\nself.addEventListener('fetch', (event) => {\n  const { request } = event;\n  if (request.method !== 'GET') return;\n  const url = new URL(request.url);\n  if (url.origin !== self.location.origin) return;\n  // API: rede sempre, sem cache (dado sens\u00edvel / autenticado).\n  if (url.pathname.startsWith('/api/')) return;\n  // Navega\u00e7\u00e3o: rede primeiro; sem rede, p\u00e1gina offline.\n  if (request.mode === 'navigate') {\n    event.respondWith(\n      fetch(request).catch(() => caches.match('/offline'))\n    );\n    return;\n  }\n  // Assets est\u00e1ticos com hash e \u00edcones: cache primeiro, atualiza em fundo.\n  if (url.pathname.startsWith('/_astro/') || url.pathname.startsWith('/icons/')) {\n    event.respondWith(\n      caches.match(request).then((cached) => {\n        const network = fetch(request).then((res) => {\n          if (res.ok) {\n            const clone = res.clone();\n            caches.open(CACHE).then((c) => c.put(request, clone));\n          }\n          return res;\n        }).catch(() => cached);\n        return cached || network;\n      })\n    );\n  }\n});\n";

export const GET: APIRoute = () =>
  new Response(SERVICE_WORKER, {
    headers: {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  });
