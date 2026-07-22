export type InstanceSource = "docker" | "manual" | "env";

export interface HealthInfo {
  ok: boolean;
  raw?: unknown;
  services?: Record<string, string | { status?: string }>;
  edition?: string;
  version?: string;
  error?: string;
  checkedAt: string;
}

export interface MiniStackInstance {
  id: string;
  name: string;
  endpoint: string;
  source: InstanceSource;
  containerId?: string;
  containerName?: string;
  image?: string;
  status: string;
  ports?: { host: number; container: number; protocol: string }[];
  labels?: Record<string, string>;
  createdAt?: string;
  region?: string;
  accountId?: string;
  health?: HealthInfo | null;
}

export interface ResourceSnapshot {
  s3Buckets: { name: string; creationDate?: string }[];
  sqsQueues: { url: string; name: string }[];
  dynamoTables: { name: string }[];
  lambdaFunctions: {
    name: string;
    runtime?: string;
    memorySize?: number;
    timeout?: number;
    lastModified?: string;
  }[];
  snsTopics: { arn: string; name: string }[];
  ssmParameters: { name: string; type?: string }[];
  secrets: { name: string; arn?: string }[];
  logGroups: { name: string; storedBytes?: number }[];
  eventBuses: { name: string; arn?: string }[];
  callerIdentity?: { account?: string; arn?: string; userId?: string };
  errors: Record<string, string>;
  collectedAt: string;
}

export interface InstanceDetail {
  instance: MiniStackInstance;
  health: HealthInfo | null;
  stats: {
    cpuPercent: number;
    memoryUsageMb: number;
    memoryLimitMb: number;
    memoryPercent: number;
    networkRxMb: number;
    networkTxMb: number;
  } | null;
  inspect: {
    id?: string;
    name?: string;
    created?: string;
    state?: { Status?: string; StartedAt?: string; FinishedAt?: string };
    image?: string;
    env?: string[];
    labels?: Record<string, string>;
    networks?: Record<string, { IPAddress?: string }>;
    restartPolicy?: { Name?: string };
  } | null;
}
