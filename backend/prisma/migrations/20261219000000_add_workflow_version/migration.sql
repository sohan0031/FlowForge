BEGIN;

ALTER TABLE "workflows"
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "workflows"
ADD CONSTRAINT "workflows_version_positive"
CHECK ("version" >= 1);

COMMIT;