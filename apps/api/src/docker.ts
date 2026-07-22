import Docker from "dockerode";
import { config } from "./config.js";
import type { ContainerStatsSummary, MiniStackInstance } from "./types.js";

const docker = new Docker({ socketPath: config.dockerSocket });

function isMiniStackContainer(image: string, labels: Record<string, string> = {}): boolean {
  // Explicit opt-in labels (preferred for custom images)
  if (labels["com.ministack.ui"] === "true") return true;
  if (labels["ministack.enabled"] === "true") return true;
  if (labels["com.ministack.role"] === "gateway") return true;

  // Avoid matching this control-plane stack (projeto-ministack-ui-*)
  const img = (image || "").toLowerCase();
  if (img.includes("ministack-ui")) return false;

  // Official / typical MiniStack images only (not any name containing "ministack")
  return (
    img.includes("ministackorg/ministack") ||
    /(^|\/)ministack(?::|$)/.test(img) ||
    img.endsWith("/ministack") ||
    img === "ministack"
  );
}

function isApiInDocker(): boolean {
  return (
    process.env.IN_DOCKER === "1" ||
    process.env.MINISTACK_USE_CONTAINER_DNS === "1"
  );
}

/**
 * Host-side URL the browser/user understands. When the API runs inside Docker,
 * {@link apiReachableUrl} rewrites localhost → host.docker.internal so published
 * ports of containers on *other* Docker networks remain reachable.
 */
function hostEndpointFromPorts(
  ports: { PublicPort?: number; PrivatePort?: number; Type?: string; IP?: string }[],
  containerName?: string,
  labels: Record<string, string> = {},
): { endpoint?: string; mapped: MiniStackInstance["ports"] } {
  const mapped =
    ports
      ?.filter((p) => p.PublicPort && p.PrivatePort)
      .map((p) => ({
        host: p.PublicPort!,
        container: p.PrivatePort!,
        protocol: p.Type ?? "tcp",
      })) ?? [];

  if (labels["com.ministack.endpoint"]) {
    return { endpoint: labels["com.ministack.endpoint"], mapped };
  }

  // Prefer published host ports. Container DNS only works on shared networks;
  // external MiniStacks (e.g. another compose project) only resolve via host port.
  const gateway =
    mapped.find((p) => p.container === 4566) ??
    mapped.find((p) => p.protocol === "tcp");

  if (gateway) {
    return {
      endpoint: `http://localhost:${gateway.host}`,
      mapped,
    };
  }

  // No published ports → same-network container DNS only (in-Docker API)
  if (isApiInDocker() && containerName) {
    return {
      endpoint: `http://${containerName}:4566`,
      mapped,
    };
  }

  return { mapped };
}

/** Rewrite localhost endpoints so an API running in Docker can reach host-published ports. */
export function apiReachableUrl(endpoint: string): string {
  if (!endpoint || !isApiInDocker()) return endpoint;

  const gateway =
    process.env.DOCKER_HOST_GATEWAY?.trim() || "host.docker.internal";

  return endpoint
    .replace(/^(https?:\/\/)localhost(?=[:/]|$)/i, `$1${gateway}`)
    .replace(/^(https?:\/\/)127\.0\.0\.1(?=[:/]|$)/i, `$1${gateway}`)
    .replace(/^(https?:\/\/)\[::1\](?=[:/]|$)/i, `$1${gateway}`);
}

export async function dockerAvailable(): Promise<boolean> {
  try {
    await docker.ping();
    return true;
  } catch {
    return false;
  }
}

export async function discoverMiniStacks(): Promise<MiniStackInstance[]> {
  const containers = await docker.listContainers({ all: true });
  const instances: MiniStackInstance[] = [];

  for (const c of containers) {
    const image = c.Image ?? "";
    const labels = (c.Labels ?? {}) as Record<string, string>;
    if (!isMiniStackContainer(image, labels)) continue;

    const names = (c.Names ?? []).map((n) => n.replace(/^\//, ""));
    const name =
      labels["com.ministack.name"] ||
      labels["com.docker.compose.service"] ||
      names[0] ||
      c.Id.slice(0, 12);

    const { endpoint, mapped } = hostEndpointFromPorts(
      c.Ports ?? [],
      names[0],
      labels,
    );
    const statusRaw = (c.State ?? "unknown").toLowerCase();
    const status = (
      ["running", "exited", "created", "paused", "restarting"].includes(statusRaw)
        ? statusRaw
        : "unknown"
    ) as MiniStackInstance["status"];

    instances.push({
      id: `docker:${c.Id.slice(0, 12)}`,
      name,
      endpoint: endpoint ?? labels["com.ministack.endpoint"] ?? "",
      source: "docker",
      containerId: c.Id,
      containerName: names[0],
      image,
      status,
      ports: mapped,
      labels,
      createdAt: c.Created ? new Date(c.Created * 1000).toISOString() : undefined,
      region: labels["com.ministack.region"] || config.awsRegion,
      accountId: labels["com.ministack.account"],
    });
  }

  return instances;
}

export async function containerAction(
  containerId: string,
  action: "start" | "stop" | "restart" | "kill",
): Promise<void> {
  const container = docker.getContainer(containerId);
  switch (action) {
    case "start":
      await container.start();
      break;
    case "stop":
      await container.stop({ t: 10 });
      break;
    case "restart":
      await container.restart({ t: 10 });
      break;
    case "kill":
      await container.kill();
      break;
  }
}

export async function getContainerLogs(
  containerId: string,
  tail = 200,
): Promise<string> {
  const container = docker.getContainer(containerId);
  const buffer = (await container.logs({
    stdout: true,
    stderr: true,
    tail,
    timestamps: true,
  })) as Buffer;

  // Docker multiplexes stdout/stderr with an 8-byte header when TTY is false
  return demuxDockerLogs(buffer);
}

function demuxDockerLogs(buffer: Buffer): string {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return String(buffer ?? "");
  }

  // Heuristic: if first byte is 0-2 and length looks framed, demux
  const looksFramed = buffer.length > 8 && buffer[0] <= 2;
  if (!looksFramed) return buffer.toString("utf8");

  const chunks: string[] = [];
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const size = buffer.readUInt32BE(offset + 4);
    offset += 8;
    if (offset + size > buffer.length) break;
    chunks.push(buffer.subarray(offset, offset + size).toString("utf8"));
    offset += size;
  }
  return chunks.join("") || buffer.toString("utf8");
}

export async function getContainerStats(
  containerId: string,
): Promise<ContainerStatsSummary | null> {
  try {
    const container = docker.getContainer(containerId);
    const stats = (await container.stats({ stream: false })) as {
      cpu_stats?: {
        cpu_usage?: { total_usage?: number };
        system_cpu_usage?: number;
        online_cpus?: number;
      };
      precpu_stats?: {
        cpu_usage?: { total_usage?: number };
        system_cpu_usage?: number;
      };
      memory_stats?: { usage?: number; limit?: number };
      networks?: Record<string, { rx_bytes?: number; tx_bytes?: number }>;
    };

    const cpuDelta =
      (stats.cpu_stats?.cpu_usage?.total_usage ?? 0) -
      (stats.precpu_stats?.cpu_usage?.total_usage ?? 0);
    const systemDelta =
      (stats.cpu_stats?.system_cpu_usage ?? 0) -
      (stats.precpu_stats?.system_cpu_usage ?? 0);
    const onlineCpus = stats.cpu_stats?.online_cpus ?? 1;
    const cpuPercent =
      systemDelta > 0 && cpuDelta > 0
        ? (cpuDelta / systemDelta) * onlineCpus * 100
        : 0;

    const memUsage = stats.memory_stats?.usage ?? 0;
    const memLimit = stats.memory_stats?.limit ?? 1;

    let rx = 0;
    let tx = 0;
    for (const n of Object.values(stats.networks ?? {})) {
      rx += n.rx_bytes ?? 0;
      tx += n.tx_bytes ?? 0;
    }

    return {
      cpuPercent: Math.round(cpuPercent * 100) / 100,
      memoryUsageMb: Math.round((memUsage / 1024 / 1024) * 100) / 100,
      memoryLimitMb: Math.round((memLimit / 1024 / 1024) * 100) / 100,
      memoryPercent: Math.round((memUsage / memLimit) * 10000) / 100,
      networkRxMb: Math.round((rx / 1024 / 1024) * 100) / 100,
      networkTxMb: Math.round((tx / 1024 / 1024) * 100) / 100,
    };
  } catch {
    return null;
  }
}

export async function inspectContainer(containerId: string) {
  const container = docker.getContainer(containerId);
  return container.inspect();
}
