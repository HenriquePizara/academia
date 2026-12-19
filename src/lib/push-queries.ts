// Web Push — acesso ao banco e envio. Toda query filtra por academiaId.
// O envio nunca derruba o fluxo principal: quem chama (notificar) trata
// erro e a notificação in-app já foi gravada antes.
import { and, eq } from 'drizzle-orm';
import { sendNotification, setVapidDetails } from 'web-push';
import { db, schema } from '../db/client';
import {
  montarPayloadPush, resolverConfigVapid, subscriptionExpirada,
  type PushSubscriptionDados,
} from './push';

export interface PushUser {
  id: string;
  academiaId: string;
}

type Sender = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
) => Promise<unknown>;

/** Inscreve (ou atualiza) o dispositivo. Endpoint é único: se o mesmo
 * aparelho trocar de login, a subscription passa para o usuário atual. */
export async function salvarSubscription(
  user: PushUser,
  dados: PushSubscriptionDados,
  userAgent: string | null,
) {
  const [row] = await db
    .insert(schema.pushSubscriptions)
    .values({
      academiaId: user.academiaId,
      userId: user.id,
      endpoint: dados.endpoint,
      p256dh: dados.p256dh,
      auth: dados.auth,
      userAgent: userAgent?.slice(0, 300) ?? null,
    })
    .onConflictDoUpdate({
      target: schema.pushSubscriptions.endpoint,
      set: {
        academiaId: user.academiaId,
        userId: user.id,
        p256dh: dados.p256dh,
        auth: dados.auth,
        userAgent: userAgent?.slice(0, 300) ?? null,
        updatedAt: new Date(),
      },
    })
    .returning({ id: schema.pushSubscriptions.id });
  return row;
}

export async function removerSubscription(user: PushUser, endpoint: string) {
  const removidas = await db
    .delete(schema.pushSubscriptions)
    .where(and(
      eq(schema.pushSubscriptions.academiaId, user.academiaId),
      eq(schema.pushSubscriptions.userId, user.id),
      eq(schema.pushSubscriptions.endpoint, endpoint),
    ))
    .returning({ id: schema.pushSubscriptions.id });
  return removidas.length > 0;
}

export async function contarDispositivos(user: PushUser): Promise<number> {
  const rows = await db
    .select({ id: schema.pushSubscriptions.id })
    .from(schema.pushSubscriptions)
    .where(and(
      eq(schema.pushSubscriptions.academiaId, user.academiaId),
      eq(schema.pushSubscriptions.userId, user.id),
    ));
  return rows.length;
}

export interface ResultadoPush {
  enviados: number;
  removidos: number;
  falhas: number;
  motivo?: 'sem_vapid' | 'sem_dispositivos';
}

/**
 * Envia push para todos os dispositivos do usuário. Subscription
 * expirada (404/410) é apagada. `sender` injetável para teste.
 */
export async function enviarPushParaUsuario(
  academiaId: string,
  userId: string,
  titulo: string,
  texto: string | null,
  link: string | null,
  tipo?: string,
  sender?: Sender,
): Promise<ResultadoPush> {
  const config = resolverConfigVapid();
  if (!config && !sender) return { enviados: 0, removidos: 0, falhas: 0, motivo: 'sem_vapid' };

  const subs = await db
    .select()
    .from(schema.pushSubscriptions)
    .where(and(
      eq(schema.pushSubscriptions.academiaId, academiaId),
      eq(schema.pushSubscriptions.userId, userId),
    ));
  if (subs.length === 0) return { enviados: 0, removidos: 0, falhas: 0, motivo: 'sem_dispositivos' };

  const payload = JSON.stringify(montarPayloadPush(titulo, texto, link, tipo));
  const enviar: Sender = sender ?? (async (subscription, corpo) => {
    setVapidDetails(config!.subject, config!.publicKey, config!.privateKey);
    return sendNotification(subscription, corpo, {
      TTL: 24 * 60 * 60,
      urgency: 'normal',
    });
  });

  let enviados = 0, removidos = 0, falhas = 0;
  await Promise.all(subs.map(async (sub) => {
    try {
      await enviar(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
      );
      enviados++;
      await db.update(schema.pushSubscriptions)
        .set({ ultimoEnvioEm: new Date(), updatedAt: new Date() })
        .where(eq(schema.pushSubscriptions.id, sub.id));
    } catch (e: any) {
      if (subscriptionExpirada(e?.statusCode)) {
        await db.delete(schema.pushSubscriptions)
          .where(eq(schema.pushSubscriptions.id, sub.id));
        removidos++;
      } else {
        falhas++;
      }
    }
  }));
  return { enviados, removidos, falhas };
}
