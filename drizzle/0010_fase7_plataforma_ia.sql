CREATE TYPE "public"."webhook_entrega_status" AS ENUM('PENDENTE', 'ENVIADA', 'FALHOU');--> statement-breakpoint
CREATE TABLE "academia_configuracoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"nome_exibicao" varchar(255),
	"logo_url" text,
	"cor_primaria" varchar(7),
	"fuso_horario" varchar(64) DEFAULT 'America/Sao_Paulo' NOT NULL,
	"moeda" varchar(3) DEFAULT 'BRL' NOT NULL,
	"dias_alerta_vencimento" integer DEFAULT 7 NOT NULL,
	"dias_alerta_aniversario" integer DEFAULT 7 NOT NULL,
	"modulos" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"atualizado_por_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chaves_api" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"nome" varchar(120) NOT NULL,
	"prefixo" varchar(32) NOT NULL,
	"hash" varchar(64) NOT NULL,
	"escopo" varchar(16) DEFAULT 'leitura' NOT NULL,
	"ultimo_uso_em" timestamp with time zone,
	"revogada_em" timestamp with time zone,
	"criada_por_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "configuracao_modelos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"nome" varchar(120) NOT NULL,
	"descricao" text,
	"config" jsonb NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nps_pesquisas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"titulo" varchar(160) NOT NULL,
	"pergunta" varchar(255) DEFAULT 'De 0 a 10, quanto você recomendaria nossa academia?' NOT NULL,
	"ativa" boolean DEFAULT true NOT NULL,
	"inicio" date,
	"fim" date,
	"criada_por_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nps_respostas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"pesquisa_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"user_id" uuid,
	"nota" integer NOT NULL,
	"comentario" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usuario_permissoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"permissao" varchar(32) NOT NULL,
	"concedido" boolean DEFAULT true NOT NULL,
	"atualizado_por_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_entregas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"webhook_id" uuid NOT NULL,
	"evento" varchar(64) NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "webhook_entrega_status" DEFAULT 'PENDENTE' NOT NULL,
	"http_status" integer,
	"erro" text,
	"tentativas" integer DEFAULT 0 NOT NULL,
	"enviado_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"nome" varchar(120) NOT NULL,
	"url" text NOT NULL,
	"eventos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"segredo" varchar(128) NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_por_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "academia_configuracoes" ADD CONSTRAINT "academia_configuracoes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academia_configuracoes" ADD CONSTRAINT "academia_configuracoes_atualizado_por_id_users_id_fk" FOREIGN KEY ("atualizado_por_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chaves_api" ADD CONSTRAINT "chaves_api_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chaves_api" ADD CONSTRAINT "chaves_api_criada_por_id_users_id_fk" FOREIGN KEY ("criada_por_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "configuracao_modelos" ADD CONSTRAINT "configuracao_modelos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "configuracao_modelos" ADD CONSTRAINT "configuracao_modelos_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nps_pesquisas" ADD CONSTRAINT "nps_pesquisas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nps_pesquisas" ADD CONSTRAINT "nps_pesquisas_criada_por_id_users_id_fk" FOREIGN KEY ("criada_por_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nps_respostas" ADD CONSTRAINT "nps_respostas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nps_respostas" ADD CONSTRAINT "nps_respostas_pesquisa_id_nps_pesquisas_id_fk" FOREIGN KEY ("pesquisa_id") REFERENCES "public"."nps_pesquisas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nps_respostas" ADD CONSTRAINT "nps_respostas_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nps_respostas" ADD CONSTRAINT "nps_respostas_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuario_permissoes" ADD CONSTRAINT "usuario_permissoes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuario_permissoes" ADD CONSTRAINT "usuario_permissoes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuario_permissoes" ADD CONSTRAINT "usuario_permissoes_atualizado_por_id_users_id_fk" FOREIGN KEY ("atualizado_por_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_entregas" ADD CONSTRAINT "webhook_entregas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_entregas" ADD CONSTRAINT "webhook_entregas_webhook_id_webhooks_id_fk" FOREIGN KEY ("webhook_id") REFERENCES "public"."webhooks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhooks" ADD CONSTRAINT "webhooks_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhooks" ADD CONSTRAINT "webhooks_criado_por_id_users_id_fk" FOREIGN KEY ("criado_por_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "academia_configuracoes_academia_key" ON "academia_configuracoes" USING btree ("academia_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chaves_api_hash_key" ON "chaves_api" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "chaves_api_academia_idx" ON "chaves_api" USING btree ("academia_id");--> statement-breakpoint
CREATE UNIQUE INDEX "config_modelos_academia_nome_key" ON "configuracao_modelos" USING btree ("academia_id","nome");--> statement-breakpoint
CREATE INDEX "config_modelos_academia_idx" ON "configuracao_modelos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "nps_pesquisas_academia_idx" ON "nps_pesquisas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "nps_pesquisas_ativa_idx" ON "nps_pesquisas" USING btree ("ativa");--> statement-breakpoint
CREATE UNIQUE INDEX "nps_respostas_pesquisa_cliente_key" ON "nps_respostas" USING btree ("pesquisa_id","cliente_id");--> statement-breakpoint
CREATE INDEX "nps_respostas_academia_idx" ON "nps_respostas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "nps_respostas_pesquisa_idx" ON "nps_respostas" USING btree ("pesquisa_id");--> statement-breakpoint
CREATE UNIQUE INDEX "usuario_permissoes_user_permissao_key" ON "usuario_permissoes" USING btree ("user_id","permissao");--> statement-breakpoint
CREATE INDEX "usuario_permissoes_academia_idx" ON "usuario_permissoes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "usuario_permissoes_user_idx" ON "usuario_permissoes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "webhook_entregas_academia_idx" ON "webhook_entregas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "webhook_entregas_webhook_idx" ON "webhook_entregas" USING btree ("webhook_id");--> statement-breakpoint
CREATE INDEX "webhook_entregas_status_idx" ON "webhook_entregas" USING btree ("status");--> statement-breakpoint
CREATE INDEX "webhooks_academia_idx" ON "webhooks" USING btree ("academia_id");