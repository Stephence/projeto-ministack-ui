import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addInstance,
  dockerAction,
  getInstance,
  getInternal,
  getLogs,
  getResources,
  listInstances,
  manageResource,
  removeInstance,
  resetInstance,
} from "./api";
import ResourceManager, {
  type SelectedResource,
} from "./ResourceManager";
import type {
  InstanceDetail,
  MiniStackInstance,
  ResourceSnapshot,
} from "./types";

type Tab = "overview" | "resources" | "logs" | "internal";

function StatusBadge({ status }: { status: string }) {
  const s = (status || "unknown").toLowerCase();
  return <span className={`badge ${s}`}>{s}</span>;
}

function serviceStatus(value: string | { status?: string } | undefined): string {
  if (!value) return "unknown";
  if (typeof value === "string") return value;
  return value.status ?? "unknown";
}

export default function App() {
  const [instances, setInstances] = useState<MiniStackInstance[]>([]);
  const [dockerOk, setDockerOk] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<InstanceDetail | null>(null);
  const [resources, setResources] = useState<ResourceSnapshot | null>(null);
  const [logs, setLogs] = useState("");
  const [internalData, setInternalData] = useState<unknown>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", endpoint: "http://localhost:4566" });
  const [selectedResource, setSelectedResource] = useState<SelectedResource | null>(null);

  const selected = useMemo(
    () => instances.find((i) => i.id === selectedId) ?? null,
    [instances, selectedId],
  );

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const refreshList = useCallback(async () => {
    try {
      const data = await listInstances();
      setDockerOk(data.dockerOk);
      setInstances(data.instances);
      setError(null);
      if (!selectedId && data.instances.length > 0) {
        setSelectedId(data.instances[0].id);
      }
      if (selectedId && !data.instances.some((i) => i.id === selectedId)) {
        setSelectedId(data.instances[0]?.id ?? null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [selectedId]);

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true);
    try {
      const d = await getInstance(id);
      setDetail(d);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadResources = useCallback(async (id: string) => {
    setLoading(true);
    try {
      const r = await getResources(id);
      setResources(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLogs = useCallback(async (id: string) => {
    setLoading(true);
    try {
      const r = await getLogs(id, 300);
      setLogs(r.logs || "(sem logs)");
    } catch (e) {
      setLogs(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshList();
    const t = setInterval(() => void refreshList(), 8000);
    return () => clearInterval(t);
  }, [refreshList]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setResources(null);
      setLogs("");
      setInternalData(null);
      setSelectedResource(null);
      return;
    }
    setSelectedResource(null);
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    if (!selectedId) return;
    if (tab === "resources") {
      setSelectedResource(null);
      void loadResources(selectedId);
    }
    if (tab === "logs") void loadLogs(selectedId);
    if (tab === "internal") {
      void (async () => {
        try {
          const data = await getInternal(selectedId, "sqs/messages");
          setInternalData(data);
        } catch (e) {
          setInternalData({ error: e instanceof Error ? e.message : String(e) });
        }
      })();
    }
  }, [tab, selectedId, loadResources, loadLogs]);

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    try {
      const inst = await addInstance(form);
      showToast(`Instância adicionada: ${inst.name}`);
      setForm({ name: "", endpoint: "http://localhost:4566" });
      await refreshList();
      setSelectedId(inst.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onDocker(action: "start" | "stop" | "restart" | "kill") {
    if (!selectedId) return;
    try {
      await dockerAction(selectedId, action);
      showToast(`Docker: ${action}`);
      await refreshList();
      await loadDetail(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onReset(init: boolean) {
    if (!selectedId) return;
    if (
      !confirm(
        init
          ? "Resetar estado e re-executar init scripts?"
          : "Resetar todo o estado desta MiniStack?",
      )
    ) {
      return;
    }
    try {
      await resetInstance(selectedId, init);
      showToast(init ? "Reset + init ok" : "Reset ok");
      if (tab === "resources") await loadResources(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onRemove() {
    if (!selectedId?.startsWith("manual:")) return;
    try {
      await removeInstance(selectedId);
      showToast("Instância removida");
      setSelectedId(null);
      await refreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const healthServices = detail?.health?.services;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">MS</div>
          <div>
            <h1>Ministack UI</h1>
            <p>Control plane multi-instância</p>
          </div>
        </div>

        <div className={`docker-pill ${dockerOk ? "ok" : ""}`}>
          <span className="dot" />
          Docker {dockerOk ? "conectado" : "indisponível"}
        </div>

        <div className="panel">
          <h2>Instâncias</h2>
          <div className="instance-list">
            {instances.length === 0 && (
              <div className="empty">Nenhuma MiniStack encontrada. Suba um container ou adicione um endpoint.</div>
            )}
            {instances.map((inst) => (
              <button
                key={inst.id}
                type="button"
                className={`instance-card ${selectedId === inst.id ? "active" : ""}`}
                onClick={() => setSelectedId(inst.id)}
              >
                <div className="title-row">
                  <span className="title">{inst.name}</span>
                  <StatusBadge status={inst.health?.ok ? "running" : inst.status} />
                </div>
                <div className="meta mono">{inst.endpoint || "sem endpoint"}</div>
                <div className="meta">
                  <span className="source-tag">{inst.source}</span>
                  {inst.image ? ` · ${inst.image}` : ""}
                </div>
              </button>
            ))}
          </div>
          <div style={{ marginTop: "0.75rem" }}>
            <button type="button" className="btn" style={{ width: "100%" }} onClick={() => void refreshList()}>
              Atualizar
            </button>
          </div>
        </div>

        <div className="panel">
          <h2>Registrar endpoint</h2>
          <form onSubmit={(e) => void onAdd(e)}>
            <div className="form-row">
              <input
                placeholder="Nome (opcional)"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </div>
            <div className="form-row">
              <input
                required
                placeholder="http://host:4566"
                value={form.endpoint}
                onChange={(e) => setForm((f) => ({ ...f, endpoint: e.target.value }))}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>
              Adicionar
            </button>
          </form>
        </div>
      </aside>

      <main className="main">
        {error && <div className="error-banner">{error}</div>}

        {!selected && (
          <div className="empty-state">
            <div>
              <h2>Bem-vindo ao Ministack UI</h2>
              <p>
                Descobre containers Docker MiniStack, coleta recursos AWS emulados
                e controla start/stop/reset.
              </p>
            </div>
          </div>
        )}

        {selected && (
          <>
            <div className="main-header">
              <div>
                <h2>{selected.name}</h2>
                <p className="subtitle mono">
                  {selected.endpoint || "—"} · {selected.region || "us-east-1"}
                  {loading ? (
                    <>
                      {" "}
                      <span className="spinner" />
                    </>
                  ) : null}
                </p>
              </div>
              <div className="actions">
                {selected.containerId && (
                  <>
                    <button type="button" className="btn btn-good" onClick={() => void onDocker("start")}>
                      Start
                    </button>
                    <button type="button" className="btn btn-warn" onClick={() => void onDocker("stop")}>
                      Stop
                    </button>
                    <button type="button" className="btn" onClick={() => void onDocker("restart")}>
                      Restart
                    </button>
                  </>
                )}
                <button type="button" className="btn btn-danger" onClick={() => void onReset(false)}>
                  Reset state
                </button>
                <button type="button" className="btn" onClick={() => void onReset(true)}>
                  Reset + init
                </button>
                {selected.source === "manual" && (
                  <button type="button" className="btn btn-danger" onClick={() => void onRemove()}>
                    Remover
                  </button>
                )}
              </div>
            </div>

            <div className="stats-grid">
              <div className="stat-card">
                <div className="label">Status</div>
                <div className="value" style={{ fontSize: "1rem", marginTop: "0.5rem" }}>
                  <StatusBadge status={detail?.health?.ok ? "running" : selected.status} />
                </div>
              </div>
              <div className="stat-card">
                <div className="label">CPU</div>
                <div className="value">{detail?.stats ? `${detail.stats.cpuPercent}%` : "—"}</div>
              </div>
              <div className="stat-card">
                <div className="label">Memória</div>
                <div className="value">
                  {detail?.stats
                    ? `${detail.stats.memoryUsageMb} / ${detail.stats.memoryLimitMb} MB`
                    : "—"}
                </div>
              </div>
              <div className="stat-card">
                <div className="label">Account</div>
                <div className="value" style={{ fontSize: "1rem" }}>
                  {resources?.callerIdentity?.account || selected.accountId || "—"}
                </div>
              </div>
              <div className="stat-card">
                <div className="label">Edição</div>
                <div className="value" style={{ fontSize: "1rem" }}>
                  {detail?.health?.edition || detail?.health?.version || "—"}
                </div>
              </div>
            </div>

            <div className="tabs">
              {(
                [
                  ["overview", "Overview"],
                  ["resources", "Recursos AWS"],
                  ["logs", "Logs Docker"],
                  ["internal", "Internal API"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`tab ${tab === id ? "active" : ""}`}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "overview" && (
              <div className="content-grid">
                <div className="panel">
                  <h3>Container / endpoint</h3>
                  <dl className="kv">
                    <dt>ID</dt>
                    <dd className="mono">{selected.id}</dd>
                    <dt>Container</dt>
                    <dd className="mono">{selected.containerName || selected.containerId || "—"}</dd>
                    <dt>Image</dt>
                    <dd className="mono">{selected.image || detail?.inspect?.image || "—"}</dd>
                    <dt>Endpoint</dt>
                    <dd className="mono">{selected.endpoint || "—"}</dd>
                    <dt>Ports</dt>
                    <dd className="mono">
                      {selected.ports?.length
                        ? selected.ports.map((p) => `${p.host}→${p.container}/${p.protocol}`).join(", ")
                        : "—"}
                    </dd>
                    <dt>Health</dt>
                    <dd>
                      {detail?.health?.ok
                        ? `ok @ ${detail.health.checkedAt}`
                        : detail?.health?.error || "n/a"}
                    </dd>
                    <dt>Started</dt>
                    <dd className="mono">{detail?.inspect?.state?.StartedAt || "—"}</dd>
                  </dl>
                </div>

                <div className="panel">
                  <h3>Serviços MiniStack</h3>
                  {!healthServices && (
                    <div className="empty">
                      Health detalhado indisponível. Confira se o endpoint responde em /_ministack/health
                    </div>
                  )}
                  {healthServices && (
                    <div className="services-grid">
                      {Object.entries(healthServices).map(([name, value]) => {
                        const st = serviceStatus(value);
                        return (
                          <div key={name} className="service-chip">
                            <strong>{name}</strong>
                            <span style={{ color: st.includes("running") || st === "available" || st === "ok" ? "var(--good)" : "var(--text-muted)" }}>
                              {st}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {detail?.inspect?.env && detail.inspect.env.length > 0 && (
                  <div className="panel">
                    <h3>Env (filtrado)</h3>
                    <ul style={{ margin: 0, paddingLeft: "1.1rem", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                      {detail.inspect.env.map((line) => (
                        <li key={line} className="mono">
                          {line}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {tab === "resources" && selectedResource && selectedId && (
              <ResourceManager
                instanceId={selectedId}
                resource={selectedResource}
                onBack={() => {
                  setSelectedResource(null);
                  void loadResources(selectedId);
                }}
                onChanged={() => {
                  setSelectedResource(null);
                  void loadResources(selectedId);
                }}
                onToast={showToast}
              />
            )}

            {tab === "resources" && !selectedResource && (
              <div className="resource-grid">
                {!resources && <div className="empty">Carregando recursos…</div>}
                {resources && (
                  <>
                    <p className="resource-hint">
                      Clique em um recurso para gerenciar (listar, criar, editar, apagar).
                    </p>
                    <ResourceCard
                      title="S3 Buckets"
                      count={resources.s3Buckets.length}
                      error={resources.errors.s3}
                      createLabel="Novo bucket"
                      createPlaceholder="nome-do-bucket"
                      onCreate={async (name) => {
                        if (!selectedId) return;
                        await manageResource(selectedId, {
                          service: "s3",
                          action: "createBucket",
                          params: { bucket: name },
                        });
                        showToast(`Bucket ${name} criado`);
                        await loadResources(selectedId);
                      }}
                      items={resources.s3Buckets.map((b) => ({
                        primary: b.name,
                        secondary: b.creationDate,
                        onClick: () =>
                          setSelectedResource({
                            kind: "s3",
                            name: b.name,
                            meta: { bucket: b.name },
                          }),
                      }))}
                    />
                    <ResourceCard
                      title="SQS Queues"
                      count={resources.sqsQueues.length}
                      error={resources.errors.sqs}
                      createLabel="Nova fila"
                      createPlaceholder="nome-da-fila"
                      onCreate={async (name) => {
                        if (!selectedId) return;
                        await manageResource(selectedId, {
                          service: "sqs",
                          action: "createQueue",
                          params: { name },
                        });
                        showToast(`Fila ${name} criada`);
                        await loadResources(selectedId);
                      }}
                      items={resources.sqsQueues.map((q) => ({
                        primary: q.name,
                        secondary: q.url,
                        onClick: () =>
                          setSelectedResource({
                            kind: "sqs",
                            name: q.name,
                            meta: { url: q.url },
                          }),
                      }))}
                    />
                    <ResourceCard
                      title="DynamoDB"
                      count={resources.dynamoTables.length}
                      error={resources.errors.dynamodb}
                      createLabel="Nova tabela"
                      createPlaceholder="NomeTabela"
                      onCreate={async (name) => {
                        if (!selectedId) return;
                        await manageResource(selectedId, {
                          service: "dynamodb",
                          action: "createTable",
                          params: { tableName: name, hashKey: "id", hashType: "S" },
                        });
                        showToast(`Tabela ${name} criada (PK id:S)`);
                        await loadResources(selectedId);
                      }}
                      items={resources.dynamoTables.map((t) => ({
                        primary: t.name,
                        onClick: () =>
                          setSelectedResource({
                            kind: "dynamodb",
                            name: t.name,
                            meta: { tableName: t.name },
                          }),
                      }))}
                    />
                    <ResourceCard
                      title="Lambda"
                      count={resources.lambdaFunctions.length}
                      error={resources.errors.lambda}
                      items={resources.lambdaFunctions.map((f) => ({
                        primary: f.name,
                        secondary: [f.runtime, f.memorySize ? `${f.memorySize}MB` : null]
                          .filter(Boolean)
                          .join(" · "),
                        onClick: () =>
                          setSelectedResource({
                            kind: "lambda",
                            name: f.name,
                            meta: { functionName: f.name },
                          }),
                      }))}
                    />
                    <ResourceCard
                      title="SNS Topics"
                      count={resources.snsTopics.length}
                      error={resources.errors.sns}
                      createLabel="Novo tópico"
                      createPlaceholder="nome-topico"
                      onCreate={async (name) => {
                        if (!selectedId) return;
                        await manageResource(selectedId, {
                          service: "sns",
                          action: "createTopic",
                          params: { name },
                        });
                        showToast(`Tópico ${name} criado`);
                        await loadResources(selectedId);
                      }}
                      items={resources.snsTopics.map((t) => ({
                        primary: t.name,
                        secondary: t.arn,
                        onClick: () =>
                          setSelectedResource({
                            kind: "sns",
                            name: t.name,
                            meta: { arn: t.arn },
                          }),
                      }))}
                    />
                    <ResourceCard
                      title="SSM Parameters"
                      count={resources.ssmParameters.length}
                      error={resources.errors.ssm}
                      createLabel="Novo parameter"
                      createPlaceholder="/app/config"
                      onCreate={async (name) => {
                        if (!selectedId) return;
                        await manageResource(selectedId, {
                          service: "ssm",
                          action: "putParameter",
                          params: { name, value: "value", type: "String", overwrite: true },
                        });
                        showToast(`Parameter ${name} criado`);
                        await loadResources(selectedId);
                      }}
                      items={resources.ssmParameters.map((p) => ({
                        primary: p.name,
                        secondary: p.type,
                        onClick: () =>
                          setSelectedResource({
                            kind: "ssm",
                            name: p.name,
                            meta: { name: p.name },
                          }),
                      }))}
                    />
                    <ResourceCard
                      title="Secrets Manager"
                      count={resources.secrets.length}
                      error={resources.errors.secrets}
                      createLabel="Novo secret"
                      createPlaceholder="app/secret"
                      onCreate={async (name) => {
                        if (!selectedId) return;
                        await manageResource(selectedId, {
                          service: "secrets",
                          action: "create",
                          params: { name, secretString: "{}" },
                        });
                        showToast(`Secret ${name} criado`);
                        await loadResources(selectedId);
                      }}
                      items={resources.secrets.map((s) => ({
                        primary: s.name,
                        secondary: s.arn,
                        onClick: () =>
                          setSelectedResource({
                            kind: "secrets",
                            name: s.name,
                            meta: { name: s.name, arn: s.arn || "" },
                          }),
                      }))}
                    />
                    <ResourceCard
                      title="CloudWatch Logs"
                      count={resources.logGroups.length}
                      error={resources.errors.logs}
                      items={resources.logGroups.map((g) => ({
                        primary: g.name,
                        secondary:
                          g.storedBytes != null ? `${g.storedBytes} bytes` : undefined,
                        onClick: () =>
                          setSelectedResource({
                            kind: "logs",
                            name: g.name,
                            meta: { name: g.name },
                          }),
                      }))}
                    />
                    <ResourceCard
                      title="EventBridge"
                      count={resources.eventBuses.length}
                      error={resources.errors.eventbridge}
                      items={resources.eventBuses.map((b) => ({
                        primary: b.name,
                        secondary: b.arn,
                        onClick: () =>
                          setSelectedResource({
                            kind: "eventbridge",
                            name: b.name,
                            meta: { name: b.name },
                          }),
                      }))}
                    />
                    <div className="resource-card">
                      <header>
                        <h3>Caller Identity</h3>
                      </header>
                      <div style={{ padding: "0.9rem" }}>
                        {resources.callerIdentity ? (
                          <dl className="kv">
                            <dt>Account</dt>
                            <dd className="mono">{resources.callerIdentity.account}</dd>
                            <dt>ARN</dt>
                            <dd className="mono">{resources.callerIdentity.arn}</dd>
                            <dt>UserId</dt>
                            <dd className="mono">{resources.callerIdentity.userId}</dd>
                          </dl>
                        ) : (
                          <div className="empty">{resources.errors.sts || "—"}</div>
                        )}
                        <div className="item-meta" style={{ marginTop: "0.75rem" }}>
                          Coletado em {resources.collectedAt}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {tab === "logs" && (
              <div>
                {!selected.containerId && (
                  <div className="empty">Esta instância não está ligada a um container Docker local.</div>
                )}
                {selected.containerId && (
                  <>
                    <div className="actions" style={{ marginBottom: "0.75rem" }}>
                      <button type="button" className="btn" onClick={() => void loadLogs(selected.id)}>
                        Recarregar logs
                      </button>
                    </div>
                    <pre className="logs mono">{logs || "…"}</pre>
                  </>
                )}
              </div>
            )}

            {tab === "internal" && (
              <div className="panel">
                <h3>/_ministack/sqs/messages</h3>
                <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                  Inspeção via API interna da MiniStack (útil em testes).
                </p>
                <pre className="logs mono">
                  {internalData ? JSON.stringify(internalData, null, 2) : "…"}
                </pre>
              </div>
            )}
          </>
        )}
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function ResourceCard({
  title,
  count,
  items,
  error,
  createLabel,
  createPlaceholder,
  onCreate,
}: {
  title: string;
  count: number;
  items: {
    primary: string;
    secondary?: string;
    onClick?: () => void;
  }[];
  error?: string;
  createLabel?: string;
  createPlaceholder?: string;
  onCreate?: (name: string) => Promise<void>;
}) {
  const [createName, setCreateName] = useState("");
  const [creating, setCreating] = useState(false);

  return (
    <div className="resource-card">
      <header>
        <h3>{title}</h3>
        <span className="count">{error ? "err" : count}</span>
      </header>
      {error && <div className="empty" style={{ color: "var(--bad)" }}>{error}</div>}
      {!error && items.length === 0 && <div className="empty">Vazio — clique em um item quando houver, ou crie abaixo</div>}
      {!error && items.length > 0 && (
        <ul>
          {items.map((item) => (
            <li key={item.primary + (item.secondary ?? "")}>
              {item.onClick ? (
                <button
                  type="button"
                  className="resource-item-btn"
                  onClick={item.onClick}
                >
                  <div className="mono">{item.primary}</div>
                  {item.secondary && (
                    <div className="item-meta mono">{item.secondary}</div>
                  )}
                  <span className="resource-item-hint">Gerenciar →</span>
                </button>
              ) : (
                <>
                  <div className="mono">{item.primary}</div>
                  {item.secondary && (
                    <div className="item-meta mono">{item.secondary}</div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {onCreate && !error && (
        <div className="resource-create">
          <input
            placeholder={createPlaceholder || "nome"}
            value={createName}
            onChange={(e) => setCreateName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && createName.trim()) {
                e.preventDefault();
                void (async () => {
                  setCreating(true);
                  try {
                    await onCreate(createName.trim());
                    setCreateName("");
                  } catch (err) {
                    alert(err instanceof Error ? err.message : String(err));
                  } finally {
                    setCreating(false);
                  }
                })();
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={!createName.trim() || creating}
            onClick={() => {
              void (async () => {
                setCreating(true);
                try {
                  await onCreate(createName.trim());
                  setCreateName("");
                } catch (err) {
                  alert(err instanceof Error ? err.message : String(err));
                } finally {
                  setCreating(false);
                }
              })();
            }}
          >
            {createLabel || "Criar"}
          </button>
        </div>
      )}
    </div>
  );
}
