import http from "node:http";

const PORT = Number(process.env.PORT ?? 8788);
const HOST = process.env.HOST ?? "127.0.0.1";
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN ?? "*";
const CLIENT_ID = process.env.GITHUB_CLIENT_ID ?? "";
const MAX_BODY_BYTES = 16 * 1024;
const UPSTREAM_TIMEOUT_MS = 15_000;
const USER_AGENT = "magpie-hub-oauth-proxy";

if (!CLIENT_ID) {
  console.error("GITHUB_CLIENT_ID is required");
  process.exit(1);
}

const corsHeaders = {
  "access-control-allow-origin": ALLOW_ORIGIN,
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "POST, OPTIONS",
  "cache-control": "no-store"
};

class BodyTooLargeError extends Error {
  constructor() {
    super("body too large");
    this.name = "BodyTooLargeError";
  }
}

function sendJson(response, status, payload) {
  const body = payload === undefined ? "" : JSON.stringify(payload);
  response.writeHead(status, {
    ...corsHeaders,
    ...(body ? { "content-type": "application/json" } : {})
  });
  response.end(body);
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

async function askGithub(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "user-agent": USER_AGENT
    },
    body: JSON.stringify({ ...payload, client_id: CLIENT_ID }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

const server = http.createServer(async (request, response) => {
  try {
    if (request.method === "OPTIONS") {
      response.writeHead(204, corsHeaders);
      response.end();
      return;
    }

    if (request.method !== "POST") {
      sendJson(response, 405, { error: "method_not_allowed" });
      return;
    }

    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;

    if (pathname === "/device/code") {
      const body = await readBody(request);
      const scope =
        typeof body.scope === "string" && body.scope.trim()
          ? body.scope.trim().slice(0, 200)
          : "public_repo";
      const { status, data } = await askGithub("https://github.com/login/device/code", {
        scope
      });
      sendJson(response, status, data);
      return;
    }

    if (pathname === "/device/token") {
      const body = await readBody(request);
      const deviceCode = typeof body.deviceCode === "string" ? body.deviceCode.slice(0, 200) : "";
      if (!deviceCode) {
        sendJson(response, 400, { error: "device_code_required" });
        return;
      }
      const { status, data } = await askGithub(
        "https://github.com/login/oauth/access_token",
        {
          device_code: deviceCode,
          grant_type: "urn:ietf:params:oauth:grant-type:device_code"
        }
      );
      sendJson(response, status, data);
      return;
    }

    sendJson(response, 404, { error: "not_found" });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    if (response.headersSent) {
      response.end();
      return;
    }
    if (error instanceof BodyTooLargeError) {
      sendJson(response, 413, { error: "body_too_large" });
      return;
    }
    sendJson(response, 502, { error: "upstream_failed" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`github device proxy on http://${HOST}:${PORT}`);
});
