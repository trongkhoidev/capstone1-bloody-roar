import { disputeAnalysisJob } from "./dispute-analysis";
// One import and one array entry per job. Other agents add their job here.
import { alertsJob } from "../alerts";
import { sourceSnapshotJob } from "./source-snapshot";
import { testRunsJob } from "./test-runs";
import { disputeAnalysisJob } from "./dispute-analysis";
import { reviewsJob } from "./reviews";
import { bugProbeJob } from "./bug-probes";
import { testgenJob } from "./testgen";
import { autoClaimJob } from "./auto-claim";
import { cleanupJob } from "./cleanup";
import type { Job } from "../runtime/scheduler";
import { deadlinesJob } from "./deadlines";
import { indexerJob } from "./indexer";
import { intentsJob } from "./intents";
import { reservationsJob } from "./reservations";
import { reconciliationJob } from "./reconciliation";
import { contractConfigJob } from "./contract-config";

export const jobs: Job[] = [indexerJob, intentsJob, reservationsJob, deadlinesJob, reconciliationJob, alertsJob, cleanupJob, contractConfigJob, autoClaimJob, sourceSnapshotJob, testRunsJob, reviewsJob, disputeAnalysisJob, testgenJob, bugProbeJob];
