import { config } from "./config.js";
import { apiReachableUrl } from "./docker.js";
import type { HealthInfo } from "./types.js";

export async function fetchHealth(endpoint: string): Promise<HealthInfo> {
  const checkedAt = new Date().toISOString();
  if (!endpoint) {
    return { ok: false, error: "No endpoint", checkedAt };
  }

  const base = apiReachableUrl(endpoint).replace(/\/$/, "");
  const urls = [
    `${base}/_ministack/health`,
    `${base}/_localstack/health`,
    `${base}/health`,
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const raw = (await res.json()) as Record<string, unknown>;
      const services =
        (raw.services as HealthInfo["services"]) ||
        (raw as HealthInfo["services"]);

      return {
        ok: true,
        raw,
        services: typeof services === "object" ? services : undefined,
        edition: typeof raw.edition === "string" ? raw.edition : undefined,
        version:
          typeof raw.version === "string"
            ? raw.version
            : typeof raw.ministack === "string"
              ? raw.ministack
              : undefined,
        checkedAt,
      };
    } catch {
      // try next
    }
  }

  return {
    ok: false,
    error: "Health endpoint unreachable",
    checkedAt,
  };
}

export async function resetInstance(
  endpoint: string,
  reinit = false,
): Promise<{ ok: boolean; status: number; body: string }> {
  const base = apiReachableUrl(endpoint).replace(/\/$/, "");
  const url = `${base}/_ministack/reset${reinit ? "?init=1" : ""}`;
  const res = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.text();
  return { ok: res.ok, status: res.status, body };
}

export async function fetchInternal(
  endpoint: string,
  path: string,
): Promise<unknown> {
  const base = apiReachableUrl(endpoint).replace(/\/$/, "");
  const url = `${base}/_ministack/${path.replace(/^\//, "")}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) {
    throw new Error(`Internal API ${path} failed: ${res.status}`);
  }
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export async function setRuntimeConfig(
  endpoint: string,
  payload: Record<string, unknown>,
): Promise<unknown> {
  const base = apiReachableUrl(endpoint).replace(/\/$/, "");
  const url = `${base}/_ministack/config`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Config failed: ${res.status} ${text}`);
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export function awsClientConfig(
  endpoint: string,
  opts?: { region?: string; accountId?: string; accessKeyId?: string },
) {
  // MiniStack multi-tenancy: a 12-digit access key becomes the account id
  const account = opts?.accountId?.replace(/\D/g, "");
  const accessKeyId =
    opts?.accessKeyId ||
    (account && account.length === 12 ? account : config.awsAccessKeyId);

  return {
    endpoint: apiReachableUrl(endpoint).replace(/\/$/, ""),
    region: opts?.region || config.awsRegion,
    credentials: {
      accessKeyId,
      secretAccessKey: config.awsSecretAccessKey,
    },
    forcePathStyle: true,
  };
}
