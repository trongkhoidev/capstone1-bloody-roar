import { probeCallHash, probeScope, type BugProbe, type Prisma } from "@bloody-roar/database";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { BugBriefV2, CallTarget, canonicalCall, checkCallBrief } from "@bloody-roar/shared/testgen";
import { z } from "zod";
import { builder } from "../../builder";
import { requireAuth } from "../../context";
import { gqlError, parseOrThrow } from "../../errors";
import { aiRateLimit } from "../../../lib/rate-limit";
import { BriefCheckRef, lockCriteriaIssue, persistBugBrief } from "./ai.module";

const Probe = builder.objectRef<BugProbe>("BugProbe").implement({ fields: t => ({
  id: t.exposeID("id"),
  call: t.string({ resolve: p => JSON.stringify(p.call) }),
  status: t.exposeString("status"),
  actual: t.exposeString("actual", { nullable: true }),
  error: t.exposeString("error", { nullable: true }),
  sandboxRuns: t.exposeInt("sandboxRuns"),
}) });

async function readySource(tx: Prisma.TransactionClient, issueId: string, ownerId: string) {
  await lockCriteriaIssue(tx, issueId, ownerId);
  const issue = await tx.issue.findUniqueOrThrow({ where: { id: issueId }, include: { sourceSnapshot: true } });
  const source = issue.sourceSnapshot;
  if (issue.category !== "BUG_FIX" || source?.status !== "READY" || !source.sha256 || !source.storagePath || !source.framework) throw gqlError("Prepare the bug source before measuring a call", "BAD_USER_INPUT");
  return { issue, source, scope: probeScope(issueId, ownerId, source) };
}

function inputJson(raw: string): unknown {
  if (raw.length > 60_000 || scanAndMask(raw).wasModified) throw gqlError("Input is too large or contains sensitive data", "BAD_USER_INPUT");
  try { return JSON.parse(raw); } catch { throw gqlError("Invalid JSON", "BAD_USER_INPUT"); }
}

function checkedCall(call: CallTarget, source: { framework: "VITEST" | "PYTEST"; fileTree: unknown }) {
  try {
    const canonical = canonicalCall(call, source.framework, source.fileTree);
    if (Object.values(canonical).flat().some(text => scanAndMask(text).wasModified)) throw new Error();
    return canonical;
  } catch { throw gqlError("Choose a file in the snapshot and use literal arguments", "BAD_USER_INPUT"); }
}

builder.mutationField("enqueueBugProbes", t => t.field({
  type: [Probe],
  args: { issueId: t.arg.string({ required: true }), calls: t.arg.string({ required: true }), fresh: t.arg.boolean() },
  resolve: async (_, args, ctx) => {
    const user = requireAuth(ctx);
    const inputs = parseOrThrow(z.array(CallTarget).min(1).max(6), inputJson(args.calls));
    return ctx.db.$transaction(async tx => {
      const { source, scope } = await readySource(tx, args.issueId, user.id);
      const rows: BugProbe[] = [];
      let charged = false;
      for (const input of inputs) {
        const call = checkedCall(input, { ...source, framework: scope.framework });
        const callHash = probeCallHash(call);
        const previous = await tx.bugProbe.findFirst({ where: { ...scope, callHash, status: { in: args.fresh ? ["QUEUED", "RUNNING"] : ["QUEUED", "RUNNING", "DONE"] } }, orderBy: { createdAt: "desc" } });
        if (previous) { rows.push(previous); continue; }
        if (!charged) { aiRateLimit(user); charged = true; }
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
    if (ids.length > 6) throw gqlError("Choose up to six calls", "BAD_USER_INPUT");
    return ctx.db.$transaction(async tx => {
      const { scope } = await readySource(tx, issueId, user.id);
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
      id: z.string(), kind: z.enum(["bug", "guard"]).default("bug"), expected: z.string().min(1).max(500), probeId: z.string(), call: CallTarget,
    }).strict()).min(1).max(5), inputJson(args.examples));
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
