// Manifest PWA por endpoint para receber os headers de segurança do
// middleware (QA médios 18/12/2026). Mesmo conteúdo do antigo
// public/manifest.webmanifest.
import type { APIRoute } from 'astro';

const MANIFEST = {
  "background_color": "#fafafa",
  "description": "Ficha de treino, execução e evolução na palma da mão.",
  "display": "standalone",
  "icons": [
    {
      "purpose": "any",
      "sizes": "192x192",
      "src": "/icons/icon-192.png",
      "type": "image/png"
    },
    {
      "purpose": "any",
      "sizes": "512x512",
      "src": "/icons/icon-512.png",
      "type": "image/png"
    },
    {
      "purpose": "maskable",
      "sizes": "512x512",
      "src": "/icons/icon-maskable-512.png",
      "type": "image/png"
    }
  ],
  "lang": "pt-BR",
  "name": "Academia — Meu Treino",
  "orientation": "portrait",
  "scope": "/",
  "short_name": "Academia",
  "start_url": "/login",
  "theme_color": "#DC2626"
};

export const GET: APIRoute = () =>
  new Response(JSON.stringify(MANIFEST), {
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
