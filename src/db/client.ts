import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

// Fase 1: process.env tem precedência sobre import.meta.env. O import.meta.env
// é embutido no build quando existe um .env local — se ele vencesse, um build
// local apontaria para o banco de produção mesmo com DATABASE_URL de teste
// (ou de outro ambiente) definido em runtime. Em deploy (Dokku) não há .env
// no repo e vale o process.env do dokku config, como antes.
const connectionString =
  process.env.DATABASE_URL ?? import.meta.env?.DATABASE_URL ?? '';

if (!connectionString) {
  throw new Error('DATABASE_URL não definida — configure .env ou dokku config');
}

const client = postgres(connectionString, {
  max: 10,
  idle_timeout: 20,
  connect_timeout: 10,
});

export const db = drizzle(client, { schema });
export { schema };
