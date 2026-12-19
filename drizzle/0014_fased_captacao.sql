CREATE TYPE "public"."captacao_status" AS ENUM('NOVO', 'CONVERTIDO', 'DESCARTADO');--> statement-breakpoint
ALTER TYPE "public"."notificacao_tipo" ADD VALUE 'CAPTACAO';--> statement-breakpoint
ALTER TYPE "public"."notificacao_tipo" ADD VALUE 'RETENCAO';--> statement-breakpoint
CREATE TABLE "leads_publicos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid,
	"agenda_evento_id" uuid,
	"tipo" varchar(32) DEFAULT 'AULA_EXPERIMENTAL' NOT NULL,
	"nome" varchar(255) NOT NULL,
	"email" varchar(255),
	"telefone" varchar(32),
	"horario_preferido" varchar(80),
	"data_preferida" date,
	"mensagem" text,
	"status" "captacao_status" DEFAULT 'NOVO' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pre_avaliacoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid,
	"nome" varchar(255) NOT NULL,
	"email" varchar(255),
	"telefone" varchar(32),
	"objetivo" varchar(120),
	"historico_treino" text,
	"historico_saude" text,
	"parq" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"parq_alerta" boolean DEFAULT false NOT NULL,
	"status" "captacao_status" DEFAULT 'NOVO' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "leads_publicos" ADD CONSTRAINT "leads_publicos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads_publicos" ADD CONSTRAINT "leads_publicos_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads_publicos" ADD CONSTRAINT "leads_publicos_agenda_evento_id_agenda_eventos_id_fk" FOREIGN KEY ("agenda_evento_id") REFERENCES "public"."agenda_eventos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pre_avaliacoes" ADD CONSTRAINT "pre_avaliacoes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pre_avaliacoes" ADD CONSTRAINT "pre_avaliacoes_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "leads_publicos_academia_idx" ON "leads_publicos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "leads_publicos_status_idx" ON "leads_publicos" USING btree ("status");--> statement-breakpoint
CREATE INDEX "leads_publicos_cliente_idx" ON "leads_publicos" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "pre_avaliacoes_academia_idx" ON "pre_avaliacoes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "pre_avaliacoes_status_idx" ON "pre_avaliacoes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "pre_avaliacoes_cliente_idx" ON "pre_avaliacoes" USING btree ("cliente_id");