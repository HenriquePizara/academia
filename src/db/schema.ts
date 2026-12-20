import {
  pgTable,
  uuid,
  text,
  varchar,
  boolean,
  integer,
  numeric,
  date,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
  pgEnum,
} from 'drizzle-orm/pg-core';

// Fase 1 — multi-academia: cada academia é um tenant. Todas as entidades
// de negócio carregam academiaId; treino_exercicios deriva o tenant do
// treino (sem coluna própria). A academia padrão (seed) usa o id fixo
// 00000000-0000-0000-0000-000000000001 — ver src/lib/tenant.ts e a
// migration 0002_multi_academia.sql, que faz o backfill dos dados atuais.
export const academias = pgTable(
  'academias',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    nome: varchar('nome', { length: 255 }).notNull(),
    slug: varchar('slug', { length: 100 }).notNull(),
    ativa: boolean('ativa').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('academias_slug_key').on(t.slug),
    index('academias_ativa_idx').on(t.ativa),
  ],
);

export const roleEnum = pgEnum('role', ['admin', 'personal', 'aluno']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id')
      .notNull()
      .references(() => academias.id, { onDelete: 'restrict' }),
    email: varchar('email', { length: 255 }).notNull(),
    nome: varchar('nome', { length: 255 }).notNull(),
    avatarUrl: text('avatar_url'),
    role: roleEnum('role').notNull().default('aluno'),
    cref: varchar('cref', { length: 32 }),
    telefone: varchar('telefone', { length: 32 }),
    personalId: uuid('personal_id').references((): any => users.id, { onDelete: 'set null' }),
    provider: varchar('provider', { length: 32 }).notNull().default('google'),
    senhaHash: text('senha_hash'),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // E-mail é único por academia (não mais global): a mesma pessoa pode
    // existir em academias diferentes, mas nunca duplicada num tenant.
    uniqueIndex('users_academia_email_key').on(t.academiaId, t.email),
    index('users_academia_id_idx').on(t.academiaId),
    index('users_role_idx').on(t.role),
    index('users_personal_id_idx').on(t.personalId),
  ],
);

export const grupoMuscularEnum = pgEnum('grupo_muscular', [
  'peito',
  'costas',
  'pernas',
  'ombros',
  'bracos',
  'core',
  'cardio',
  'fullbody',
]);

export const exercicios = pgTable(
  'exercicios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id')
      .notNull()
      .references(() => academias.id, { onDelete: 'restrict' }),
    nome: varchar('nome', { length: 255 }).notNull(),
    grupoMuscular: grupoMuscularEnum('grupo_muscular').notNull(),
    descricao: text('descricao'),
    videoUrl: text('video_url'),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('exercicios_academia_id_idx').on(t.academiaId),
    index('exercicios_owner_id_idx').on(t.ownerId),
    index('exercicios_grupo_idx').on(t.grupoMuscular),
  ],
);

export const treinos = pgTable(
  'treinos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id')
      .notNull()
      .references(() => academias.id, { onDelete: 'restrict' }),
    nome: varchar('nome', { length: 255 }).notNull(),
    personalId: uuid('personal_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    alunoId: uuid('aluno_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    observacoes: text('observacoes'),
    // Fase B: flag ativo (único por aluno, garantido nas queries) e
    // periodização simples por fase/dia (texto livre curto).
    ativo: boolean('ativo').notNull().default(true),
    fase: varchar('fase', { length: 60 }),
    diaSemana: varchar('dia_semana', { length: 30 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('treinos_academia_id_idx').on(t.academiaId),
    index('treinos_personal_id_idx').on(t.personalId),
    index('treinos_aluno_id_idx').on(t.alunoId),
    // Índice da migration avulsa 0001_execucao_unica (reconciliado na Fase B).
    index('treinos_aluno_id_created_idx').on(t.alunoId, t.createdAt),
  ],
);

export const treinoExercicios = pgTable(
  'treino_exercicios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    treinoId: uuid('treino_id')
      .notNull()
      .references(() => treinos.id, { onDelete: 'cascade' }),
    exercicioId: uuid('exercicio_id')
      .notNull()
      .references(() => exercicios.id, { onDelete: 'restrict' }),
    series: integer('series').notNull().default(3),
    repeticoes: varchar('repeticoes', { length: 32 }),
    carga: numeric('carga', { precision: 8, scale: 2 }),
    descansoSegundos: integer('descanso_segundos'),
    ordem: integer('ordem').notNull().default(0),
  },
  (t) => [index('treino_exercicios_treino_id_idx').on(t.treinoId)],
);

export const execucoes = pgTable(
  'execucoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id')
      .notNull()
      .references(() => academias.id, { onDelete: 'restrict' }),
    treinoId: uuid('treino_id')
      .notNull()
      .references(() => treinos.id, { onDelete: 'cascade' }),
    alunoId: uuid('aluno_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dataExecucao: date('data_execucao').notNull(),
    concluido: boolean('concluido').notNull().default(false),
    cargaReal: numeric('carga_real', { precision: 10, scale: 2 }),
    observacao: text('observacao'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('execucoes_academia_id_idx').on(t.academiaId),
    index('execucoes_treino_id_idx').on(t.treinoId),
    index('execucoes_aluno_data_idx').on(t.alunoId, t.dataExecucao),
    // Único da migration avulsa 0001_execucao_unica (reconciliado na Fase B):
    // um aluno não registra duas execuções do mesmo treino na mesma data.
    uniqueIndex('execucoes_treino_aluno_data_key').on(t.treinoId, t.alunoId, t.dataExecucao),
  ],
);

export const consentimentos = pgTable(
  'consentimentos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id')
      .notNull()
      .references(() => academias.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tipo: varchar('tipo', { length: 32 }).notNull(),
    versao: varchar('versao', { length: 16 }).notNull(),
    aceitoEm: timestamp('aceito_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('consentimentos_user_tipo_key').on(t.userId, t.tipo),
    index('consentimentos_academia_id_idx').on(t.academiaId),
  ],
);

export const anamneses = pgTable(
  'anamneses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id')
      .notNull()
      .references(() => academias.id, { onDelete: 'restrict' }),
    alunoId: uuid('aluno_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    respostas: jsonb('respostas').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('anamneses_aluno_id_key').on(t.alunoId),
    index('anamneses_academia_id_idx').on(t.academiaId),
  ],
);

// Fase 2 — Parte B: assinatura mensal da academia no Mercado Pago.
// O preço NÃO está no código: vem de MP_PLAN_AMOUNT_CENTS (a definir).
// A assinatura pertence a uma academia (tenant); o pagamento é da
// academia, não do aluno individual.
export const assinaturaStatusEnum = pgEnum('assinatura_status', [
  'ATIVA',
  'PENDENTE',
  'VENCIDA',
  'CANCELADA',
]);

export const assinaturaMetodoEnum = pgEnum('assinatura_metodo', ['PIX', 'CARTAO']);

export const assinaturas = pgTable(
  'assinaturas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id')
      .notNull()
      .references(() => academias.id, { onDelete: 'restrict' }),
    status: assinaturaStatusEnum('status').notNull().default('PENDENTE'),
    metodo: assinaturaMetodoEnum('metodo'),
    referenciaExterna: varchar('referencia_externa', { length: 128 }).notNull(),
    mpPaymentId: varchar('mp_payment_id', { length: 64 }),
    mpPreapprovalId: varchar('mp_preapproval_id', { length: 64 }),
    valorCentavos: integer('valor_centavos'),
    proximaCobranca: date('proxima_cobranca'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('assinaturas_referencia_externa_key').on(t.referenciaExterna),
    index('assinaturas_academia_id_idx').on(t.academiaId),
  ],
);

export type Academia = typeof academias.$inferSelect;
export type NewAcademia = typeof academias.$inferInsert;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Exercicio = typeof exercicios.$inferSelect;
export type Treino = typeof treinos.$inferSelect;
export type TreinoExercicio = typeof treinoExercicios.$inferSelect;
export type Execucao = typeof execucoes.$inferSelect;
export type Assinatura = typeof assinaturas.$inferSelect;
export type NewAssinatura = typeof assinaturas.$inferInsert;

// Fase 1 comercial (plano Prime x Academia): produtos vendáveis por
// academia, preços, cupons, pedidos (assinaturas vendidas ao aluno) e
// carrinhos abandonados. Valores sempre em centavos (inteiro).
export const produtoTipoEnum = pgEnum('produto_tipo', ['PLANO', 'EVENTO', 'AVULSO', 'SUPLEMENTO']);
export const produtoStatusEnum = pgEnum('produto_status', ['ATIVO', 'RASCUNHO', 'INATIVO']);

export const produtos = pgTable(
  'produtos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    nome: varchar('nome', { length: 255 }).notNull(),
    descricao: text('descricao'),
    tipo: produtoTipoEnum('tipo').notNull().default('PLANO'),
    status: produtoStatusEnum('status').notNull().default('RASCUNHO'),
    duracaoDias: integer('duracao_dias').notNull().default(30),
    vagas: integer('vagas'),
    // Fase F (loja da academia): vitrine de suplementos/produtos.
    categoria: varchar('categoria', { length: 80 }),
    imagemUrl: text('imagem_url'),
    // Null = sem controle de estoque; 0 = esgotado na vitrine.
    estoque: integer('estoque'),
    vitrine: boolean('vitrine').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('produtos_academia_idx').on(t.academiaId), index('produtos_status_idx').on(t.status)],
);

export const precos = pgTable(
  'precos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    produtoId: uuid('produto_id').notNull().references(() => produtos.id, { onDelete: 'cascade' }),
    valorCentavos: integer('valor_centavos').notNull(),
    parcelasMax: integer('parcelas_max').notNull().default(1),
    recorrente: boolean('recorrente').notNull().default(false),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('precos_produto_idx').on(t.produtoId), index('precos_academia_idx').on(t.academiaId)],
);

export const cupomTipoEnum = pgEnum('cupom_tipo', ['PERCENTUAL', 'FIXO']);

export const cupons = pgTable(
  'cupons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    codigo: varchar('codigo', { length: 64 }).notNull(),
    tipo: cupomTipoEnum('tipo').notNull(),
    valor: integer('valor').notNull(), // percentual (1-100) ou centavos
    validade: date('validade'),
    limiteUsos: integer('limite_usos'),
    usos: integer('usos').notNull().default(0),
    produtoId: uuid('produto_id').references(() => produtos.id, { onDelete: 'set null' }),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('cupons_academia_codigo_key').on(t.academiaId, t.codigo),
    index('cupons_academia_idx').on(t.academiaId),
  ],
);

export const pedidoStatusEnum = pgEnum('pedido_status', [
  'PENDENTE', 'PAGO', 'RECUSADO', 'EXPIRADO', 'CANCELADO',
  // Fase F: pedido interno da loja (sem cobrança real) confirmado/
  // entregue pela academia. PAGO continua sendo só checkout MP.
  'CONFIRMADO', 'ENTREGUE',
]);

export const pedidos = pgTable(
  'pedidos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    produtoId: uuid('produto_id').notNull().references(() => produtos.id, { onDelete: 'restrict' }),
    precoId: uuid('preco_id').references(() => precos.id, { onDelete: 'set null' }),
    cupomId: uuid('cupom_id').references(() => cupons.id, { onDelete: 'set null' }),
    alunoId: uuid('aluno_id').references(() => users.id, { onDelete: 'set null' }),
    compradorNome: varchar('comprador_nome', { length: 255 }).notNull(),
    compradorEmail: varchar('comprador_email', { length: 255 }).notNull(),
    compradorTelefone: varchar('comprador_telefone', { length: 32 }),
    status: pedidoStatusEnum('status').notNull().default('PENDENTE'),
    metodo: assinaturaMetodoEnum('metodo'),
    valorBrutoCentavos: integer('valor_bruto_centavos').notNull(),
    descontoCentavos: integer('desconto_centavos').notNull().default(0),
    valorCentavos: integer('valor_centavos').notNull(),
    referenciaExterna: varchar('referencia_externa', { length: 128 }).notNull(),
    mpPaymentId: varchar('mp_payment_id', { length: 64 }),
    mpPreapprovalId: varchar('mp_preapproval_id', { length: 64 }),
    // Fase F: quantidade, origem (LOJA_PUBLICA | ALUNO) e observação
    // do pedido interno registrado pelo aluno na loja da academia.
    quantidade: integer('quantidade').notNull().default(1),
    origem: varchar('origem', { length: 20 }).notNull().default('LOJA_PUBLICA'),
    observacao: text('observacao'),
    vigenciaInicio: date('vigencia_inicio'),
    vigenciaFim: date('vigencia_fim'),
    pagoEm: timestamp('pago_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('pedidos_referencia_externa_key').on(t.referenciaExterna),
    index('pedidos_academia_idx').on(t.academiaId),
    index('pedidos_status_idx').on(t.status),
    index('pedidos_aluno_idx').on(t.alunoId),
  ],
);

export const carrinhoStatusEnum = pgEnum('carrinho_status', [
  'INICIADO', 'ABANDONADO', 'CONVERTIDO', 'RECUPERADO',
]);

export const carrinhosAbandonados = pgTable(
  'carrinhos_abandonados',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    produtoId: uuid('produto_id').references(() => produtos.id, { onDelete: 'set null' }),
    pedidoId: uuid('pedido_id').references(() => pedidos.id, { onDelete: 'set null' }),
    nome: varchar('nome', { length: 255 }),
    email: varchar('email', { length: 255 }),
    telefone: varchar('telefone', { length: 32 }),
    valorCentavos: integer('valor_centavos'),
    status: carrinhoStatusEnum('status').notNull().default('INICIADO'),
    ultimoPasso: varchar('ultimo_passo', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('carrinhos_academia_idx').on(t.academiaId), index('carrinhos_status_idx').on(t.status)],
);

export type Produto = typeof produtos.$inferSelect;
export type Preco = typeof precos.$inferSelect;
export type Cupom = typeof cupons.$inferSelect;
export type Pedido = typeof pedidos.$inferSelect;
export type CarrinhoAbandonado = typeof carrinhosAbandonados.$inferSelect;

// Fase 2 clientes CRM (plano Prime x Academia): cadastro completo do
// cliente/aluno, etiquetas N:N, etapas de atendimento com responsável e
// prazo, e checklist de entregas por cliente. O cliente é uma entidade
// própria (lead/pré-cadastro pode ainda não ter login); quando vira aluno
// com acesso, userId vincula ao usuário existente do tenant.
export const clienteSexoEnum = pgEnum('cliente_sexo', [
  'MASCULINO', 'FEMININO', 'OUTRO', 'NAO_INFORMADO',
]);

export const clienteEtapaEnum = pgEnum('cliente_etapa', [
  'PRE_CADASTRO', 'AGUARDANDO', 'EM_ATENDIMENTO', 'EM_ACOMPANHAMENTO', 'INATIVO',
]);

export const entregaTipoEnum = pgEnum('entrega_tipo', [
  'ANAMNESE', 'TREINO', 'DIETA', 'AVALIACAO', 'FEEDBACK',
]);

export const clientes = pgTable(
  'clientes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    // Login do aluno vinculado (opcional: pré-cadastro ainda não tem acesso).
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    // Personal responsável pelo cliente.
    personalId: uuid('personal_id').references(() => users.id, { onDelete: 'set null' }),
    nome: varchar('nome', { length: 255 }).notNull(),
    email: varchar('email', { length: 255 }),
    telefone: varchar('telefone', { length: 32 }),
    dataNascimento: date('data_nascimento'),
    sexo: clienteSexoEnum('sexo').notNull().default('NAO_INFORMADO'),
    alturaCm: integer('altura_cm'),
    fotoUrl: text('foto_url'),
    observacoes: text('observacoes'),
    etapa: clienteEtapaEnum('etapa').notNull().default('PRE_CADASTRO'),
    // Fase E: opt-in do ranking/gamificação (padrão fora do ranking).
    rankingOptin: boolean('ranking_optin').notNull().default(false),
    etapaResponsavelId: uuid('etapa_responsavel_id').references(() => users.id, { onDelete: 'set null' }),
    etapaPrazo: date('etapa_prazo'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // E-mail único por academia quando informado (NULLs não colidem no PG).
    uniqueIndex('clientes_academia_email_key').on(t.academiaId, t.email),
    uniqueIndex('clientes_user_id_key').on(t.userId),
    index('clientes_academia_idx').on(t.academiaId),
    index('clientes_personal_idx').on(t.personalId),
    index('clientes_etapa_idx').on(t.etapa),
    index('clientes_nascimento_idx').on(t.dataNascimento),
  ],
);

export const etiquetas = pgTable(
  'etiquetas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    nome: varchar('nome', { length: 80 }).notNull(),
    cor: varchar('cor', { length: 16 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('etiquetas_academia_nome_key').on(t.academiaId, t.nome),
    index('etiquetas_academia_idx').on(t.academiaId),
  ],
);

export const clienteEtiquetas = pgTable(
  'cliente_etiquetas',
  {
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    etiquetaId: uuid('etiqueta_id').notNull().references(() => etiquetas.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('cliente_etiquetas_cliente_etiqueta_key').on(t.clienteId, t.etiquetaId),
    index('cliente_etiquetas_academia_idx').on(t.academiaId),
    index('cliente_etiquetas_etiqueta_idx').on(t.etiquetaId),
  ],
);

export const clienteEntregas = pgTable(
  'cliente_entregas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    tipo: entregaTipoEnum('tipo').notNull(),
    concluida: boolean('concluida').notNull().default(false),
    concluidaEm: timestamp('concluida_em', { withTimezone: true }),
    prazo: date('prazo'),
    responsavelId: uuid('responsavel_id').references(() => users.id, { onDelete: 'set null' }),
    observacoes: text('observacoes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('cliente_entregas_cliente_tipo_key').on(t.clienteId, t.tipo),
    index('cliente_entregas_academia_idx').on(t.academiaId),
    index('cliente_entregas_cliente_idx').on(t.clienteId),
  ],
);

export type Cliente = typeof clientes.$inferSelect;
export type NewCliente = typeof clientes.$inferInsert;
export type Etiqueta = typeof etiquetas.$inferSelect;
export type ClienteEtiqueta = typeof clienteEtiquetas.$inferSelect;
export type ClienteEntrega = typeof clienteEntregas.$inferSelect;

// Fase 3 — prescrição ligada ao cliente do CRM: dieta (alimentos do tenant,
// planos alimentares, refeições e itens), cardio, avaliações físicas,
// fotos/exames por URL (upload real fica para fase posterior), feedbacks,
// diário do aluno e notas do treinador. Toda tabela carrega academiaId e
// clienteId; o isolamento é garantido nas queries (prescricao-queries.ts).
export const arquivoTipoEnum = pgEnum('arquivo_tipo', ['FOTO', 'EXAME']);

const baseCliente = {
  academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
  clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
  autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const alimentos = pgTable(
  'alimentos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Fase B: academiaId NULL = base brasileira global (tipo TACO, seed);
    // preenchido = alimento próprio do tenant.
    academiaId: uuid('academia_id').references(() => academias.id, { onDelete: 'restrict' }),
    nome: varchar('nome', { length: 160 }).notNull(),
    categoria: varchar('categoria', { length: 60 }),
    fonte: varchar('fonte', { length: 60 }),
    fibraG: numeric('fibra_g', { precision: 7, scale: 1 }).notNull().default('0'),
    porcaoGramas: integer('porcao_gramas').notNull().default(100),
    medidaCaseira: varchar('medida_caseira', { length: 80 }),
    medidaCaseiraGramas: integer('medida_caseira_gramas'),
    // Porção de referência dos macros, ex.: "100 g", "1 unidade (50 g)".
    porcao: varchar('porcao', { length: 80 }).notNull().default('100 g'),
    kcal: numeric('kcal', { precision: 8, scale: 1 }).notNull().default('0'),
    proteinaG: numeric('proteina_g', { precision: 7, scale: 1 }).notNull().default('0'),
    carboG: numeric('carbo_g', { precision: 7, scale: 1 }).notNull().default('0'),
    gorduraG: numeric('gordura_g', { precision: 7, scale: 1 }).notNull().default('0'),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('alimentos_academia_nome_key').on(t.academiaId, t.nome),
    index('alimentos_academia_idx').on(t.academiaId),
  ],
);

export const planosAlimentares = pgTable(
  'planos_alimentares',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...baseCliente,
    titulo: varchar('titulo', { length: 160 }).notNull(),
    objetivo: varchar('objetivo', { length: 160 }),
    kcalMeta: integer('kcal_meta'),
    // Fase B: metas de macro (g/dia) vindas do cálculo energético.
    proteinaMetaG: integer('proteina_meta_g'),
    carboMetaG: integer('carbo_meta_g'),
    gorduraMetaG: integer('gordura_meta_g'),
    fibraMetaG: integer('fibra_meta_g'),
    inicio: date('inicio'),
    fim: date('fim'),
    ativo: boolean('ativo').notNull().default(true),
    observacoes: text('observacoes'),
  },
  (t) => [
    index('planos_alimentares_academia_idx').on(t.academiaId),
    index('planos_alimentares_cliente_idx').on(t.clienteId),
  ],
);

export const refeicoes = pgTable(
  'refeicoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    planoId: uuid('plano_id').notNull().references(() => planosAlimentares.id, { onDelete: 'cascade' }),
    nome: varchar('nome', { length: 120 }).notNull(),
    horario: varchar('horario', { length: 5 }),
    ordem: integer('ordem').notNull().default(0),
    observacoes: text('observacoes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('refeicoes_academia_idx').on(t.academiaId),
    index('refeicoes_plano_idx').on(t.planoId),
  ],
);

export const refeicaoAlimentos = pgTable(
  'refeicao_alimentos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    refeicaoId: uuid('refeicao_id').notNull().references(() => refeicoes.id, { onDelete: 'cascade' }),
    alimentoId: uuid('alimento_id').notNull().references(() => alimentos.id, { onDelete: 'restrict' }),
    // Quantidade em múltiplos da porção de referência (1 = uma porção).
    quantidade: numeric('quantidade', { precision: 6, scale: 2 }).notNull().default('1'),
    // Fase B: quantidade em gramas (fonte do cálculo quando presente),
    // medida caseira exibida e substitutos/equivalentes (snapshot JSON).
    gramas: integer('gramas'),
    medidaCaseira: varchar('medida_caseira', { length: 80 }),
    substitutos: jsonb('substitutos'),
    ordem: integer('ordem').notNull().default(0),
    observacoes: text('observacoes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('refeicao_alimentos_academia_idx').on(t.academiaId),
    index('refeicao_alimentos_refeicao_idx').on(t.refeicaoId),
  ],
);

export const planosCardio = pgTable(
  'planos_cardio',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...baseCliente,
    titulo: varchar('titulo', { length: 160 }).notNull(),
    modalidade: varchar('modalidade', { length: 80 }).notNull(),
    frequenciaSemana: integer('frequencia_semana'),
    duracaoMin: integer('duracao_min'),
    intensidade: varchar('intensidade', { length: 80 }),
    inicio: date('inicio'),
    fim: date('fim'),
    ativo: boolean('ativo').notNull().default(true),
    observacoes: text('observacoes'),
  },
  (t) => [
    index('planos_cardio_academia_idx').on(t.academiaId),
    index('planos_cardio_cliente_idx').on(t.clienteId),
  ],
);

export const avaliacoesFisicas = pgTable(
  'avaliacoes_fisicas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...baseCliente,
    data: date('data').notNull(),
    pesoKg: numeric('peso_kg', { precision: 6, scale: 2 }),
    alturaCm: integer('altura_cm'),
    gorduraPct: numeric('gordura_pct', { precision: 5, scale: 2 }),
    massaMuscularKg: numeric('massa_muscular_kg', { precision: 6, scale: 2 }),
    cinturaCm: numeric('cintura_cm', { precision: 6, scale: 1 }),
    quadrilCm: numeric('quadril_cm', { precision: 6, scale: 1 }),
    peitoCm: numeric('peito_cm', { precision: 6, scale: 1 }),
    bracoCm: numeric('braco_cm', { precision: 6, scale: 1 }),
    coxaCm: numeric('coxa_cm', { precision: 6, scale: 1 }),
    observacoes: text('observacoes'),
  },
  (t) => [
    index('avaliacoes_academia_idx').on(t.academiaId),
    index('avaliacoes_cliente_idx').on(t.clienteId),
  ],
);

export const clienteArquivos = pgTable(
  'cliente_arquivos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...baseCliente,
    tipo: arquivoTipoEnum('tipo').notNull(),
    titulo: varchar('titulo', { length: 160 }).notNull(),
    // Foto/exame por URL nesta fase; upload com storage é fase posterior.
    url: text('url').notNull(),
    data: date('data'),
    observacoes: text('observacoes'),
  },
  (t) => [
    index('cliente_arquivos_academia_idx').on(t.academiaId),
    index('cliente_arquivos_cliente_idx').on(t.clienteId),
  ],
);

export const feedbacks = pgTable(
  'feedbacks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...baseCliente,
    // Quem escreveu: 'treinador' (personal/admin) ou 'aluno'.
    autorTipo: varchar('autor_tipo', { length: 16 }).notNull().default('treinador'),
    nota: integer('nota'),
    texto: text('texto').notNull(),
  },
  (t) => [
    index('feedbacks_academia_idx').on(t.academiaId),
    index('feedbacks_cliente_idx').on(t.clienteId),
  ],
);

export const diarioRegistros = pgTable(
  'diario_registros',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...baseCliente,
    data: date('data').notNull(),
    humor: integer('humor'),
    sonoHoras: numeric('sono_horas', { precision: 4, scale: 1 }),
    aguaMl: integer('agua_ml'),
    texto: text('texto'),
    // Fase C (adesão): o que o aluno fez no dia. Booleanos anuláveis —
    // null = não informado, diferente de false = não fez. Foto por URL
    // (upload real fora, como nas fases anteriores). registradoEm é o
    // instante do último registro do dia (data/hora exibidos ao aluno).
    refeicaoFeita: boolean('refeicao_feita'),
    treinoFeito: boolean('treino_feito'),
    pesoKg: numeric('peso_kg', { precision: 6, scale: 2 }),
    fotoUrl: text('foto_url'),
    registradoEm: timestamp('registrado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('diario_cliente_data_key').on(t.clienteId, t.data),
    index('diario_academia_idx').on(t.academiaId),
    index('diario_cliente_idx').on(t.clienteId),
  ],
);

export const notasCliente = pgTable(
  'notas_cliente',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...baseCliente,
    titulo: varchar('titulo', { length: 160 }),
    texto: text('texto').notNull(),
    fixada: boolean('fixada').notNull().default(false),
    // Fase C: nota com visivelAluno=true é ORIENTAÇÃO do treinador e o
    // aluno vê; false (padrão) segue nota interna, nunca entregue ao aluno.
    visivelAluno: boolean('visivel_aluno').notNull().default(false),
  },
  (t) => [
    index('notas_academia_idx').on(t.academiaId),
    index('notas_cliente_idx').on(t.clienteId),
  ],
);

export type Alimento = typeof alimentos.$inferSelect;
export type PlanoAlimentar = typeof planosAlimentares.$inferSelect;
export type Refeicao = typeof refeicoes.$inferSelect;
export type RefeicaoAlimento = typeof refeicaoAlimentos.$inferSelect;
export type PlanoCardio = typeof planosCardio.$inferSelect;
export type AvaliacaoFisica = typeof avaliacoesFisicas.$inferSelect;
export type ClienteArquivo = typeof clienteArquivos.$inferSelect;
export type Feedback = typeof feedbacks.$inferSelect;
export type DiarioRegistro = typeof diarioRegistros.$inferSelect;
export type NotaCliente = typeof notasCliente.$inferSelect;

// Fase 4 — bibliotecas e conteúdo: modelos reutilizáveis de treino, dieta
// (cardápio) e cardio do tenant, técnicas de treino, cursos com aulas por
// URL, grupos de clientes e desafios com participantes/progresso. Aplicar
// um modelo clona os registros reais das fases anteriores (treinos,
// planos_alimentares, planos_cardio) sem alterar o modelo. Toda tabela
// carrega academiaId; isolamento nas queries (bibliotecas-queries.ts).
export const modeloTipoEnum = pgEnum('modelo_tipo', ['TREINO', 'DIETA', 'CARDIO']);

export const modelos = pgTable(
  'modelos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    tipo: modeloTipoEnum('tipo').notNull(),
    titulo: varchar('titulo', { length: 160 }).notNull(),
    descricao: text('descricao'),
    objetivo: varchar('objetivo', { length: 160 }),
    // Campos do modelo de cardio (nulos nos demais tipos).
    modalidade: varchar('modalidade', { length: 80 }),
    frequenciaSemana: integer('frequencia_semana'),
    duracaoMin: integer('duracao_min'),
    intensidade: varchar('intensidade', { length: 80 }),
    // Meta do modelo de dieta.
    kcalMeta: integer('kcal_meta'),
    proteinaMetaG: integer('proteina_meta_g'),
    carboMetaG: integer('carbo_meta_g'),
    gorduraMetaG: integer('gordura_meta_g'),
    fibraMetaG: integer('fibra_meta_g'),
    favorito: boolean('favorito').notNull().default(false),
    observacoes: text('observacoes'),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('modelos_academia_idx').on(t.academiaId),
    index('modelos_tipo_idx').on(t.tipo),
  ],
);

export const modeloTreinoExercicios = pgTable(
  'modelo_treino_exercicios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    modeloId: uuid('modelo_id').notNull().references(() => modelos.id, { onDelete: 'cascade' }),
    exercicioId: uuid('exercicio_id').notNull().references(() => exercicios.id, { onDelete: 'restrict' }),
    series: integer('series').notNull().default(3),
    repeticoes: varchar('repeticoes', { length: 32 }),
    carga: numeric('carga', { precision: 8, scale: 2 }),
    descansoSegundos: integer('descanso_segundos'),
    ordem: integer('ordem').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('modelo_treino_ex_academia_idx').on(t.academiaId),
    index('modelo_treino_ex_modelo_idx').on(t.modeloId),
  ],
);

export const modeloRefeicoes = pgTable(
  'modelo_refeicoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    modeloId: uuid('modelo_id').notNull().references(() => modelos.id, { onDelete: 'cascade' }),
    nome: varchar('nome', { length: 120 }).notNull(),
    horario: varchar('horario', { length: 5 }),
    ordem: integer('ordem').notNull().default(0),
    observacoes: text('observacoes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('modelo_refeicoes_academia_idx').on(t.academiaId),
    index('modelo_refeicoes_modelo_idx').on(t.modeloId),
  ],
);

export const modeloRefeicaoAlimentos = pgTable(
  'modelo_refeicao_alimentos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    refeicaoId: uuid('refeicao_id').notNull().references(() => modeloRefeicoes.id, { onDelete: 'cascade' }),
    alimentoId: uuid('alimento_id').notNull().references(() => alimentos.id, { onDelete: 'restrict' }),
    quantidade: numeric('quantidade', { precision: 6, scale: 2 }).notNull().default('1'),
    gramas: integer('gramas'),
    medidaCaseira: varchar('medida_caseira', { length: 80 }),
    substitutos: jsonb('substitutos'),
    ordem: integer('ordem').notNull().default(0),
    observacoes: text('observacoes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('modelo_ref_alim_academia_idx').on(t.academiaId),
    index('modelo_ref_alim_refeicao_idx').on(t.refeicaoId),
  ],
);

export const tecnicas = pgTable(
  'tecnicas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    nome: varchar('nome', { length: 160 }).notNull(),
    descricao: text('descricao'),
    // Vídeo da técnica por URL (upload real é fase posterior, como na Fase 3).
    videoUrl: text('video_url'),
    grupoMuscular: varchar('grupo_muscular', { length: 40 }),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('tecnicas_academia_nome_key').on(t.academiaId, t.nome),
    index('tecnicas_academia_idx').on(t.academiaId),
  ],
);

export const cursos = pgTable(
  'cursos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    titulo: varchar('titulo', { length: 160 }).notNull(),
    descricao: text('descricao'),
    capaUrl: text('capa_url'),
    // Aluno só enxerga curso publicado (e aulas publicadas).
    publicado: boolean('publicado').notNull().default(false),
    ordem: integer('ordem').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('cursos_academia_idx').on(t.academiaId)],
);

export const cursoAulas = pgTable(
  'curso_aulas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    cursoId: uuid('curso_id').notNull().references(() => cursos.id, { onDelete: 'cascade' }),
    titulo: varchar('titulo', { length: 160 }).notNull(),
    descricao: text('descricao'),
    url: text('url').notNull(),
    duracaoMin: integer('duracao_min'),
    ordem: integer('ordem').notNull().default(0),
    publicado: boolean('publicado').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('curso_aulas_academia_idx').on(t.academiaId),
    index('curso_aulas_curso_idx').on(t.cursoId),
  ],
);

export const grupos = pgTable(
  'grupos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    nome: varchar('nome', { length: 160 }).notNull(),
    descricao: text('descricao'),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('grupos_academia_nome_key').on(t.academiaId, t.nome),
    index('grupos_academia_idx').on(t.academiaId),
  ],
);

export const grupoMembros = pgTable(
  'grupo_membros',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    grupoId: uuid('grupo_id').notNull().references(() => grupos.id, { onDelete: 'cascade' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('grupo_membros_grupo_cliente_key').on(t.grupoId, t.clienteId),
    index('grupo_membros_academia_idx').on(t.academiaId),
    index('grupo_membros_cliente_idx').on(t.clienteId),
  ],
);

export const desafios = pgTable(
  'desafios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    grupoId: uuid('grupo_id').references(() => grupos.id, { onDelete: 'set null' }),
    titulo: varchar('titulo', { length: 160 }).notNull(),
    descricao: text('descricao'),
    inicio: date('inicio'),
    fim: date('fim'),
    metaDescricao: varchar('meta_descricao', { length: 160 }),
    metaValor: numeric('meta_valor', { precision: 10, scale: 2 }),
    unidade: varchar('unidade', { length: 32 }),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('desafios_academia_idx').on(t.academiaId),
    index('desafios_grupo_idx').on(t.grupoId),
  ],
);

export const desafioParticipantes = pgTable(
  'desafio_participantes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    desafioId: uuid('desafio_id').notNull().references(() => desafios.id, { onDelete: 'cascade' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    progresso: numeric('progresso', { precision: 10, scale: 2 }).notNull().default('0'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('desafio_part_desafio_cliente_key').on(t.desafioId, t.clienteId),
    index('desafio_part_academia_idx').on(t.academiaId),
    index('desafio_part_cliente_idx').on(t.clienteId),
  ],
);

export type Modelo = typeof modelos.$inferSelect;
export type ModeloTreinoExercicio = typeof modeloTreinoExercicios.$inferSelect;
export type ModeloRefeicao = typeof modeloRefeicoes.$inferSelect;
export type Tecnica = typeof tecnicas.$inferSelect;
export type Curso = typeof cursos.$inferSelect;
export type CursoAula = typeof cursoAulas.$inferSelect;
export type Grupo = typeof grupos.$inferSelect;
export type GrupoMembro = typeof grupoMembros.$inferSelect;
export type Desafio = typeof desafios.$inferSelect;
export type DesafioParticipante = typeof desafioParticipantes.$inferSelect;

// Fase 5 — comunicação: agenda de compromissos/aulas com confirmação de
// presença, chat interno treinador↔aluno (conversa por cliente), feed da
// comunidade do tenant (post/curtida/comentário), templates de mensagem
// com variáveis (WhatsApp só manual via wa.me, regra do Henrique: nenhum
// disparo automático) e notificações in-app (sem push externo nesta
// fatia). Toda tabela carrega academiaId; isolamento nas queries
// (comunicacao-queries.ts).
export const presencaStatusEnum = pgEnum('presenca_status', [
  'PENDENTE', 'CONFIRMADO', 'RECUSADO',
]);
export const notificacaoTipoEnum = pgEnum('notificacao_tipo', [
  'MENSAGEM', 'AGENDA', 'FEED_POST', 'FEED_COMENTARIO', 'PRESENCA',
  // Fase C: registro do aluno, orientação/meta nova e lembrete de retorno.
  'ADESAO',
  // Fase D: pré-avaliação/lead público novo (treinador) e régua de
  // retenção (aluno, manual pelo painel — WhatsApp nunca automático).
  'CAPTACAO', 'RETENCAO',
  // Fase F: pedido interno da loja e liberação de conteúdo pago.
  'LOJA', 'CONTEUDO',
]);

export const agendaEventos = pgTable(
  'agenda_eventos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    grupoId: uuid('grupo_id').references(() => grupos.id, { onDelete: 'set null' }),
    titulo: varchar('titulo', { length: 160 }).notNull(),
    descricao: text('descricao'),
    data: date('data').notNull(),
    horaInicio: varchar('hora_inicio', { length: 5 }),
    horaFim: varchar('hora_fim', { length: 5 }),
    local: varchar('local', { length: 160 }),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('agenda_eventos_academia_idx').on(t.academiaId),
    index('agenda_eventos_data_idx').on(t.data),
  ],
);

export const agendaParticipantes = pgTable(
  'agenda_participantes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    eventoId: uuid('evento_id').notNull().references(() => agendaEventos.id, { onDelete: 'cascade' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    status: presencaStatusEnum('status').notNull().default('PENDENTE'),
    respondidoEm: timestamp('respondido_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('agenda_part_evento_cliente_key').on(t.eventoId, t.clienteId),
    index('agenda_part_academia_idx').on(t.academiaId),
    index('agenda_part_cliente_idx').on(t.clienteId),
  ],
);

export const conversas = pgTable(
  'conversas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    personalId: uuid('personal_id').references(() => users.id, { onDelete: 'set null' }),
    ultimaMensagemEm: timestamp('ultima_mensagem_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('conversas_cliente_key').on(t.clienteId),
    index('conversas_academia_idx').on(t.academiaId),
  ],
);

export const mensagens = pgTable(
  'mensagens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    conversaId: uuid('conversa_id').notNull().references(() => conversas.id, { onDelete: 'cascade' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    // Lado de quem escreveu: 'treinador' (admin/personal) ou 'aluno'.
    // `lida` = lida pelo outro lado; alimenta o contador de não lidas.
    autorLado: varchar('autor_lado', { length: 16 }).notNull(),
    texto: text('texto').notNull(),
    lida: boolean('lida').notNull().default(false),
    lidaEm: timestamp('lida_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('mensagens_academia_idx').on(t.academiaId),
    index('mensagens_conversa_idx').on(t.conversaId),
  ],
);

export const feedPosts = pgTable(
  'feed_posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    texto: text('texto').notNull(),
    imagemUrl: text('imagem_url'),
    fixado: boolean('fixado').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('feed_posts_academia_idx').on(t.academiaId)],
);

export const feedCurtidas = pgTable(
  'feed_curtidas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    postId: uuid('post_id').notNull().references(() => feedPosts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('feed_curtidas_post_user_key').on(t.postId, t.userId),
    index('feed_curtidas_academia_idx').on(t.academiaId),
  ],
);

export const feedComentarios = pgTable(
  'feed_comentarios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    postId: uuid('post_id').notNull().references(() => feedPosts.id, { onDelete: 'cascade' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    texto: text('texto').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('feed_comentarios_academia_idx').on(t.academiaId),
    index('feed_comentarios_post_idx').on(t.postId),
  ],
);

export const templatesMensagem = pgTable(
  'templates_mensagem',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    nome: varchar('nome', { length: 120 }).notNull(),
    categoria: varchar('categoria', { length: 60 }),
    // Texto com variáveis {{nome}}, {{primeiro_nome}}, {{academia}},
    // {{personal}}. O envio é manual: o painel monta o link wa.me e o
    // humano clica — nada dispara sozinho.
    texto: text('texto').notNull(),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('templates_academia_nome_key').on(t.academiaId, t.nome),
    index('templates_academia_idx').on(t.academiaId),
  ],
);

export const notificacoes = pgTable(
  'notificacoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    // Destinatário (login). Só in-app nesta fatia, sem push externo.
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tipo: notificacaoTipoEnum('tipo').notNull(),
    titulo: varchar('titulo', { length: 160 }).notNull(),
    texto: text('texto'),
    link: varchar('link', { length: 255 }),
    referenciaId: uuid('referencia_id'),
    lida: boolean('lida').notNull().default(false),
    lidaEm: timestamp('lida_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('notificacoes_academia_idx').on(t.academiaId),
    index('notificacoes_user_idx').on(t.userId),
  ],
);

export type AgendaEvento = typeof agendaEventos.$inferSelect;
export type AgendaParticipante = typeof agendaParticipantes.$inferSelect;
export type Conversa = typeof conversas.$inferSelect;
export type Mensagem = typeof mensagens.$inferSelect;
export type FeedPost = typeof feedPosts.$inferSelect;
export type FeedCurtida = typeof feedCurtidas.$inferSelect;
export type FeedComentario = typeof feedComentarios.$inferSelect;
export type TemplateMensagem = typeof templatesMensagem.$inferSelect;
export type Notificacao = typeof notificacoes.$inferSelect;

// Fase 6 — financeiro: livro de transações do tenant (receita/despesa,
// valores SEMPRE em centavos inteiros), contas a receber/mensalidade como
// receita pendente do mesmo livro (fonte única, sem tabela paralela),
// solicitações de saque (só registro/aprovação interna — nenhuma
// transferência real) e contestações/chargebacks registrados (só
// acompanhamento — nenhuma disputa real no provedor). Mercado Pago segue
// sem credenciais/webhook por decisão do Henrique: nada aqui chama API de
// pagamento nem move dinheiro. Pedidos/assinaturas das fases anteriores
// continuam fonte de verdade do checkout e entram só como leitura/vínculo.
// Sem dado bancário completo no banco: destino de saque só mascarado.
export const transacaoTipoEnum = pgEnum('transacao_tipo', ['RECEITA', 'DESPESA']);
export const transacaoOrigemEnum = pgEnum('transacao_origem', [
  'MANUAL', 'MENSALIDADE', 'PEDIDO', 'ASSINATURA',
]);
export const transacaoStatusEnum = pgEnum('transacao_status', [
  'PENDENTE', 'PAGO', 'CANCELADO', 'ESTORNADO',
]);
export const transacaoMetodoEnum = pgEnum('transacao_metodo', [
  'PIX', 'CARTAO', 'BOLETO', 'DINHEIRO', 'TRANSFERENCIA', 'OUTRO',
]);
export const saqueStatusEnum = pgEnum('saque_status', [
  'SOLICITADA', 'APROVADA', 'RECUSADA', 'PAGA',
]);
export const contestacaoStatusEnum = pgEnum('contestacao_status', [
  'ABERTA', 'EM_ANALISE', 'GANHA', 'PERDIDA',
]);

export const transacoesFinanceiras = pgTable(
  'transacoes_financeiras',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    clienteId: uuid('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    pedidoId: uuid('pedido_id').references(() => pedidos.id, { onDelete: 'set null' }),
    assinaturaId: uuid('assinatura_id').references(() => assinaturas.id, { onDelete: 'set null' }),
    tipo: transacaoTipoEnum('tipo').notNull(),
    categoria: varchar('categoria', { length: 80 }).notNull(),
    descricao: varchar('descricao', { length: 255 }).notNull(),
    valorCentavos: integer('valor_centavos').notNull(),
    origem: transacaoOrigemEnum('origem').notNull().default('MANUAL'),
    status: transacaoStatusEnum('status').notNull().default('PENDENTE'),
    metodo: transacaoMetodoEnum('metodo'),
    vencimento: date('vencimento'),
    pagoEm: date('pago_em'),
    referenciaExterna: varchar('referencia_externa', { length: 128 }),
    observacoes: text('observacoes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('transacoes_academia_referencia_key').on(t.academiaId, t.referenciaExterna),
    index('transacoes_academia_idx').on(t.academiaId),
    index('transacoes_cliente_idx').on(t.clienteId),
    index('transacoes_status_idx').on(t.status),
    index('transacoes_vencimento_idx').on(t.vencimento),
  ],
);

export const solicitacoesSaque = pgTable(
  'solicitacoes_saque',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    solicitanteId: uuid('solicitante_id').references(() => users.id, { onDelete: 'set null' }),
    aprovadorId: uuid('aprovador_id').references(() => users.id, { onDelete: 'set null' }),
    valorCentavos: integer('valor_centavos').notNull(),
    // Só apelido/máscara (ex.: "Pix ••••9229"). Nunca chave/conta completa:
    // a máscara é aplicada no servidor antes de gravar (financeiro.ts).
    destinoMascarado: varchar('destino_mascarado', { length: 120 }).notNull(),
    status: saqueStatusEnum('status').notNull().default('SOLICITADA'),
    observacoes: text('observacoes'),
    decididoEm: timestamp('decidido_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('saques_academia_idx').on(t.academiaId),
    index('saques_status_idx').on(t.status),
  ],
);

export const contestacoes = pgTable(
  'contestacoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    transacaoId: uuid('transacao_id').references(() => transacoesFinanceiras.id, { onDelete: 'set null' }),
    pedidoId: uuid('pedido_id').references(() => pedidos.id, { onDelete: 'set null' }),
    clienteId: uuid('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    motivo: varchar('motivo', { length: 255 }).notNull(),
    valorCentavos: integer('valor_centavos').notNull(),
    prazo: date('prazo'),
    status: contestacaoStatusEnum('status').notNull().default('ABERTA'),
    referenciaExterna: varchar('referencia_externa', { length: 128 }),
    observacoes: text('observacoes'),
    resolvidaEm: timestamp('resolvida_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('contestacoes_academia_idx').on(t.academiaId),
    index('contestacoes_status_idx').on(t.status),
    index('contestacoes_cliente_idx').on(t.clienteId),
  ],
);

export type TransacaoFinanceira = typeof transacoesFinanceiras.$inferSelect;
export type SolicitacaoSaque = typeof solicitacoesSaque.$inferSelect;
export type Contestacao = typeof contestacoes.$inferSelect;

// Fase 7 — plataforma e IA: permissões granulares por colaborador,
// configurações do tenant (+ modelos reutilizáveis), integrações
// (chaves de API só com hash, webhooks de saída com log de entregas),
// pesquisas NPS e respostas. Copiloto/relatórios são leitura sobre os
// dados das fases anteriores (sem tabela própria). Toda tabela carrega
// academiaId; isolamento nas queries (plataforma-queries.ts).
// Segredo de webhook: guardado para assinar HMAC, exibido uma vez na
// criação e mascarado/nunca selecionado depois. Chave de API: só o
// hash SHA-256 fica no banco, o valor completo aparece uma vez.
export const usuarioPermissoes = pgTable(
  'usuario_permissoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    // financeiro | biblioteca | comunicacao | relatorios |
    // configuracoes | integracoes (validado em plataforma.ts).
    // Linha ausente = padrão do papel; concedido=false revoga.
    permissao: varchar('permissao', { length: 32 }).notNull(),
    concedido: boolean('concedido').notNull().default(true),
    atualizadoPorId: uuid('atualizado_por_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('usuario_permissoes_user_permissao_key').on(t.userId, t.permissao),
    index('usuario_permissoes_academia_idx').on(t.academiaId),
    index('usuario_permissoes_user_idx').on(t.userId),
  ],
);

export const academiaConfiguracoes = pgTable(
  'academia_configuracoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    nomeExibicao: varchar('nome_exibicao', { length: 255 }),
    logoUrl: text('logo_url'),
    corPrimaria: varchar('cor_primaria', { length: 7 }),
    fusoHorario: varchar('fuso_horario', { length: 64 }).notNull().default('America/Sao_Paulo'),
    moeda: varchar('moeda', { length: 3 }).notNull().default('BRL'),
    diasAlertaVencimento: integer('dias_alerta_vencimento').notNull().default(7),
    diasAlertaAniversario: integer('dias_alerta_aniversario').notNull().default(7),
    // Toggles de módulos: { financeiro: true, biblioteca: true, ... }
    modulos: jsonb('modulos').notNull().default({}),
    atualizadoPorId: uuid('atualizado_por_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('academia_configuracoes_academia_key').on(t.academiaId)],
);

export const configuracaoModelos = pgTable(
  'configuracao_modelos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    nome: varchar('nome', { length: 120 }).notNull(),
    descricao: text('descricao'),
    config: jsonb('config').notNull(),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('config_modelos_academia_nome_key').on(t.academiaId, t.nome),
    index('config_modelos_academia_idx').on(t.academiaId),
  ],
);

export const chavesApi = pgTable(
  'chaves_api',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    nome: varchar('nome', { length: 120 }).notNull(),
    // Prefixo visível para identificar a chave (ex.: wb_live_ab12cd34).
    prefixo: varchar('prefixo', { length: 32 }).notNull(),
    // Só o hash SHA-256 do valor completo; nunca o valor em si.
    hash: varchar('hash', { length: 64 }).notNull(),
    escopo: varchar('escopo', { length: 16 }).notNull().default('leitura'),
    ultimoUsoEm: timestamp('ultimo_uso_em', { withTimezone: true }),
    revogadaEm: timestamp('revogada_em', { withTimezone: true }),
    criadaPorId: uuid('criada_por_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('chaves_api_hash_key').on(t.hash),
    index('chaves_api_academia_idx').on(t.academiaId),
  ],
);

export const webhooks = pgTable(
  'webhooks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    nome: varchar('nome', { length: 120 }).notNull(),
    url: text('url').notNull(),
    // Lista de eventos assinados (ex.: ["nps.resposta","teste"]).
    eventos: jsonb('eventos').notNull().default([]),
    // Segredo HMAC: exibido uma vez na criação; depois só máscara.
    segredo: varchar('segredo', { length: 128 }).notNull(),
    ativo: boolean('ativo').notNull().default(true),
    criadoPorId: uuid('criado_por_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('webhooks_academia_idx').on(t.academiaId)],
);

export const webhookEntregaStatusEnum = pgEnum('webhook_entrega_status', [
  'PENDENTE', 'ENVIADA', 'FALHOU',
]);

export const webhookEntregas = pgTable(
  'webhook_entregas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    webhookId: uuid('webhook_id').notNull().references(() => webhooks.id, { onDelete: 'cascade' }),
    evento: varchar('evento', { length: 64 }).notNull(),
    payload: jsonb('payload').notNull(),
    status: webhookEntregaStatusEnum('status').notNull().default('PENDENTE'),
    httpStatus: integer('http_status'),
    erro: text('erro'),
    tentativas: integer('tentativas').notNull().default(0),
    enviadoEm: timestamp('enviado_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('webhook_entregas_academia_idx').on(t.academiaId),
    index('webhook_entregas_webhook_idx').on(t.webhookId),
    index('webhook_entregas_status_idx').on(t.status),
  ],
);

export const npsPesquisas = pgTable(
  'nps_pesquisas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    titulo: varchar('titulo', { length: 160 }).notNull(),
    pergunta: varchar('pergunta', { length: 255 }).notNull()
      .default('De 0 a 10, quanto você recomendaria nossa academia?'),
    ativa: boolean('ativa').notNull().default(true),
    inicio: date('inicio'),
    fim: date('fim'),
    criadaPorId: uuid('criada_por_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('nps_pesquisas_academia_idx').on(t.academiaId),
    index('nps_pesquisas_ativa_idx').on(t.ativa),
  ],
);

export const npsRespostas = pgTable(
  'nps_respostas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    pesquisaId: uuid('pesquisa_id').notNull().references(() => npsPesquisas.id, { onDelete: 'cascade' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    nota: integer('nota').notNull(),
    comentario: text('comentario'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('nps_respostas_pesquisa_cliente_key').on(t.pesquisaId, t.clienteId),
    index('nps_respostas_academia_idx').on(t.academiaId),
    index('nps_respostas_pesquisa_idx').on(t.pesquisaId),
  ],
);

export type UsuarioPermissao = typeof usuarioPermissoes.$inferSelect;
export type AcademiaConfiguracao = typeof academiaConfiguracoes.$inferSelect;
export type ConfiguracaoModelo = typeof configuracaoModelos.$inferSelect;
export type ChaveApi = typeof chavesApi.$inferSelect;
export type Webhook = typeof webhooks.$inferSelect;
export type WebhookEntrega = typeof webhookEntregas.$inferSelect;
export type NpsPesquisa = typeof npsPesquisas.$inferSelect;
export type NpsResposta = typeof npsRespostas.$inferSelect;

// Web Push (19/12/2026, autorização do Henrique): inscrição de
// dispositivo por usuário para notificação push do PWA (VAPID).
// Endpoint único: mesmo aparelho trocando de login migra a inscrição.
// Subscription expirada (404/410 do provedor) é apagada no envio.
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: varchar('p256dh', { length: 200 }).notNull(),
    auth: varchar('auth', { length: 64 }).notNull(),
    userAgent: varchar('user_agent', { length: 300 }),
    ultimoEnvioEm: timestamp('ultimo_envio_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('push_subscriptions_endpoint_key').on(t.endpoint),
    index('push_subscriptions_academia_idx').on(t.academiaId),
    index('push_subscriptions_user_idx').on(t.userId),
  ],
);

export type PushSubscription = typeof pushSubscriptions.$inferSelect;

// Fase B (WebDiet) — cálculo energético, receitas e favoritos polimórficos.
// Dieta/refeições/itens reaproveitam planos_alimentares/refeicoes/
// refeicao_alimentos das fases 3–4; alimentos ganha base global (NULL).
export const calculosEnergeticos = pgTable(
  'calculos_energeticos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...baseCliente,
    avaliacaoId: uuid('avaliacao_id').references(() => avaliacoesFisicas.id, { onDelete: 'set null' }),
    equacao: varchar('equacao', { length: 20 }).notNull().default('MIFFLIN'),
    sexo: varchar('sexo', { length: 12 }).notNull(),
    idade: integer('idade').notNull(),
    pesoKg: numeric('peso_kg', { precision: 6, scale: 2 }).notNull(),
    alturaCm: integer('altura_cm').notNull(),
    fatorAtividade: numeric('fator_atividade', { precision: 4, scale: 3 }).notNull(),
    objetivo: varchar('objetivo', { length: 16 }).notNull().default('MANUTENCAO'),
    ajusteKcal: integer('ajuste_kcal').notNull().default(0),
    tmbKcal: integer('tmb_kcal').notNull(),
    gastoTotalKcal: integer('gasto_total_kcal').notNull(),
    metaKcal: integer('meta_kcal').notNull(),
    proteinaG: integer('proteina_g').notNull(),
    carboG: integer('carbo_g').notNull(),
    gorduraG: integer('gordura_g').notNull(),
    fibraG: integer('fibra_g').notNull(),
    proteinaGkg: numeric('proteina_gkg', { precision: 4, scale: 2 }).notNull(),
    gorduraGkg: numeric('gordura_gkg', { precision: 4, scale: 2 }).notNull(),
    observacoes: text('observacoes'),
  },
  (t) => [
    index('calculos_academia_idx').on(t.academiaId),
    index('calculos_cliente_idx').on(t.clienteId),
  ],
);

export const receitas = pgTable(
  'receitas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    titulo: varchar('titulo', { length: 160 }).notNull(),
    descricao: text('descricao'),
    modoPreparo: text('modo_preparo'),
    porcoes: integer('porcoes').notNull().default(1),
    favorito: boolean('favorito').notNull().default(false),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('receitas_academia_titulo_key').on(t.academiaId, t.titulo),
    index('receitas_academia_idx').on(t.academiaId),
  ],
);

export const receitaIngredientes = pgTable(
  'receita_ingredientes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    receitaId: uuid('receita_id').notNull().references(() => receitas.id, { onDelete: 'cascade' }),
    alimentoId: uuid('alimento_id').notNull().references(() => alimentos.id, { onDelete: 'restrict' }),
    gramas: integer('gramas').notNull().default(100),
    medidaCaseira: varchar('medida_caseira', { length: 80 }),
    ordem: integer('ordem').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('receita_ing_academia_idx').on(t.academiaId),
    index('receita_ing_receita_idx').on(t.receitaId),
  ],
);

// Favorito polimórfico por usuário: tipo = DIETA | TREINO | MODELO |
// ALIMENTO | RECEITA; referenciaId aponta para a tabela do tipo.
export const favoritos = pgTable(
  'favoritos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tipo: varchar('tipo', { length: 16 }).notNull(),
    referenciaId: uuid('referencia_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('favoritos_user_tipo_ref_key').on(t.userId, t.tipo, t.referenciaId),
    index('favoritos_academia_idx').on(t.academiaId),
    index('favoritos_user_idx').on(t.userId),
  ],
);

export type CalculoEnergetico = typeof calculosEnergeticos.$inferSelect;
export type Receita = typeof receitas.$inferSelect;
export type ReceitaIngrediente = typeof receitaIngredientes.$inferSelect;
export type Favorito = typeof favoritos.$inferSelect;

// Fase C (WebDiet — app do aluno: adesão) — metas/hábitos com check
// diário. Meta nasce do treinador ou do próprio aluno (autorId diz quem
// criou); check é um por meta/dia (reenviar atualiza, como o diário).
// Streak/sequência é derivado dos checks feitos, sem coluna própria.
// Diário reaproveita diario_registros (Fase 3, estendido na Fase C) e
// orientações reaproveitam notas_cliente.visivel_aluno + feedbacks.
export const metas = pgTable(
  'metas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...baseCliente,
    titulo: varchar('titulo', { length: 160 }).notNull(),
    descricao: text('descricao'),
    // AGUA | PASSOS | SONO | HABITO (validado em lib/adesao.ts).
    tipo: varchar('tipo', { length: 20 }).notNull().default('HABITO'),
    // Alvo diário opcional (ex.: 2000 ml, 8000 passos, 8 h).
    alvo: numeric('alvo', { precision: 10, scale: 2 }),
    unidade: varchar('unidade', { length: 30 }),
    ativo: boolean('ativo').notNull().default(true),
  },
  (t) => [
    index('metas_academia_idx').on(t.academiaId),
    index('metas_cliente_idx').on(t.clienteId),
  ],
);

export const metaChecks = pgTable(
  'meta_checks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    metaId: uuid('meta_id').notNull().references(() => metas.id, { onDelete: 'cascade' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    data: date('data').notNull(),
    feito: boolean('feito').notNull().default(true),
    // Valor alcançado no dia (ml, passos, horas...), quando informado.
    valor: numeric('valor', { precision: 10, scale: 2 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('meta_checks_meta_data_key').on(t.metaId, t.data),
    index('meta_checks_academia_idx').on(t.academiaId),
    index('meta_checks_cliente_idx').on(t.clienteId),
    index('meta_checks_meta_idx').on(t.metaId),
  ],
);

export type Meta = typeof metas.$inferSelect;
export type MetaCheck = typeof metaChecks.$inferSelect;

// Fase D (WebDiet — captação e retenção) — pré-avaliação pública por
// link (questionário + PAR-Q de triagem, sem login) e leads públicos da
// página da academia (aula experimental). Nasce NOVO no painel do
// treinador; converter cria/vincula o cliente do CRM (clientes) e marca
// CONVERTIDO — nunca cria login sozinho. Toda tabela carrega academiaId
// (slug resolve o tenant na entrada pública; isolamento nas queries em
// captacao-queries.ts). PAR-Q é triagem, não diagnóstico: parqAlerta só
// sinaliza "algum sim" para o treinador orientar avaliação médica.
export const captacaoStatusEnum = pgEnum('captacao_status', [
  'NOVO', 'CONVERTIDO', 'DESCARTADO',
]);

export const preAvaliacoes = pgTable(
  'pre_avaliacoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    clienteId: uuid('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    nome: varchar('nome', { length: 255 }).notNull(),
    email: varchar('email', { length: 255 }),
    telefone: varchar('telefone', { length: 32 }),
    objetivo: varchar('objetivo', { length: 120 }),
    historicoTreino: text('historico_treino'),
    historicoSaude: text('historico_saude'),
    // Respostas do PAR-Q: boolean[7] na ordem de PARQ_PERGUNTAS.
    parq: jsonb('parq').notNull().default([]),
    parqAlerta: boolean('parq_alerta').notNull().default(false),
    status: captacaoStatusEnum('status').notNull().default('NOVO'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('pre_avaliacoes_academia_idx').on(t.academiaId),
    index('pre_avaliacoes_status_idx').on(t.status),
    index('pre_avaliacoes_cliente_idx').on(t.clienteId),
  ],
);

export const leadsPublicos = pgTable(
  'leads_publicos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    clienteId: uuid('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    // Agendamento interno criado quando veio data preferida (agenda da
    // Fase 5); sem data, fica só o horário preferido registrado no lead.
    agendaEventoId: uuid('agenda_evento_id').references(() => agendaEventos.id, { onDelete: 'set null' }),
    tipo: varchar('tipo', { length: 32 }).notNull().default('AULA_EXPERIMENTAL'),
    nome: varchar('nome', { length: 255 }).notNull(),
    email: varchar('email', { length: 255 }),
    telefone: varchar('telefone', { length: 32 }),
    horarioPreferido: varchar('horario_preferido', { length: 80 }),
    dataPreferida: date('data_preferida'),
    mensagem: text('mensagem'),
    status: captacaoStatusEnum('status').notNull().default('NOVO'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('leads_publicos_academia_idx').on(t.academiaId),
    index('leads_publicos_status_idx').on(t.status),
    index('leads_publicos_cliente_idx').on(t.clienteId),
  ],
);

export type PreAvaliacao = typeof preAvaliacoes.$inferSelect;
export type LeadPublico = typeof leadsPublicos.$inferSelect;

// Fase E (WebDiet — operação de academia): frequência/check-in do
// aluno (1 por dia), turmas com horários e capacidade por aula,
// matrícula com lista de espera, lista de presença por aula
// (turma+data) e progressão de cargas por exercício (PR derivado).
// Ranking/gamificação é derivado (pontos calculados, sem tabela) e
// opt-in via clientes.ranking_optin. Toda tabela carrega academiaId;
// isolamento nas queries (operacao-queries.ts). Mensalidade recorrente
// fora (Mercado Pago); inadimplência já está na Fase D.
export const checkins = pgTable(
  'checkins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    data: date('data').notNull(),
    // ALUNO (auto check-in) | RECEPCAO (treinador) | TURMA (presença em aula).
    origem: varchar('origem', { length: 20 }).notNull().default('RECEPCAO'),
    observacao: text('observacao'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('checkins_cliente_data_key').on(t.clienteId, t.data),
    index('checkins_academia_idx').on(t.academiaId),
    index('checkins_cliente_idx').on(t.clienteId),
    index('checkins_data_idx').on(t.data),
  ],
);

export const turmas = pgTable(
  'turmas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    instrutorId: uuid('instrutor_id').references(() => users.id, { onDelete: 'set null' }),
    nome: varchar('nome', { length: 160 }).notNull(),
    modalidade: varchar('modalidade', { length: 80 }),
    descricao: text('descricao'),
    capacidade: integer('capacidade').notNull().default(20),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('turmas_academia_idx').on(t.academiaId),
    index('turmas_ativo_idx').on(t.ativo),
  ],
);

export const turmaHorarios = pgTable(
  'turma_horarios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    turmaId: uuid('turma_id').notNull().references(() => turmas.id, { onDelete: 'cascade' }),
    // 0=domingo ... 6=sábado.
    diaSemana: integer('dia_semana').notNull(),
    horaInicio: varchar('hora_inicio', { length: 5 }).notNull(),
    horaFim: varchar('hora_fim', { length: 5 }),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('turma_horarios_turma_dia_hora_key').on(t.turmaId, t.diaSemana, t.horaInicio),
    index('turma_horarios_academia_idx').on(t.academiaId),
    index('turma_horarios_turma_idx').on(t.turmaId),
  ],
);

export const turmaMatriculas = pgTable(
  'turma_matriculas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    turmaId: uuid('turma_id').notNull().references(() => turmas.id, { onDelete: 'cascade' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    // ATIVA | ESPERA (turma lotada) | CANCELADA (validado em lib/operacao.ts).
    status: varchar('status', { length: 20 }).notNull().default('ATIVA'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('turma_matriculas_turma_cliente_key').on(t.turmaId, t.clienteId),
    index('turma_matriculas_academia_idx').on(t.academiaId),
    index('turma_matriculas_turma_idx').on(t.turmaId),
    index('turma_matriculas_cliente_idx').on(t.clienteId),
  ],
);

export const turmaPresencas = pgTable(
  'turma_presencas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    turmaId: uuid('turma_id').notNull().references(() => turmas.id, { onDelete: 'cascade' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    data: date('data').notNull(),
    presente: boolean('presente').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('turma_presencas_turma_cliente_data_key').on(t.turmaId, t.clienteId, t.data),
    index('turma_presencas_academia_idx').on(t.academiaId),
    index('turma_presencas_turma_data_idx').on(t.turmaId, t.data),
    index('turma_presencas_cliente_idx').on(t.clienteId),
  ],
);

export const execucaoExercicios = pgTable(
  'execucao_exercicios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    clienteId: uuid('cliente_id').notNull().references(() => clientes.id, { onDelete: 'cascade' }),
    exercicioId: uuid('exercicio_id').notNull().references(() => exercicios.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    data: date('data').notNull(),
    cargaKg: numeric('carga_kg', { precision: 8, scale: 2 }).notNull(),
    repeticoes: integer('repeticoes'),
    series: integer('series'),
    observacao: text('observacao'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('execucao_exercicios_academia_idx').on(t.academiaId),
    index('execucao_exercicios_cliente_idx').on(t.clienteId),
    index('execucao_exercicios_cliente_exercicio_idx').on(t.clienteId, t.exercicioId),
  ],
);

export type Checkin = typeof checkins.$inferSelect;
export type Turma = typeof turmas.$inferSelect;
export type TurmaHorario = typeof turmaHorarios.$inferSelect;
export type TurmaMatricula = typeof turmaMatriculas.$inferSelect;
export type TurmaPresenca = typeof turmaPresencas.$inferSelect;
export type ExecucaoExercicio = typeof execucaoExercicios.$inferSelect;

// Fase F (WebDiet — monetização extra): biblioteca de conteúdos/cursos
// do tenant (extensões) gratuitos ou pagos registrados, liberados por
// aluno ou por plano (produto). Sem cobrança real: aluno pede acesso,
// vira liberação PENDENTE e o treinador confirma (ou libera direto).
// Loja reaproveita produtos/precos/cupons/pedidos da Fase 1 comercial
// (tipo SUPLEMENTO + vitrine/estoque/categoria/imagem no produto).
// White-label reaproveita academia_configuracoes (nome/logo/cor).
export const conteudos = pgTable(
  'conteudos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    titulo: varchar('titulo', { length: 200 }).notNull(),
    descricao: text('descricao'),
    // TEXTO | LINK | VIDEO | CURSO (validado em lib/monetizacao.ts).
    tipo: varchar('tipo', { length: 20 }).notNull().default('TEXTO'),
    // Corpo do conteúdo em texto; url para LINK/VIDEO/CURSO externo.
    // Aluno sem liberação nunca recebe corpo/url (queries filtram).
    corpo: text('corpo'),
    url: text('url'),
    capaUrl: text('capa_url'),
    // 0 = gratuito para todo aluno do tenant; >0 = pago registrado.
    precoCentavos: integer('preco_centavos').notNull().default(0),
    publicado: boolean('publicado').notNull().default(false),
    ordem: integer('ordem').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('conteudos_academia_idx').on(t.academiaId),
    index('conteudos_publicado_idx').on(t.publicado),
  ],
);

export const conteudoLiberacoes = pgTable(
  'conteudo_liberacoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    academiaId: uuid('academia_id').notNull().references(() => academias.id, { onDelete: 'restrict' }),
    conteudoId: uuid('conteudo_id').notNull().references(() => conteudos.id, { onDelete: 'cascade' }),
    // Liberação por aluno (clienteId) OU por plano (produtoId).
    clienteId: uuid('cliente_id').references(() => clientes.id, { onDelete: 'cascade' }),
    produtoId: uuid('produto_id').references(() => produtos.id, { onDelete: 'set null' }),
    autorId: uuid('autor_id').references(() => users.id, { onDelete: 'set null' }),
    // MANUAL (treinador liberou) | PLANO (incluído no plano) |
    // PEDIDO (aluno pediu; PENDENTE até o treinador confirmar).
    origem: varchar('origem', { length: 20 }).notNull().default('MANUAL'),
    // PENDENTE | LIBERADO | CANCELADO (validado em lib/monetizacao.ts).
    status: varchar('status', { length: 20 }).notNull().default('LIBERADO'),
    precoCentavos: integer('preco_centavos').notNull().default(0),
    validade: date('validade'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('conteudo_liberacoes_academia_idx').on(t.academiaId),
    index('conteudo_liberacoes_conteudo_idx').on(t.conteudoId),
    index('conteudo_liberacoes_cliente_idx').on(t.clienteId),
    index('conteudo_liberacoes_produto_idx').on(t.produtoId),
    index('conteudo_liberacoes_status_idx').on(t.status),
  ],
);

export type Conteudo = typeof conteudos.$inferSelect;
export type ConteudoLiberacao = typeof conteudoLiberacoes.$inferSelect;
