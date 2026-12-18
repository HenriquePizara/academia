CREATE TYPE "public"."contestacao_status" AS ENUM('ABERTA', 'EM_ANALISE', 'GANHA', 'PERDIDA');--> statement-breakpoint
CREATE TYPE "public"."saque_status" AS ENUM('SOLICITADA', 'APROVADA', 'RECUSADA', 'PAGA');--> statement-breakpoint
CREATE TYPE "public"."transacao_metodo" AS ENUM('PIX', 'CARTAO', 'BOLETO', 'DINHEIRO', 'TRANSFERENCIA', 'OUTRO');--> statement-breakpoint
CREATE TYPE "public"."transacao_origem" AS ENUM('MANUAL', 'MENSALIDADE', 'PEDIDO', 'ASSINATURA');--> statement-breakpoint
CREATE TYPE "public"."transacao_status" AS ENUM('PENDENTE', 'PAGO', 'CANCELADO', 'ESTORNADO');--> statement-breakpoint
CREATE TYPE "public"."transacao_tipo" AS ENUM('RECEITA', 'DESPESA');--> statement-breakpoint
CREATE TABLE "contestacoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"transacao_id" uuid,
	"pedido_id" uuid,
	"cliente_id" uuid,
	"autor_id" uuid,
	"motivo" varchar(255) NOT NULL,
	"valor_centavos" integer NOT NULL,
	"prazo" date,
	"status" "contestacao_status" DEFAULT 'ABERTA' NOT NULL,
	"referencia_externa" varchar(128),
	"observacoes" text,
	"resolvida_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "solicitacoes_saque" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"solicitante_id" uuid,
	"aprovador_id" uuid,
	"valor_centavos" integer NOT NULL,
	"destino_mascarado" varchar(120) NOT NULL,
	"status" "saque_status" DEFAULT 'SOLICITADA' NOT NULL,
	"observacoes" text,
	"decidido_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transacoes_financeiras" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid,
	"autor_id" uuid,
	"pedido_id" uuid,
	"assinatura_id" uuid,
	"tipo" "transacao_tipo" NOT NULL,
	"categoria" varchar(80) NOT NULL,
	"descricao" varchar(255) NOT NULL,
	"valor_centavos" integer NOT NULL,
	"origem" "transacao_origem" DEFAULT 'MANUAL' NOT NULL,
	"status" "transacao_status" DEFAULT 'PENDENTE' NOT NULL,
	"metodo" "transacao_metodo",
	"vencimento" date,
	"pago_em" date,
	"referencia_externa" varchar(128),
	"observacoes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contestacoes" ADD CONSTRAINT "contestacoes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contestacoes" ADD CONSTRAINT "contestacoes_transacao_id_transacoes_financeiras_id_fk" FOREIGN KEY ("transacao_id") REFERENCES "public"."transacoes_financeiras"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contestacoes" ADD CONSTRAINT "contestacoes_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contestacoes" ADD CONSTRAINT "contestacoes_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contestacoes" ADD CONSTRAINT "contestacoes_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solicitacoes_saque" ADD CONSTRAINT "solicitacoes_saque_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solicitacoes_saque" ADD CONSTRAINT "solicitacoes_saque_solicitante_id_users_id_fk" FOREIGN KEY ("solicitante_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solicitacoes_saque" ADD CONSTRAINT "solicitacoes_saque_aprovador_id_users_id_fk" FOREIGN KEY ("aprovador_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transacoes_financeiras" ADD CONSTRAINT "transacoes_financeiras_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transacoes_financeiras" ADD CONSTRAINT "transacoes_financeiras_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transacoes_financeiras" ADD CONSTRAINT "transacoes_financeiras_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transacoes_financeiras" ADD CONSTRAINT "transacoes_financeiras_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transacoes_financeiras" ADD CONSTRAINT "transacoes_financeiras_assinatura_id_assinaturas_id_fk" FOREIGN KEY ("assinatura_id") REFERENCES "public"."assinaturas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contestacoes_academia_idx" ON "contestacoes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "contestacoes_status_idx" ON "contestacoes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "contestacoes_cliente_idx" ON "contestacoes" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "saques_academia_idx" ON "solicitacoes_saque" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "saques_status_idx" ON "solicitacoes_saque" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "transacoes_academia_referencia_key" ON "transacoes_financeiras" USING btree ("academia_id","referencia_externa");--> statement-breakpoint
CREATE INDEX "transacoes_academia_idx" ON "transacoes_financeiras" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "transacoes_cliente_idx" ON "transacoes_financeiras" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "transacoes_status_idx" ON "transacoes_financeiras" USING btree ("status");--> statement-breakpoint
CREATE INDEX "transacoes_vencimento_idx" ON "transacoes_financeiras" USING btree ("vencimento");