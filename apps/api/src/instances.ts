import { randomUUID } from "node:crypto";
import { config } from "./config.js";
import { discoverMiniStacks, dockerAvailable } from "./docker.js";
import type { MiniStackInstance } from "./types.js";

/** Manually registered endpoints (in-memory; restart-safe via env also supported) */
const manual = new Map<string, MiniStackInstance>();

export function listManual(): MiniStackInstance[] {
  return [...manual.values()];
}

export function addManual(input: {
  name: string;
  endpoint: string;
  region?: string;
}): MiniStackInstance {
  const endpoint = input.endpoint.replace(/\/$/, "");
  // dedupe by endpoint
  for (const [id, inst] of manual) {
    if (inst.endpoint === endpoint) {
      inst.name = input.name || inst.name;
      if (input.region) inst.region = input.region;
      return inst;
    }
  }
  const inst: MiniStackInstance = {
    id: `manual:${randomUUID().slice(0, 8)}`,
    name: input.name || endpoint,
    endpoint,
    source: "manual",
    status: "unknown",
    region: input.region || config.awsRegion,
  };
  manual.set(inst.id, inst);
  return inst;
}

export function removeManual(id: string): boolean {
  return manual.delete(id);
}

export function getManual(id: string): MiniStackInstance | undefined {
  return manual.get(id);
}

function envInstances(): MiniStackInstance[] {
  return config.staticEndpoints.map((endpoint, i) => ({
    id: `env:${i}`,
    name: `env-ministack-${i + 1}`,
    endpoint: endpoint.replace(/\/$/, ""),
    source: "env" as const,
    status: "unknown" as const,
    region: config.awsRegion,
  }));
}

export async function listAllInstances(): Promise<{
  dockerOk: boolean;
  instances: MiniStackInstance[];
}> {
  let dockerOk = false;
  let dockerInstances: MiniStackInstance[] = [];

  try {
    dockerOk = await dockerAvailable();
    if (dockerOk) {
      dockerInstances = await discoverMiniStacks();
    }
  } catch {
    dockerOk = false;
  }

  const seen = new Set<string>();
  const merged: MiniStackInstance[] = [];

  for (const inst of [...dockerInstances, ...listManual(), ...envInstances()]) {
    const key = inst.endpoint || inst.id;
    if (inst.endpoint && seen.has(inst.endpoint)) {
      // Prefer docker metadata when endpoint collides
      const existing = merged.find((m) => m.endpoint === inst.endpoint);
      if (existing && inst.source === "docker") {
        Object.assign(existing, {
          ...inst,
          name: inst.name || existing.name,
        });
      }
      continue;
    }
    if (inst.endpoint) seen.add(inst.endpoint);
    merged.push(inst);
  }

  return { dockerOk, instances: merged };
}

export async function findInstance(id: string): Promise<MiniStackInstance | undefined> {
  const { instances } = await listAllInstances();
  return instances.find((i) => i.id === id || i.containerId === id);
}
