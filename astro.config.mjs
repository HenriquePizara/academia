import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://academia.wbmonster.com.br',
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  integrations: [react()],
  security: {
    // Só com Host validado o Astro aceita o X-Forwarded-For para o
    // clientAddress (usado no rate limit). No Dokku o nginx sobrescreve
    // esse header com o IP real ($remote_addr), sem append, então o IP
    // não é forjável pela requisição pública.
    allowedDomains: [
      { hostname: 'academia.wbmonster.com.br', protocol: 'https' },
      { hostname: 'localhost', protocol: 'http' },
      { hostname: '127.0.0.1', protocol: 'http' },
    ],
  },
  vite: { plugins: [tailwindcss()] },
  server: { host: true, port: 3000 },
});
