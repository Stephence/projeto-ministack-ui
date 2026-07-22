import type { InstanceDetail, MiniStackInstance, ResourceSnapshot } from "./types";

const BASE = import.meta.env.VITE_API_URL ?? "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export function listInstances() {
  return request<{ dockerOk: boolean; instances: MiniStackInstance[] }>(
    "/api/instances",
  );
}

export function addInstance(body: { name: string; endpoint: string; region?: string }) {
  return request<MiniStackInstance>("/api/instances", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function removeInstance(id: string) {
  return request<void>(`/api/instances/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function getInstance(id: string) {
  return request<InstanceDetail>(`/api/instances/${encodeURIComponent(id)}`);
}

export function dockerAction(id: string, action: "start" | "stop" | "restart" | "kill") {
  return request<{ ok: boolean }>(
    `/api/instances/${encodeURIComponent(id)}/docker/${action}`,
    { method: "POST" },
  );
}

export function getLogs(id: string, tail = 200) {
  return request<{ logs: string }>(
    `/api/instances/${encodeURIComponent(id)}/logs?tail=${tail}`,
  );
}

export function getResources(id: string) {
  return request<ResourceSnapshot>(
    `/api/instances/${encodeURIComponent(id)}/resources`,
  );
}

export type ManageService =
  | "s3"
  | "sqs"
  | "dynamodb"
  | "lambda"
  | "sns"
  | "ssm"
  | "secrets"
  | "logs"
  | "eventbridge";

export function manageResource(
  id: string,
  body: {
    service: ManageService;
    action: string;
    params?: Record<string, unknown>;
  },
) {
  return request<{ ok: boolean; result?: unknown; error?: string }>(
    `/api/instances/${encodeURIComponent(id)}/manage`,
    { method: "POST", body: JSON.stringify(body) },
  );
}

export function resetInstance(id: string, init = false) {
  return request<{ ok: boolean; status: number; body: string }>(
    `/api/instances/${encodeURIComponent(id)}/reset`,
    { method: "POST", body: JSON.stringify({ init }) },
  );
}

export function getInternal(id: string, path: string) {
  return request<unknown>(
    `/api/instances/${encodeURIComponent(id)}/internal/${path}`,
  );
}
