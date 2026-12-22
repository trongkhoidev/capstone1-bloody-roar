import { sourceReleased } from "@bloody-roar/shared/source-security";
import { probeCallHash, probeScope, type BugProbe, type Prisma } from "@bloody-roar/database";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { BugBriefV2, MAX_EXAMPLES, OracleConfirmation, ProbeTarget, canonicalTarget, checkCallBrief, preparePythonProbe } from "@bloody-roar/shared/testgen";
import { z } from "zod";
import { builder } from "../../builder";
import { requireAuth } from "../../context";
import { gqlError, parseOrThrow } from "../../errors";
import { aiRateLimit } from "../../../lib/rate-limit";
import { spendTestgenSession } from "../../../lib/testgen-session";
import { BriefCheckRef, lockCriteriaIssue, persistBugBrief } from "./ai.module";

const Probe = builder.objectRef<BugProbe>("BugProbe").implement({ fields: t => ({
  id: t.exposeID("id"),
  call: t.string({ resolve: p => JSON.stringify(p.call) }),
  status: t.exposeString("status"),
  actual: t.exposeString("actual", { nullable: true }),
  error: t.exposeString("error", { nullable: true }),
  sandboxRuns: t.exposeInt("sandboxRuns"),
}) });

async function readySource(tx: Prisma.TransactionClient, issueId: string, ownerId: string, withFiles = true) {
  await lockCriteriaIssue(tx, issueId, ownerId);
  const issue = await tx.issue.findUniqueOrThrow({ where: { id: issueId }, include: { sourceSnapshot: { select: { id: true, attempt: true, status: true, securityStatus: true, securityReport: true, acknowledgement: true, contentHash: true, sha256: true, storagePath: true, framework: true, fileTree: withFiles } } } });
  const source = issue.sourceSnapshot;
  if (issue.category !== "BUG_FIX" || source?.status !== "READY" || !sourceReleased(source) || !source.sha256 || !source.storagePath || !source.framework) throw gqlError("Prepare the bug source before measuring a call", "BAD_USER_INPUT");
  return { issue, source, scope: probeScope(issueId, ownerId, source) };
}

function inputJson(raw: string): unknown {
  if (raw.length > 60_000 || scanAndMask(raw).wasModified) throw gqlError("Input is too large or contains sensitive data", "BAD_USER_INPUT");
  try { return JSON.parse(raw); } catch { throw gqlError("Invalid JSON", "BAD_USER_INPUT"); }
}

function checkedCall(call: ProbeTarget, source: { framework: "VITEST" | "PYTEST"; fileTree: unknown }) {
  try {
    const canonical = canonicalTarget(call, source.framework, source.fileTree);
    if (scanAndMask(JSON.stringify(canonical)).wasModified) throw new Error();
    return canonical;
  } catch { throw gqlError("body" in call ? "This scenario cannot run: use files from the snapshot and only the imported names" : "Choose a file in the snapshot and use literal arguments", "BAD_USER_INPUT"); }
}

builder.mutationField("enqueueBugProbes", t => t.field({
  type: [Probe],
  args: { issueId: t.arg.string({ required: true }), calls: t.arg.string({ required: true }), fresh: t.arg.boolean(), session: t.arg.string() },
  resolve: async (_, args, ctx) => {
    const user = requireAuth(ctx);
    const inputs = parseOrThrow(z.array(ProbeTarget).min(1).max(MAX_EXAMPLES), inputJson(args.calls));
    return ctx.db.$transaction(async tx => {
      const { source, scope } = await readySource(tx, args.issueId, user.id);
      const rows: BugProbe[] = [];
      let charged = false;
      for (const input of inputs) {
        const target = scope.framework === "PYTEST" && "body" in input ? preparePythonProbe(input) : input;
        const call = checkedCall(target, { ...source, framework: scope.framework });
        const callHash = probeCallHash(call);
        const previous = await tx.bugProbe.findFirst({ where: { ...scope, callHash, status: { in: args.fresh ? ["QUEUED", "RUNNING"] : ["QUEUED", "RUNNING", "DONE"] } }, orderBy: { createdAt: "desc" } });
        if (previous) { rows.push(previous); continue; }
        if (!charged) { if (!spendTestgenSession(args.session, user.id, args.issueId, "probe")) aiRateLimit(user); charged = true; }
        const daily = await tx.bugProbe.count({ where: { issueId: args.issueId, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
        if (daily >= 60) throw gqlError("Daily probe limit reached", "RATE_LIMITED");
        rows.push(await tx.bugProbe.create({ data: { ...scope, callHash, call } }));
      }
      return rows;
    });
  },
}));

builder.queryField("bugProbes", t => t.field({
  type: [Probe], args: { issueId: t.arg.string({ required: true }), ids: t.arg.stringList({ required: true }) },
  resolve: (_, { issueId, ids }, ctx) => {
    const user = requireAuth(ctx);
    if (ids.length > MAX_EXAMPLES) throw gqlError(`Choose up to ${MAX_EXAMPLES} calls`, "BAD_USER_INPUT");
    return ctx.db.$transaction(async tx => {
      const { scope } = await readySource(tx, issueId, user.id, false);
      const probes = await tx.bugProbe.findMany({ where: { ...scope, id: { in: ids } } });
      return ids.map(id => {
        const probe = probes.find(p => p.id === id);
        if (!probe) throw gqlError("Measure the call again on the current source", "STALE_PROBE");
        return probe;
      });
    });
  },
}));

builder.mutationField("confirmBugBriefV2", t => t.field({
  type: BriefCheckRef,
  args: { issueId: t.arg.string({ required: true }), description: t.arg.string({ required: true }), examples: t.arg.string({ required: true }), expectedResult: t.arg.string() },
  resolve: async (_, args, ctx) => {
    const user = requireAuth(ctx);
    const inputs = parseOrThrow(z.array(z.object({
      id: z.string(), kind: z.enum(["bug", "guard"]).default("bug"), expected: z.string().min(1).max(500), probeId: z.string(), call: ProbeTarget,
      oracleConfirmation: OracleConfirmation.optional(),
      criterion: z.number().int().min(1).max(20).optional(),
    }).strict()).min(1).max(MAX_EXAMPLES), inputJson(args.examples));
    const description = parseOrThrow(z.string().trim().min(1).max(4000), args.description);
    const expectedResult = args.expectedResult ? scanAndMask(parseOrThrow(z.string().trim().min(1).max(2000), args.expectedResult)).content : undefined;
    return ctx.db.$transaction(async tx => {
      const { issue, source, scope } = await readySource(tx, args.issueId, user.id);
      const measured = await tx.bugProbe.findMany({ where: { ...scope, id: { in: inputs.map(e => e.probeId) }, status: "DONE" } });
      const examples = inputs.map(input => {
        const call = checkedCall(input.call, { ...source, framework: scope.framework });
        const probe = measured.find(row => row.id === input.probeId && row.callHash === probeCallHash(call));
        if (!probe?.actual || scanAndMask(input.expected).wasModified) throw gqlError("Confirm a measured call on the current source", "STALE_PROBE");
        return { ...input, call, actual: probe.actual, actualSource: "probe" };
      });
      const brief = parseOrThrow(BugBriefV2, { version: 2, kind: "BUG", description: scanAndMask(description).content, ...(expectedResult ? { expectedResult } : {}), examples });
      const check = checkCallBrief(brief, { ...source, framework: scope.framework });
      if (check.errors.length) return { ...check, briefHash: null };
      return { ...check, briefHash: await persistBugBrief(tx, issue.id, issue.briefHash, brief) };
    });
  },
}));
