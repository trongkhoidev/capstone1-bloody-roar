import { expect, it } from "vitest";
import { devExtensionErrorFilter } from "@/app/dev-extension-error-filter";

const extensionUrl = "chrome-extension://nimlmejbmnecnaghgmbahmbaddhjbecg/executors/200.js";
const appUrl = "http://localhost:4000/app.js";
const extensionStack = `TypeError: Cannot read properties of undefined (reading 'M_ID')\n    at I (${extensionUrl}:1:761)`;
const appStack = `Error: app error\n    at render (${appUrl}:1:1)\n    at I (${extensionUrl}:1:761)`;

it.each([
  ["extension filename", new ErrorEvent("error", { filename: extensionUrl, cancelable: true }), false],
  ["extension stack", new ErrorEvent("error", { error: { stack: extensionStack }, cancelable: true }), false],
  ["application filename", new ErrorEvent("error", { filename: appUrl, error: { stack: extensionStack } }), true],
  ["application stack with an extension caller", new ErrorEvent("error", { error: { stack: appStack } }), true],
  ["extension rejection", Object.assign(new Event("unhandledrejection", { cancelable: true }), { reason: { stack: extensionStack } }), false],
  ["application rejection", Object.assign(new Event("unhandledrejection"), { reason: { stack: appStack } }), true],
  ["rejection without a stack", Object.assign(new Event("unhandledrejection"), { reason: "unknown failure" }), true],
])("handles %s without canceling default browser reporting", (_name, event, shouldReachOverlay) => {
  const target = new EventTarget();
  let reachedOverlay = false;
  target.addEventListener(event.type, () => { reachedOverlay = true; });
  new Function("window", devExtensionErrorFilter)(target);

  expect(target.dispatchEvent(event)).toBe(true);
  expect(reachedOverlay).toBe(shouldReachOverlay);
});
