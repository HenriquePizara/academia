CREATE TYPE "public"."notificacao_tipo" AS ENUM('MENSAGEM', 'AGENDA', 'FEED_POST', 'FEED_COMENTARIO', 'PRESENCA');--> statement-breakpoint
CREATE TYPE "public"."presenca_status" AS ENUM('PENDENTE', 'CONFIRMADO', 'RECUSADO');--> statement-breakpoint
CREATE TABLE "agenda_eventos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"autor_id" uuid,
	"grupo_id" uuid,
	"titulo" varchar(160) NOT NULL,
	"descricao" text,
	"data" date NOT NULL,
	"hora_inicio" varchar(5),
	"hora_fim" varchar(5),
	"local" varchar(160),
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agenda_participantes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"evento_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"status" "presenca_status" DEFAULT 'PENDENTE' NOT NULL,
	"respondido_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conversas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"personal_id" uuid,
	"ultima_mensagem_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feed_comentarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"autor_id" uuid,
	"texto" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feed_curtidas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feed_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"autor_id" uuid,
	"texto" text NOT NULL,
	"imagem_url" text,
	"fixado" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mensagens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"conversa_id" uuid NOT NULL,
	"autor_id" uuid,
	"autor_lado" varchar(16) NOT NULL,
	"texto" text NOT NULL,
	"lida" boolean DEFAULT false NOT NULL,
	"lida_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notificacoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"tipo" "notificacao_tipo" NOT NULL,
	"titulo" varchar(160) NOT NULL,
	"texto" text,
	"link" varchar(255),
	"referencia_id" uuid,
	"lida" boolean DEFAULT false NOT NULL,
	"lida_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "templates_mensagem" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"autor_id" uuid,
	"nome" varchar(120) NOT NULL,
	"categoria" varchar(60),
	"texto" text NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agenda_eventos" ADD CONSTRAINT "agenda_eventos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_eventos" ADD CONSTRAINT "agenda_eventos_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_eventos" ADD CONSTRAINT "agenda_eventos_grupo_id_grupos_id_fk" FOREIGN KEY ("grupo_id") REFERENCES "public"."grupos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_participantes" ADD CONSTRAINT "agenda_participantes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_participantes" ADD CONSTRAINT "agenda_participantes_evento_id_agenda_eventos_id_fk" FOREIGN KEY ("evento_id") REFERENCES "public"."agenda_eventos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_participantes" ADD CONSTRAINT "agenda_participantes_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversas" ADD CONSTRAINT "conversas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversas" ADD CONSTRAINT "conversas_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversas" ADD CONSTRAINT "conversas_personal_id_users_id_fk" FOREIGN KEY ("personal_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_comentarios" ADD CONSTRAINT "feed_comentarios_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_comentarios" ADD CONSTRAINT "feed_comentarios_post_id_feed_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."feed_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_comentarios" ADD CONSTRAINT "feed_comentarios_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_curtidas" ADD CONSTRAINT "feed_curtidas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_curtidas" ADD CONSTRAINT "feed_curtidas_post_id_feed_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."feed_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_curtidas" ADD CONSTRAINT "feed_curtidas_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_conversa_id_conversas_id_fk" FOREIGN KEY ("conversa_id") REFERENCES "public"."conversas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates_mensagem" ADD CONSTRAINT "templates_mensagem_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates_mensagem" ADD CONSTRAINT "templates_mensagem_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agenda_eventos_academia_idx" ON "agenda_eventos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "agenda_eventos_data_idx" ON "agenda_eventos" USING btree ("data");--> statement-breakpoint
CREATE UNIQUE INDEX "agenda_part_evento_cliente_key" ON "agenda_participantes" USING btree ("evento_id","cliente_id");--> statement-breakpoint
CREATE INDEX "agenda_part_academia_idx" ON "agenda_participantes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "agenda_part_cliente_idx" ON "agenda_participantes" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conversas_cliente_key" ON "conversas" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "conversas_academia_idx" ON "conversas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "feed_comentarios_academia_idx" ON "feed_comentarios" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "feed_comentarios_post_idx" ON "feed_comentarios" USING btree ("post_id");--> statement-breakpoint
CREATE UNIQUE INDEX "feed_curtidas_post_user_key" ON "feed_curtidas" USING btree ("post_id","user_id");--> statement-breakpoint
CREATE INDEX "feed_curtidas_academia_idx" ON "feed_curtidas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "feed_posts_academia_idx" ON "feed_posts" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "mensagens_academia_idx" ON "mensagens" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "mensagens_conversa_idx" ON "mensagens" USING btree ("conversa_id");--> statement-breakpoint
CREATE INDEX "notificacoes_academia_idx" ON "notificacoes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "notificacoes_user_idx" ON "notificacoes" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "templates_academia_nome_key" ON "templates_mensagem" USING btree ("academia_id","nome");--> statement-breakpoint
CREATE INDEX "templates_academia_idx" ON "templates_mensagem" USING btree ("academia_id");