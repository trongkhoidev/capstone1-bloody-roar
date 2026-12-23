import { writeSync } from "node:fs";
import { relative } from "node:path";

export default class RunReporter {
  constructor(nonce) {
    this.nonce = nonce;
  }

  onInit(ctx) {
    this.ctx = ctx;
  }

  onTaskUpdate(packs) {
    for (const [id, result] of packs) {
      const task = this.ctx?.state.idMap.get(id);
      const status = { run: "running", pass: "passed", fail: "failed", skip: "skipped", todo: "skipped" }[result?.state];
      if (task?.type !== "test" || !status || !task.file) continue;
      const testCaseId = /\[TC:([^\]]+)\]/.exec(task.name)?.[1];
      const message = result.errors?.map(error => error.stack || error.message).join("\n").slice(0, 2000);
      const path = relative("/work", task.file.filepath);
      writeSync(4, "case " + JSON.stringify({ nonce: this.nonce, path, testCaseId, status, message, durationMs: result.duration }) + "\n");
    }
  }

  onFinished(files, errors) {
    if (!files || errors?.length) return;
    const results = [];
    function collect(task, path) {
      if (task.type === "suite") {
        for (const child of task.tasks) collect(child, path);
        return;
      }
      const testCaseId = /\[TC:([^\]]+)\]/.exec(task.name)?.[1];
      const state = task.result?.state ?? task.mode;
      const failures = task.result?.errors ?? [];
      results.push({
        path, testCaseId, status: { pass: "passed", fail: "failed", skip: "skipped", todo: "skipped" }[state],
        assertion: failures.length === 1 && failures[0].name === "AssertionError" && failures[0].actual !== undefined,
        message: failures.map(error => error.stack || error.message).join("\n").slice(0, 2000),
      });
    }
    for (const file of files) {
      const path = relative("/work", file.filepath);
      if (!file.tasks.length && file.result?.state === "fail" && file.result.errors?.length) {
        results.push({ path, collectionFailure: true, status: "failed", message: file.result.errors.map(error => error.message).join("\n").slice(0, 2000) });
      } else {
        collect(file, path);
      }
    }
    writeSync(4, JSON.stringify({ version: 1, nonce: this.nonce, results, timings: { collectionMs: files.reduce((sum, file) => sum + (file.collectDuration ?? 0), 0), testExecutionMs: files.reduce((sum, file) => sum + (file.result?.duration ?? 0), 0) } }) + "\n");
  }
}
