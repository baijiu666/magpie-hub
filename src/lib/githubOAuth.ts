export interface GithubOAuthConfig {
  proxyUrl: string;
  scope: string;
}

export interface DeviceCodeGrant {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  intervalSeconds: number;
  expiresInSeconds: number;
}

async function postJson(url: string, payload: unknown, signal?: AbortSignal) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(payload),
    signal
  });
  return { status: response.status, data: (await response.json()) as Record<string, unknown> };
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("已取消", "AbortError"));
      return;
    }
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("已取消", "AbortError"));
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function requestDeviceCode(config: GithubOAuthConfig, signal?: AbortSignal): Promise<DeviceCodeGrant> {
  const { status, data } = await postJson(`${config.proxyUrl}/device/code`, { scope: config.scope }, signal);
  if (status >= 400 || typeof data.device_code !== "string") {
    throw new Error(typeof data.error === "string" ? data.error : "无法取得设备验证码");
  }
  return {
    deviceCode: data.device_code,
    userCode: String(data.user_code ?? ""),
    verificationUri: String(data.verification_uri ?? "https://github.com/login/device"),
    intervalSeconds: Number(data.interval ?? 5),
    expiresInSeconds: Number(data.expires_in ?? 900)
  };
}

export async function pollDeviceToken(
  config: GithubOAuthConfig,
  deviceCode: string,
  intervalSeconds: number,
  expiresInSeconds: number,
  signal?: AbortSignal
): Promise<string> {
  const deadline = Date.now() + expiresInSeconds * 1000;
  let waitSeconds = Math.max(1, intervalSeconds);

  while (Date.now() < deadline) {
    await wait(waitSeconds * 1000, signal);
    const { data } = await postJson(`${config.proxyUrl}/device/token`, { deviceCode }, signal);

    if (typeof data.access_token === "string") return data.access_token;

    const error = typeof data.error === "string" ? data.error : "";
    if (error === "authorization_pending") continue;
    if (error === "slow_down") {
      waitSeconds += 5;
      continue;
    }
    if (error === "expired_token") throw new Error("验证码已过期，请重新授权");
    if (error === "access_denied") throw new Error("授权被拒绝");
    if (error) throw new Error(error);
  }

  throw new Error("授权超时，请重新授权");
}
