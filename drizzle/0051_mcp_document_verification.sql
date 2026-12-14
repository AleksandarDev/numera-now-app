CREATE TABLE "mcp_upload_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"key_hash" text NOT NULL,
	"request_hash" text NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "sha256" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "blob_etag" text;--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_upload_requests_owner_key_idx" ON "mcp_upload_requests" USING btree ("user_id","key_hash");--> statement-breakpoint
CREATE INDEX "documents_owner_digest_idx" ON "documents" USING btree ("uploaded_by","sha256");--> statement-breakpoint
CREATE INDEX "documents_owner_page_idx" ON "documents" USING btree ("uploaded_by","uploaded_at","id");