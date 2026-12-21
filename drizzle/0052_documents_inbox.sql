ALTER TABLE "documents" ADD COLUMN "document_date" timestamp;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "amount" integer;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "issuer_name" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "issuer_vat_number" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "issuer_iban" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "invoice_number" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "extraction_source" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "extracted_at" timestamp;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "extraction_error" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "ai_document_extraction" boolean DEFAULT false;