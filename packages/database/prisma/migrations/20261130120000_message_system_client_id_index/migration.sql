DROP INDEX IF EXISTS "messages_conversationId_clientMessageId_key";

CREATE UNIQUE INDEX IF NOT EXISTS "messages_system_conversationId_clientMessageId_key" ON "messages"("conversationId", "clientMessageId") WHERE "type" = 'SYSTEM';
