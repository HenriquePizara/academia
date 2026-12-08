CREATE TYPE "public"."assinatura_metodo" AS ENUM('PIX', 'CARTAO');--> statement-breakpoint
CREATE TYPE "public"."assinatura_status" AS ENUM('ATIVA', 'PENDENTE', 'VENCIDA', 'CANCELADA');--> statement-breakpoint
CREATE TABLE "assinaturas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"status" "assinatura_status" DEFAULT 'PENDENTE' NOT NULL,
	"metodo" "assinatura_metodo",
	"referencia_externa" varchar(128) NOT NULL,
	"mp_payment_id" varchar(64),
	"mp_preapproval_id" varchar(64),
	"valor_centavos" integer,
	"proxima_cobranca" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assinaturas" ADD CONSTRAINT "assinaturas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assinaturas_referencia_externa_key" ON "assinaturas" USING btree ("referencia_externa");--> statement-breakpoint
CREATE INDEX "assinaturas_academia_id_idx" ON "assinaturas" USING btree ("academia_id");