import { isAllowed } from "./rpc-filter.ts";

const token = process.env.RPC_PROXY_TOKEN;
if (!token) throw new Error("RPC_PROXY_TOKEN is required");
const upstream = process.env.RPC_UPSTREAM ?? "http://127.0.0.1:8545";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, OPTIONS" };
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.RPC_PROXY_PORT ?? 8547),
  async fetch(request) {
    if (new URL(request.url).pathname !== `/${token}`) return new Response("Not found", { status: 404 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });
    const body = await request.json().catch(() => null);
    if (!isAllowed(body)) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32601, message: "Method not allowed" } }, { status: 403, headers: cors });
    const response = await fetch(upstream, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return new Response(response.body, { status: response.status, headers: { ...cors, "content-type": "application/json" } });
  },
});
console.log(`rpc proxy on ${server.hostname}:${server.port} -> ${upstream}`);
