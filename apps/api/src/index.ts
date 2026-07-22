import express from "express";
import cors from "cors";
import { config } from "./config.js";
import {
  addManual,
  findInstance,
  listAllInstances,
  removeManual,
} from "./instances.js";
import {
  containerAction,
  getContainerLogs,
  getContainerStats,
  inspectContainer,
} from "./docker.js";
import {
  fetchHealth,
  fetchInternal,
  resetInstance,
  setRuntimeConfig,
} from "./ministack.js";
import { collectResources } from "./aws-resources.js";
import { manageResource, type ManageRequest } from "./aws-manage.js";

const app = express();
app.use(cors({ origin: config.corsOrigin === "*" ? true : config.corsOrigin }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "ministack-ui-api", time: new Date().toISOString() });
});

app.get("/api/instances", async (_req, res) => {
  try {
    const { dockerOk, instances } = await listAllInstances();

    // Enrich with live health (parallel, best-effort)
    const enriched = await Promise.all(
      instances.map(async (inst) => {
        if (!inst.endpoint || inst.status === "exited") {
          return { ...inst, health: null as null };
        }
        const health = await fetchHealth(inst.endpoint);
        return {
          ...inst,
          status: health.ok
            ? ("running" as const)
            : inst.source === "docker"
              ? inst.status
              : ("unreachable" as const),
          health,
        };
      }),
    );

    res.json({ dockerOk, instances: enriched });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

app.post("/api/instances", (req, res) => {
  const { name, endpoint, region } = req.body ?? {};
  if (!endpoint || typeof endpoint !== "string") {
    res.status(400).json({ error: "endpoint is required" });
    return;
  }
  try {
    const inst = addManual({
      name: typeof name === "string" ? name : endpoint,
      endpoint,
      region: typeof region === "string" ? region : undefined,
    });
    res.status(201).json(inst);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

app.delete("/api/instances/:id", (req, res) => {
  if (!req.params.id.startsWith("manual:")) {
    res.status(400).json({ error: "Only manual instances can be removed" });
    return;
  }
  const ok = removeManual(req.params.id);
  res.status(ok ? 204 : 404).end();
});

app.get("/api/instances/:id", async (req, res) => {
  try {
    const inst = await findInstance(req.params.id);
    if (!inst) {
      res.status(404).json({ error: "Instance not found" });
      return;
    }
    const health = inst.endpoint ? await fetchHealth(inst.endpoint) : null;
    let stats = null;
    let inspect = null;
    if (inst.containerId) {
      stats = await getContainerStats(inst.containerId);
      try {
        inspect = await inspectContainer(inst.containerId);
      } catch {
        inspect = null;
      }
    }
    res.json({ instance: inst, health, stats, inspect: summarizeInspect(inspect) });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

function summarizeInspect(inspect: unknown) {
  if (!inspect || typeof inspect !== "object") return null;
  const i = inspect as {
    Id?: string;
    Name?: string;
    Created?: string;
    State?: { Status?: string; StartedAt?: string; FinishedAt?: string; Health?: unknown };
    Config?: { Image?: string; Env?: string[]; Labels?: Record<string, string> };
    NetworkSettings?: { Networks?: Record<string, { IPAddress?: string }> };
    HostConfig?: { RestartPolicy?: { Name?: string }; Memory?: number; NanoCpus?: number };
  };
  return {
    id: i.Id,
    name: i.Name?.replace(/^\//, ""),
    created: i.Created,
    state: i.State,
    image: i.Config?.Image,
    env: i.Config?.Env?.filter(
      (e) =>
        e.startsWith("MINISTACK_") ||
        e.startsWith("GATEWAY_") ||
        e.startsWith("SERVICES") ||
        e.startsWith("DEBUG") ||
        e.startsWith("PERSIST") ||
        e.startsWith("REDIS_"),
    ),
    labels: i.Config?.Labels,
    networks: i.NetworkSettings?.Networks,
    restartPolicy: i.HostConfig?.RestartPolicy,
  };
}

app.post("/api/instances/:id/docker/:action", async (req, res) => {
  const action = req.params.action as "start" | "stop" | "restart" | "kill";
  if (!["start", "stop", "restart", "kill"].includes(action)) {
    res.status(400).json({ error: "Invalid action" });
    return;
  }
  try {
    const inst = await findInstance(req.params.id);
    if (!inst?.containerId) {
      res.status(400).json({ error: "Instance has no Docker container" });
      return;
    }
    await containerAction(inst.containerId, action);
    res.json({ ok: true, action });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

app.get("/api/instances/:id/logs", async (req, res) => {
  try {
    const inst = await findInstance(req.params.id);
    if (!inst?.containerId) {
      res.status(400).json({ error: "Instance has no Docker container" });
      return;
    }
    const tail = Number(req.query.tail ?? 200);
    const logs = await getContainerLogs(inst.containerId, tail);
    res.json({ logs });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

app.get("/api/instances/:id/resources", async (req, res) => {
  try {
    const inst = await findInstance(req.params.id);
    if (!inst?.endpoint) {
      res.status(400).json({ error: "Instance has no endpoint" });
      return;
    }
    const resources = await collectResources(inst.endpoint, {
      region: inst.region,
      accountId: inst.accountId,
    });
    res.json(resources);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

/** Manage a specific AWS resource on a MiniStack instance (list/get/put/delete/etc.). */
app.post("/api/instances/:id/manage", async (req, res) => {
  try {
    const inst = await findInstance(req.params.id);
    if (!inst?.endpoint) {
      res.status(400).json({ error: "Instance has no endpoint" });
      return;
    }
    const body = req.body ?? {};
    const service = body.service;
    const action = body.action;
    if (!service || !action || typeof service !== "string" || typeof action !== "string") {
      res.status(400).json({ error: "service and action are required" });
      return;
    }
    const manageReq: ManageRequest = {
      service: service as ManageRequest["service"],
      action,
      params: (body.params && typeof body.params === "object"
        ? body.params
        : {}) as Record<string, unknown>,
    };
    const result = await manageResource(inst.endpoint, manageReq, {
      region: inst.region,
      accountId: inst.accountId,
    });
    res.json({ ok: true, result });
  } catch (e) {
    res.status(500).json({
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    });
  }
});

app.post("/api/instances/:id/reset", async (req, res) => {
  try {
    const inst = await findInstance(req.params.id);
    if (!inst?.endpoint) {
      res.status(400).json({ error: "Instance has no endpoint" });
      return;
    }
    const reinit = Boolean(req.body?.init);
    const result = await resetInstance(inst.endpoint, reinit);
    res.status(result.ok ? 200 : 502).json(result);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

app.get(/^\/api\/instances\/([^/]+)\/internal\/(.+)$/, async (req, res) => {
  try {
    const id = req.params[0];
    const path = req.params[1];
    const inst = await findInstance(id);
    if (!inst?.endpoint) {
      res.status(400).json({ error: "Instance has no endpoint" });
      return;
    }
    const data = await fetchInternal(inst.endpoint, path);
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

app.post("/api/instances/:id/config", async (req, res) => {
  try {
    const inst = await findInstance(req.params.id);
    if (!inst?.endpoint) {
      res.status(400).json({ error: "Instance has no endpoint" });
      return;
    }
    const data = await setRuntimeConfig(inst.endpoint, req.body ?? {});
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

app.listen(config.port, config.host, () => {
  console.log(
    `[ministack-ui-api] listening on http://${config.host}:${config.port}`,
  );
  console.log(`[ministack-ui-api] docker socket: ${config.dockerSocket}`);
});
