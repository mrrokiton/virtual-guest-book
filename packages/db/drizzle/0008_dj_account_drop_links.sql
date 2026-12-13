-- Link-based DJ sessions are replaced by account membership: end them before dropping their link.
UPDATE "guest_sessions" SET "revoked_at" = now() WHERE "role" = 'dj' AND "revoked_at" IS NULL;--> statement-breakpoint
ALTER TABLE "wedding_dj_links" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "wedding_dj_links" CASCADE;--> statement-breakpoint
ALTER TABLE "guest_sessions" DROP CONSTRAINT IF EXISTS "guest_sessions_dj_link_id_wedding_dj_links_id_fk";
--> statement-breakpoint
ALTER TABLE "guest_sessions" DROP COLUMN "dj_link_id";