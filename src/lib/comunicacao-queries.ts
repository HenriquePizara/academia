// Fase 5 comunicação — acesso ao banco. Toda query filtra por academiaId.
// Agenda: treinador cria evento e convida clientes (direto ou via grupo);
// aluno vê os eventos dele e confirma/recusa presença. Chat: conversa por
// cliente, treinador só cliente visível (regra do CRM), aluno só a dele,
// sem websocket (a tela atualiza por refresh/polling simples). Feed: post
// de treinador e aluno no tenant, curtida, comentário, moderação pelo
// autor ou admin. Templates: só treinador; render devolve texto + link
// wa.me MANUAL (regra do Henrique: nada de disparo automático).
// Notificações in-app + Web Push (19/12/2026): o push sai do mesmo
// notificar(), sem derrubar o fluxo se o provedor falhar.
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { textoLimpo, urlValida } from './prescricao';
import { clienteDoAluno, clienteVisivel, type PrescricaoUser } from './prescricao-queries';
import { enviarPushParaUsuario } from './push-queries';
import {
  isPresencaStatus, linkWhatsAppTemplate, renderizarTemplate,
  textoMensagem, totalNaoLidas, validarEvento, type ComunicacaoTipo,
} from './comunicacao';

export type ComunicacaoUser = PrescricaoUser & { nome?: string };
type Dados = Record<string, any>;

const lado = (user: ComunicacaoUser) => (user.role === 'aluno' ? 'aluno' : 'treinador');

function exigirTreinador(user: ComunicacaoUser) {
  if (user.role === 'aluno') throw new Error('Aluno não cria nem altera agenda/templates');
}

async function notificar(
  academiaId: string,
  userId: string | null | undefined,
  tipo: 'MENSAGEM' | 'AGENDA' | 'FEED_POST' | 'FEED_COMENTARIO' | 'PRESENCA',
  titulo: string,
  texto: string | null,
  link: string,
  referenciaId?: string | null,
) {
  if (!userId) return;
  await db.insert(schema.notificacoes).values({
    academiaId, userId, tipo, titulo: titulo.slice(0, 160),
    texto: texto?.slice(0, 500) ?? null, link, referenciaId: referenciaId ?? null,
  });
  // Push é espelho da notificação in-app: falha aqui não desfaz nada.
  try {
    await enviarPushParaUsuario(academiaId, userId, titulo, texto, link, tipo);
  } catch { /* provedor fora do ar: in-app já gravada */ }
}

async function clientesVisiveis(user: ComunicacaoUser) {
  const condicoes = [eq(schema.clientes.academiaId, user.academiaId)];
  if (user.role === 'personal') {
    condicoes.push(or(
      eq(schema.clientes.personalId, user.id),
      isNull(schema.clientes.personalId),
      eq(schema.clientes.etapaResponsavelId, user.id),
    )!);
  }
  return db.select({
    id: schema.clientes.id, nome: schema.clientes.nome,
    userId: schema.clientes.userId, personalId: schema.clientes.personalId,
    telefone: schema.clientes.telefone,
  }).from(schema.clientes).where(and(...condicoes))
    .orderBy(asc(schema.clientes.nome));
}

async function eventosComParticipantes(user: ComunicacaoUser, clienteAlunoId: string | null) {
  const acad = user.academiaId;
  const eventos = await db.select().from(schema.agendaEventos)
    .where(and(eq(schema.agendaEventos.academiaId, acad), eq(schema.agendaEventos.ativo, true)))
    .orderBy(asc(schema.agendaEventos.data), asc(schema.agendaEventos.horaInicio));
  const ids = eventos.map((e) => e.id);
  const [participantes, clientes] = await Promise.all([
    ids.length
      ? db.select().from(schema.agendaParticipantes)
          .where(and(eq(schema.agendaParticipantes.academiaId, acad),
            inArray(schema.agendaParticipantes.eventoId, ids)))
      : Promise.resolve([]),
    db.select({ id: schema.clientes.id, nome: schema.clientes.nome })
      .from(schema.clientes).where(eq(schema.clientes.academiaId, acad)),
  ]);
  const nomePorId = new Map(clientes.map((c) => [c.id, c.nome]));
  return eventos
    .map((e) => ({
      ...e,
      participantes: participantes.filter((p) => p.eventoId === e.id)
        .map((p) => ({ ...p, clienteNome: nomePorId.get(p.clienteId) ?? 'Cliente' })),
    }))
    .filter((e) => user.role !== 'aluno'
      || (clienteAlunoId !== null && e.participantes.some((p) => p.clienteId === clienteAlunoId)));
}

async function feedCompleto(user: ComunicacaoUser) {
  const acad = user.academiaId;
  const posts = await db.select().from(schema.feedPosts)
    .where(eq(schema.feedPosts.academiaId, acad))
    .orderBy(desc(schema.feedPosts.fixado), desc(schema.feedPosts.createdAt))
    .limit(50);
  const ids = posts.map((p) => p.id);
  const [curtidas, comentarios, usuarios] = await Promise.all([
    ids.length
      ? db.select().from(schema.feedCurtidas)
          .where(and(eq(schema.feedCurtidas.academiaId, acad),
            inArray(schema.feedCurtidas.postId, ids)))
      : Promise.resolve([]),
    ids.length
      ? db.select().from(schema.feedComentarios)
          .where(and(eq(schema.feedComentarios.academiaId, acad),
            inArray(schema.feedComentarios.postId, ids)))
          .orderBy(asc(schema.feedComentarios.createdAt))
      : Promise.resolve([]),
    db.select({ id: schema.users.id, nome: schema.users.nome, role: schema.users.role })
      .from(schema.users).where(eq(schema.users.academiaId, acad)),
  ]);
  const autorPorId = new Map(usuarios.map((u) => [u.id, u]));
  return posts.map((p) => {
    const minhas = curtidas.filter((c) => c.postId === p.id);
    return {
      ...p,
      autorNome: (p.autorId && autorPorId.get(p.autorId)?.nome) || 'Equipe',
      autorRole: (p.autorId && autorPorId.get(p.autorId)?.role) || null,
      curtidas: minhas.length,
      euCurti: minhas.some((c) => c.userId === user.id),
      comentarios: comentarios.filter((c) => c.postId === p.id).map((c) => ({
        ...c,
        autorNome: (c.autorId && autorPorId.get(c.autorId)?.nome) || 'Equipe',
      })),
    };
  });
}

async function conversasResumo(user: ComunicacaoUser, clienteAlunoId: string | null) {
  const acad = user.academiaId;
  const conversas = await db.select().from(schema.conversas)
    .where(eq(schema.conversas.academiaId, acad))
    .orderBy(desc(schema.conversas.ultimaMensagemEm));
  const visiveis = user.role === 'aluno'
    ? conversas.filter((c) => c.clienteId === clienteAlunoId)
    : conversas;
  if (user.role === 'personal') {
    const clientes = await clientesVisiveis(user);
    const ids = new Set(clientes.map((c) => c.id));
    return montarResumo(user, visiveis.filter((c) => ids.has(c.clienteId)));
  }
  return montarResumo(user, visiveis);
}

async function montarResumo(user: ComunicacaoUser, conversas: any[]) {
  const ids = conversas.map((c) => c.id);
  const [mensagens, clientes] = await Promise.all([
    ids.length
      ? db.select().from(schema.mensagens)
          .where(and(eq(schema.mensagens.academiaId, user.academiaId),
            inArray(schema.mensagens.conversaId, ids)))
          .orderBy(desc(schema.mensagens.createdAt))
      : Promise.resolve([]),
    db.select({ id: schema.clientes.id, nome: schema.clientes.nome })
      .from(schema.clientes).where(eq(schema.clientes.academiaId, user.academiaId)),
  ]);
  const nomePorId = new Map(clientes.map((c) => [c.id, c.nome]));
  const meuLado = lado(user);
  return conversas.map((c) => {
    const minhas = mensagens.filter((m) => m.conversaId === c.id);
    return {
      ...c,
      clienteNome: nomePorId.get(c.clienteId) ?? 'Cliente',
      naoLidas: minhas.filter((m) => !m.lida && m.autorLado !== meuLado).length,
      ultimaMensagem: minhas[0]?.texto ?? null,
    };
  });
}

/** Mensagens de uma conversa (cliente), respeitando a visibilidade. */
export async function getConversa(user: ComunicacaoUser, clienteId: string) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const [conversa] = await db.select().from(schema.conversas)
    .where(and(eq(schema.conversas.academiaId, user.academiaId),
      eq(schema.conversas.clienteId, clienteId))).limit(1);
  const mensagens = conversa
    ? await db.select().from(schema.mensagens)
        .where(and(eq(schema.mensagens.academiaId, user.academiaId),
          eq(schema.mensagens.conversaId, conversa.id)))
        .orderBy(asc(schema.mensagens.createdAt)).limit(200)
    : [];
  return {
    cliente: { id: cliente.id, nome: cliente.nome, telefone: cliente.telefone },
    conversaId: conversa?.id ?? null,
    mensagens,
    naoLidas: mensagens.filter((m) => !m.lida && m.autorLado !== lado(user)).length,
  };
}

/** Comunicação conforme o papel: agenda, chat, feed, templates, notificações. */
export async function getComunicacao(user: ComunicacaoUser) {
  const acad = user.academiaId;
  const clienteAluno = user.role === 'aluno' ? await clienteDoAluno(user) : null;
  const clienteAlunoId = clienteAluno?.id ?? null;
  const [eventos, feed, conversas, notificacoes] = await Promise.all([
    eventosComParticipantes(user, clienteAlunoId),
    feedCompleto(user),
    conversasResumo(user, clienteAlunoId),
    db.select().from(schema.notificacoes)
      .where(and(eq(schema.notificacoes.academiaId, acad),
        eq(schema.notificacoes.userId, user.id)))
      .orderBy(desc(schema.notificacoes.createdAt)).limit(50),
  ]);
  const mensagensNaoLidas = conversas.reduce((a, c) => a + c.naoLidas, 0);
  const notificacoesNaoLidas = notificacoes.filter((n) => !n.lida).length;
  const base = {
    papel: user.role,
    clienteId: clienteAlunoId,
    eventos, feed, conversas, notificacoes,
    mensagensNaoLidas, notificacoesNaoLidas,
    totalNaoLidas: totalNaoLidas(mensagensNaoLidas, notificacoesNaoLidas),
  };
  if (user.role === 'aluno') {
    return { ...base, clientes: [], grupos: [], templates: [] };
  }
  const [clientes, grupos, templates] = await Promise.all([
    clientesVisiveis(user),
    db.select().from(schema.grupos)
      .where(and(eq(schema.grupos.academiaId, acad), eq(schema.grupos.ativo, true)))
      .orderBy(asc(schema.grupos.nome)),
    db.select().from(schema.templatesMensagem)
      .where(and(eq(schema.templatesMensagem.academiaId, acad),
        eq(schema.templatesMensagem.ativo, true)))
      .orderBy(asc(schema.templatesMensagem.nome)),
  ]);
  return { ...base, clientes, grupos, templates };
}

async function criarEvento(user: ComunicacaoUser, dados: Dados) {
  exigirTreinador(user);
  const validado = validarEvento(dados);
  if (!validado.ok) throw new Error(validado.erro);
  const acad = user.academiaId;
  // Convidados: clientes diretos + membros do grupo (só visíveis pro personal).
  const clienteIds = new Set<string>(
    Array.isArray(dados.clienteIds) ? dados.clienteIds.filter(Boolean) : [],
  );
  let grupoId: string | null = null;
  if (dados.grupoId) {
    const [grupo] = await db.select().from(schema.grupos)
      .where(and(eq(schema.grupos.id, dados.grupoId), eq(schema.grupos.academiaId, acad)))
      .limit(1);
    if (!grupo) return null;
    grupoId = grupo.id;
    const membros = await db.select().from(schema.grupoMembros)
      .where(and(eq(schema.grupoMembros.academiaId, acad),
        eq(schema.grupoMembros.grupoId, grupo.id)));
    membros.forEach((m) => clienteIds.add(m.clienteId));
  }
  const convidados: any[] = [];
  for (const clienteId of clienteIds) {
    const cliente = await clienteVisivel(user, clienteId);
    if (cliente) convidados.push(cliente);
  }
  const [evento] = await db.insert(schema.agendaEventos).values({
    academiaId: acad, autorId: user.id, grupoId, ...validado.dados,
  }).returning();
  for (const cliente of convidados) {
    await db.insert(schema.agendaParticipantes).values({
      academiaId: acad, eventoId: evento.id, clienteId: cliente.id,
    }).onConflictDoNothing();
    await notificar(acad, cliente.userId, 'AGENDA',
      `Novo compromisso: ${evento.titulo}`,
      `${evento.data.split('-').reverse().join('/')}${evento.horaInicio ? ` às ${evento.horaInicio}` : ''}${evento.local ? ` · ${evento.local}` : ''}`,
      '/app/comunicacao', evento.id);
  }
  return { ...evento, convidados: convidados.length };
}

async function confirmarPresenca(user: ComunicacaoUser, dados: Dados) {
  if (user.role !== 'aluno') throw new Error('Só o aluno confirma a própria presença');
  const status = isPresencaStatus(dados.status) ? dados.status : null;
  if (!status || status === 'PENDENTE') throw new Error('Status de presença inválido');
  const cliente = await clienteDoAluno(user);
  if (!cliente || !dados.eventoId) return null;
  const [participante] = await db.select().from(schema.agendaParticipantes)
    .where(and(eq(schema.agendaParticipantes.academiaId, user.academiaId),
      eq(schema.agendaParticipantes.eventoId, dados.eventoId),
      eq(schema.agendaParticipantes.clienteId, cliente.id))).limit(1);
  if (!participante) return null;
  const [atualizado] = await db.update(schema.agendaParticipantes)
    .set({ status, respondidoEm: new Date() })
    .where(eq(schema.agendaParticipantes.id, participante.id)).returning();
  const [evento] = await db.select().from(schema.agendaEventos)
    .where(and(eq(schema.agendaEventos.id, dados.eventoId),
      eq(schema.agendaEventos.academiaId, user.academiaId))).limit(1);
  if (evento?.autorId && evento.autorId !== user.id) {
    await notificar(user.academiaId, evento.autorId, 'PRESENCA',
      `${cliente.nome} ${status === 'CONFIRMADO' ? 'confirmou' : 'recusou'} presença`,
      evento.titulo, '/app/personal/comunicacao', evento.id);
  }
  return atualizado;
}

async function enviarMensagem(user: ComunicacaoUser, dados: Dados) {
  const texto = textoMensagem(dados.texto);
  if (!texto) throw new Error('Mensagem vazia');
  const clienteId = user.role === 'aluno'
    ? (await clienteDoAluno(user))?.id
    : dados.clienteId;
  if (!clienteId) return null;
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const acad = user.academiaId;
  let [conversa] = await db.select().from(schema.conversas)
    .where(and(eq(schema.conversas.academiaId, acad),
      eq(schema.conversas.clienteId, cliente.id))).limit(1);
  if (!conversa) {
    [conversa] = await db.insert(schema.conversas).values({
      academiaId: acad, clienteId: cliente.id,
      personalId: cliente.personalId ?? (user.role !== 'aluno' ? user.id : null),
    }).returning();
  }
  const [mensagem] = await db.insert(schema.mensagens).values({
    academiaId: acad, conversaId: conversa.id, autorId: user.id,
    autorLado: lado(user), texto,
  }).returning();
  await db.update(schema.conversas)
    .set({ ultimaMensagemEm: new Date(), updatedAt: new Date() })
    .where(eq(schema.conversas.id, conversa.id));
  if (user.role === 'aluno') {
    const destinos = new Set<string>();
    if (cliente.personalId) destinos.add(cliente.personalId);
    if (conversa.personalId) destinos.add(conversa.personalId);
    if (destinos.size === 0) {
      const admins = await db.select({ id: schema.users.id }).from(schema.users)
        .where(and(eq(schema.users.academiaId, acad), eq(schema.users.role, 'admin')));
      admins.forEach((a) => destinos.add(a.id));
    }
    for (const destino of destinos) {
      if (destino !== user.id) {
        await notificar(acad, destino, 'MENSAGEM',
          `Nova mensagem de ${cliente.nome}`, texto,
          '/app/personal/comunicacao', conversa.id);
      }
    }
  } else if (cliente.userId && cliente.userId !== user.id) {
    await notificar(acad, cliente.userId, 'MENSAGEM',
      'Nova mensagem do seu treinador', texto, '/app/comunicacao', conversa.id);
  }
  return mensagem;
}

async function marcarLidas(user: ComunicacaoUser, dados: Dados) {
  const clienteId = user.role === 'aluno'
    ? (await clienteDoAluno(user))?.id
    : dados.clienteId;
  if (!clienteId) return null;
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const [conversa] = await db.select().from(schema.conversas)
    .where(and(eq(schema.conversas.academiaId, user.academiaId),
      eq(schema.conversas.clienteId, cliente.id))).limit(1);
  if (!conversa) return { marcadas: 0 };
  const outroLado = lado(user) === 'aluno' ? 'treinador' : 'aluno';
  const atualizadas = await db.update(schema.mensagens)
    .set({ lida: true, lidaEm: new Date() })
    .where(and(eq(schema.mensagens.academiaId, user.academiaId),
      eq(schema.mensagens.conversaId, conversa.id),
      eq(schema.mensagens.autorLado, outroLado),
      eq(schema.mensagens.lida, false)))
    .returning({ id: schema.mensagens.id });
  return { marcadas: atualizadas.length };
}

async function criarPost(user: ComunicacaoUser, dados: Dados) {
  const texto = textoMensagem(dados.texto);
  if (!texto) throw new Error('Post vazio');
  const imagemUrl = dados.imagemUrl ? urlValida(dados.imagemUrl) : null;
  if (dados.imagemUrl && !imagemUrl) throw new Error('URL da imagem inválida');
  const acad = user.academiaId;
  const [post] = await db.insert(schema.feedPosts).values({
    academiaId: acad, autorId: user.id, texto, imagemUrl,
    fixado: user.role !== 'aluno' && dados.fixado === true,
  }).returning();
  // Notifica quem interessa, sem spam: post do aluno -> personal dele;
  // post do treinador -> alunos dele (personal) ou do tenant (admin).
  if (user.role === 'aluno') {
    const cliente = await clienteDoAluno(user);
    if (cliente?.personalId && cliente.personalId !== user.id) {
      await notificar(acad, cliente.personalId, 'FEED_POST',
        `${cliente.nome} postou no feed`, texto, '/app/personal/comunicacao', post.id);
    }
  } else {
    const condicoes = [eq(schema.clientes.academiaId, acad)];
    if (user.role === 'personal') condicoes.push(eq(schema.clientes.personalId, user.id));
    const clientes = await db.select({ userId: schema.clientes.userId })
      .from(schema.clientes).where(and(...condicoes));
    for (const c of clientes) {
      if (c.userId && c.userId !== user.id) {
        await notificar(acad, c.userId, 'FEED_POST',
          'Novo post no feed da academia', texto, '/app/comunicacao', post.id);
      }
    }
  }
  return post;
}

async function postDoTenant(user: ComunicacaoUser, postId: string) {
  const [post] = await db.select().from(schema.feedPosts)
    .where(and(eq(schema.feedPosts.id, postId),
      eq(schema.feedPosts.academiaId, user.academiaId))).limit(1);
  return post ?? null;
}

async function curtir(user: ComunicacaoUser, dados: Dados) {
  if (!dados.postId) return null;
  const post = await postDoTenant(user, dados.postId);
  if (!post) return null;
  const [existente] = await db.select().from(schema.feedCurtidas)
    .where(and(eq(schema.feedCurtidas.academiaId, user.academiaId),
      eq(schema.feedCurtidas.postId, post.id),
      eq(schema.feedCurtidas.userId, user.id))).limit(1);
  if (existente) {
    await db.delete(schema.feedCurtidas).where(eq(schema.feedCurtidas.id, existente.id));
    return { postId: post.id, curtiu: false };
  }
  await db.insert(schema.feedCurtidas).values({
    academiaId: user.academiaId, postId: post.id, userId: user.id,
  });
  return { postId: post.id, curtiu: true };
}

async function comentar(user: ComunicacaoUser, dados: Dados) {
  const texto = textoMensagem(dados.texto, 1000);
  if (!texto) throw new Error('Comentário vazio');
  if (!dados.postId) return null;
  const post = await postDoTenant(user, dados.postId);
  if (!post) return null;
  const [comentario] = await db.insert(schema.feedComentarios).values({
    academiaId: user.academiaId, postId: post.id, autorId: user.id, texto,
  }).returning();
  if (post.autorId && post.autorId !== user.id) {
    const [autor] = await db.select({ role: schema.users.role }).from(schema.users)
      .where(eq(schema.users.id, post.autorId)).limit(1);
    await notificar(user.academiaId, post.autorId, 'FEED_COMENTARIO',
      'Novo comentário no seu post', texto,
      autor?.role === 'aluno' ? '/app/comunicacao' : '/app/personal/comunicacao',
      post.id);
  }
  return comentario;
}

async function criarTemplate(user: ComunicacaoUser, dados: Dados) {
  exigirTreinador(user);
  const nome = textoLimpo(dados.nome, 120);
  const texto = textoMensagem(dados.texto);
  if (!nome || !texto) throw new Error('Nome e texto do template são obrigatórios');
  const [template] = await db.insert(schema.templatesMensagem).values({
    academiaId: user.academiaId, autorId: user.id, nome,
    categoria: textoLimpo(dados.categoria, 60), texto,
  }).returning();
  return template;
}

/** Renderiza o template pro cliente e monta o wa.me MANUAL (humano clica). */
export async function renderTemplate(user: ComunicacaoUser, dados: Dados) {
  exigirTreinador(user);
  if (!dados.templateId || !dados.clienteId) return null;
  const [template] = await db.select().from(schema.templatesMensagem)
    .where(and(eq(schema.templatesMensagem.id, dados.templateId),
      eq(schema.templatesMensagem.academiaId, user.academiaId))).limit(1);
  const cliente = await clienteVisivel(user, dados.clienteId);
  if (!template || !cliente) return null;
  const [academia] = await db.select({ nome: schema.academias.nome })
    .from(schema.academias).where(eq(schema.academias.id, user.academiaId)).limit(1);
  const texto = renderizarTemplate(template.texto, {
    nome: cliente.nome,
    academia: academia?.nome ?? null,
    personal: user.nome ?? null,
  });
  return {
    templateId: template.id, clienteId: cliente.id, texto,
    // Só o link: quem envia é o humano, clicando. Sem disparo automático.
    whatsappLink: linkWhatsAppTemplate(cliente.telefone, texto),
    envioManual: true,
  };
}

async function notificacaoLida(user: ComunicacaoUser, dados: Dados) {
  const condicoes = [
    eq(schema.notificacoes.academiaId, user.academiaId),
    eq(schema.notificacoes.userId, user.id),
    eq(schema.notificacoes.lida, false),
  ];
  if (dados.notificacaoId) condicoes.push(eq(schema.notificacoes.id, dados.notificacaoId));
  const atualizadas = await db.update(schema.notificacoes)
    .set({ lida: true, lidaEm: new Date() })
    .where(and(...condicoes))
    .returning({ id: schema.notificacoes.id });
  return { marcadas: atualizadas.length };
}

export async function criarComunicacao(
  user: ComunicacaoUser, tipo: ComunicacaoTipo, dados: Dados,
): Promise<any> {
  switch (tipo) {
    case 'evento': return criarEvento(user, dados);
    case 'confirmar_presenca': return confirmarPresenca(user, dados);
    case 'mensagem': return enviarMensagem(user, dados);
    case 'marcar_lidas': return marcarLidas(user, dados);
    case 'post': return criarPost(user, dados);
    case 'curtida': return curtir(user, dados);
    case 'comentario': return comentar(user, dados);
    case 'template': return criarTemplate(user, dados);
    case 'render_template': return renderTemplate(user, dados);
    case 'notificacao_lida': return notificacaoLida(user, dados);
    default: throw new Error('Tipo de comunicação inválido');
  }
}

/** Exclusão com moderação: autor ou admin (template/evento: treinador autor ou admin). */
export async function excluirComunicacao(
  user: ComunicacaoUser, tipo: string, registroId: string,
): Promise<boolean> {
  const acad = user.academiaId;
  const podeModerar = (autorId: string | null) =>
    user.role === 'admin' || autorId === user.id;
  if (tipo === 'evento') {
    exigirTreinador(user);
    const [evento] = await db.select().from(schema.agendaEventos)
      .where(and(eq(schema.agendaEventos.id, registroId),
        eq(schema.agendaEventos.academiaId, acad))).limit(1);
    if (!evento || !podeModerar(evento.autorId)) return false;
    await db.delete(schema.agendaEventos).where(eq(schema.agendaEventos.id, registroId));
    return true;
  }
  if (tipo === 'post') {
    const post = await postDoTenant(user, registroId);
    if (!post || !podeModerar(post.autorId)) return false;
    await db.delete(schema.feedPosts).where(eq(schema.feedPosts.id, registroId));
    return true;
  }
  if (tipo === 'comentario') {
    const [comentario] = await db.select().from(schema.feedComentarios)
      .where(and(eq(schema.feedComentarios.id, registroId),
        eq(schema.feedComentarios.academiaId, acad))).limit(1);
    if (!comentario || !podeModerar(comentario.autorId)) return false;
    await db.delete(schema.feedComentarios).where(eq(schema.feedComentarios.id, registroId));
    return true;
  }
  if (tipo === 'template') {
    exigirTreinador(user);
    const [template] = await db.select().from(schema.templatesMensagem)
      .where(and(eq(schema.templatesMensagem.id, registroId),
        eq(schema.templatesMensagem.academiaId, acad))).limit(1);
    if (!template || !podeModerar(template.autorId)) return false;
    await db.delete(schema.templatesMensagem).where(eq(schema.templatesMensagem.id, registroId));
    return true;
  }
  return false;
}
