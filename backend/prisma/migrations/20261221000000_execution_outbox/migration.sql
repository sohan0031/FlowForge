CREATE TABLE "execution_outbox" (
    "execution_id" UUID PRIMARY KEY REFERENCES "executions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "published_at" TIMESTAMPTZ(3),
    "next_publish_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "execution_outbox_next_publish_at_execution_id_idx"
    ON "execution_outbox" ("next_publish_at", "execution_id");
