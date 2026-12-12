import react from "@vitejs/plugin-react";
import path from "node:path";
export default {
  plugins: [react()],
  resolve: { alias: { "@": path.resolve("src"), "@bloody-roar/shared": path.resolve("../../packages/shared/src") } },
  server: { host: "127.0.0.1", port: 4023, fs: { allow: [path.resolve("../..")] } },
};
