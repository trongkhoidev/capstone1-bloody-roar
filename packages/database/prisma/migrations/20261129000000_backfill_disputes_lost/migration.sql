UPDATE "users" AS u
SET "disputesLost" = lost.n
FROM (
  SELECT d."raisedById" AS id, COUNT(*)::int AS n
  FROM "disputes" d
  JOIN "issues" i ON i."id" = d."issueId"
  WHERE i."status" = 'COMPLETED'
    AND i."outcome" = 'RULING'
    AND ((d."finalClientBps" = 0 AND i."clientId" = d."raisedById")
      OR (d."finalClientBps" = 10000 AND i."developerId" = d."raisedById"))
  GROUP BY d."raisedById"
) AS lost
WHERE u."id" = lost.id;
