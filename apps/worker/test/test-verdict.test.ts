import { expect, test } from "bun:test";
import { baseVerified, classifyFailure } from "@bloody-roar/shared/test-verdict";

test.each([
  ["AssertionError: expected 2 to be 2.5 // Object.is equality\n    at /work/__bloodyroar__/assert.test.ts:2:47\n    at file:///work/node_modules/@vitest/runner/dist/index.js:146:14\n    at file:///work/node_modules/@vitest/runner/dist/index.js:533:11\n    at runWithTimeout (file:///work/node_modules/@vitest/runner/dist/index.js:39:7)\n    at runTest (file:///work/node_modules/@vitest/runner/dist/index.js:1056:17)\n    at processTicksAndRejections (node:internal/process/task_queues:103:5)\n    at runSuite (file:///work/node_modules/@vitest/runner/dist/index.js:1205:15)\n    at runFiles (file:///work/node_modules/@vitest/runner/dist/index.js:1262:5)\n    at startTests (file:///work/node_modules/@vitest/runner/dist/index.js:1271:3)\n    at file:///work/node_modules/vitest/dist/chunks/runBaseTests.3qpJUEJM.js:126:11", "ASSERTION"],
  ["TypeError: {(intermediate value)}.missing is not a function\n    at /work/__bloodyroar__/api.test.ts:2:54\n    at file:///work/node_modules/@vitest/runner/dist/index.js:146:14\n    at file:///work/node_modules/@vitest/runner/dist/index.js:533:11\n    at runWithTimeout (file:///work/node_modules/@vitest/runner/dist/index.js:39:7)\n    at runTest (file:///work/node_modules/@vitest/runner/dist/index.js:1056:17)\n    at processTicksAndRejections (node:internal/process/task_queues:103:5)\n    at runSuite (file:///work/node_modules/@vitest/runner/dist/index.js:1205:15)\n    at runFiles (file:///work/node_modules/@vitest/runner/dist/index.js:1262:5)\n    at startTests (file:///work/node_modules/@vitest/runner/dist/index.js:1271:3)\n    at file:///work/node_modules/vitest/dist/chunks/runBaseTests.3qpJUEJM.js:126:11", "MISSING_API"],
  ["TypeError: Cannot convert undefined or null to object\n    at Function.keys (<anonymous>)\n    at /work/__bloodyroar__/runtime.test.ts:2:46\n    at file:///work/node_modules/@vitest/runner/dist/index.js:146:14\n    at file:///work/node_modules/@vitest/runner/dist/index.js:533:11\n    at runWithTimeout (file:///work/node_modules/@vitest/runner/dist/index.js:39:7)\n    at runTest (file:///work/node_modules/@vitest/runner/dist/index.js:1056:17)\n    at processTicksAndRejections (node:internal/process/task_queues:103:5)\n    at runSuite (file:///work/node_modules/@vitest/runner/dist/index.js:1205:15)\n    at runFiles (file:///work/node_modules/@vitest/runner/dist/index.js:1262:5)\n    at startTests (file:///work/node_modules/@vitest/runner/dist/index.js:1271:3)", "RUNTIME_ERROR"],
  ["value = 1\n\n    @pytest.mark.parametrize(\"value\", [1], ids=[\"[TC:assert]\"])\n    def test_case(value):\n>       assert 2 == 2.5\nE       assert 2 == 2.5\n\n__bloodyroar__/test_assert.py:4: AssertionError", "ASSERTION"],
  ["value = 1\n\n    @pytest.mark.parametrize(\"value\", [1], ids=[\"[TC:import]\"])\n    def test_case(value):\n>       import br_missing_module\nE       ModuleNotFoundError: No module named 'br_missing_module'\n\n__bloodyroar__/test_import.py:4: ModuleNotFoundError", "IMPORT_ERROR"],
  ["value = 1\n\n    @pytest.mark.parametrize(\"value\", [1], ids=[\"[TC:api]\"])\n    def test_case(value):\n>       object().missing()\nE       AttributeError: 'object' object has no attribute 'missing'\n\n__bloodyroar__/test_api.py:4: AttributeError", "MISSING_API"],
  ["value = 1\n\n    @pytest.mark.parametrize(\"value\", [1], ids=[\"[TC:runtime]\"])\n    def test_case(value):\n>       len(3)\nE       TypeError: object of type 'int' has no len()\n\n__bloodyroar__/test_runtime.py:4: TypeError", "RUNTIME_ERROR"],
  ["Failed to load url ../missing (resolved id: ../missing) in /work/__bloodyroar__/import.test.ts. Does the file exist?", "IMPORT_ERROR"],
  ["Transform failed with 1 error:\n/work/__bloodyroar__/syntax.test.ts:2:45: ERROR: Unexpected \";\"", "SYNTAX_ERROR"],
  ["E   SyntaxError: invalid syntax", "SYNTAX_ERROR"],
  ["No result", "NO_RESULT"],
] as const)("classifies runner message %s as %s", (message, kind) => {
  expect(classifyFailure(message)).toBe(kind);
});

test("verifies only a passing positive test or an assertion-failing regression", () => {
  expect(classifyFailure(undefined)).toBe("NO_RESULT");
  expect(classifyFailure("Collection failure: AssertionError: expected 2 to be 3")).toBe("RUNTIME_ERROR");
  expect(classifyFailure("Collection failure: Failed to load url ../missing")).toBe("IMPORT_ERROR");
  expect(baseVerified({ expectBaseFail: false, baseStatus: "passed", baseFailureKind: null })).toBe(true);
  expect(baseVerified({ expectBaseFail: true, baseStatus: "failed", baseFailureKind: "ASSERTION" })).toBe(true);
  expect(baseVerified({ expectBaseFail: true, baseStatus: "failed", baseFailureKind: "IMPORT_ERROR" })).toBe(false);
  expect(baseVerified({ expectBaseFail: true, baseStatus: "failed", baseFailureKind: null })).toBe(false);
});
