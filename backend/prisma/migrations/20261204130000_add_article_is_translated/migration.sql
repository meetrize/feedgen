-- AlterTable
ALTER TABLE "articles" ADD COLUMN "is_translated" BOOLEAN NOT NULL DEFAULT false;

-- Backfill from existing Chinese titles
UPDATE "articles" SET "is_translated" = true WHERE "title_zh" IS NOT NULL AND "title_zh" <> '';

-- CreateIndex
CREATE INDEX "idx_articles_is_translated_created" ON "articles"("is_translated", "created_at");
