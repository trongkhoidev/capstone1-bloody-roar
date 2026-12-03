-- CreateIndex
CREATE UNIQUE INDEX "messages_system_conversationId_clientMessageId_key" ON "messages"("conversationId", "clientMessageId") WHERE "type" = 'SYSTEM';
