BEGIN;

ALTER TYPE "CredentialStatus" RENAME VALUE 'PENDING' TO 'SELF_REPORTED';
ALTER TABLE "credentials" ALTER COLUMN "evidenceUrl" DROP NOT NULL;

WITH affected AS (
    SELECT DISTINCT "developerId"
    FROM "credentials"
    WHERE "status" IN ('VERIFIED', 'REVOKED')
), ratings AS (
    SELECT affected."developerId", COALESCE(ROUND(AVG(reviews."rating"), 2), 0) AS score
    FROM affected
    LEFT JOIN "reviews" AS reviews ON reviews."developerId" = affected."developerId"
    GROUP BY affected."developerId"
)
UPDATE "users" AS users
SET "reputationScore" = ratings.score
FROM ratings
WHERE users."id" = ratings."developerId";

COMMIT;
