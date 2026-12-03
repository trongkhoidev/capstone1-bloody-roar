export const devExtensionErrorFilter = String.raw`
(() => {
  const isExtensionStack = (stack) => {
    if (typeof stack !== "string") return false;
    const firstFrame = stack.split("\n").map((line) => line.trim()).find((line) => line.startsWith("at "));
    return /^at (?:[^()]+ \()?chrome-extension:\/\//.test(firstFrame ?? "");
  };

  window.addEventListener("error", (event) => {
    const fromExtension = event.filename
      ? event.filename.startsWith("chrome-extension://")
      : isExtensionStack(event.error?.stack);
    if (fromExtension) event.stopImmediatePropagation();
  }, true);

  window.addEventListener("unhandledrejection", (event) => {
    if (isExtensionStack(event.reason?.stack)) event.stopImmediatePropagation();
  }, true);
})();
`;
