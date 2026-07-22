import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { manageResource, type ManageService } from "./api";

export type ResourceKind =
  | "s3"
  | "sqs"
  | "dynamodb"
  | "lambda"
  | "sns"
  | "ssm"
  | "secrets"
  | "logs"
  | "eventbridge";

export interface SelectedResource {
  kind: ResourceKind;
  /** Display name */
  name: string;
  /** Extra identifiers (bucket, queueUrl, arn, etc.) */
  meta: Record<string, string>;
}

interface Props {
  instanceId: string;
  resource: SelectedResource;
  onBack: () => void;
  onChanged: () => void;
  onToast: (msg: string) => void;
}

const TITLES: Record<ResourceKind, string> = {
  s3: "S3 Bucket",
  sqs: "SQS Queue",
  dynamodb: "DynamoDB Table",
  lambda: "Lambda Function",
  sns: "SNS Topic",
  ssm: "SSM Parameter",
  secrets: "Secret",
  logs: "CloudWatch Log Group",
  eventbridge: "EventBridge Bus",
};

export default function ResourceManager({
  instanceId,
  resource,
  onBack,
  onChanged,
  onToast,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<unknown>(null);

  const call = useCallback(
    async (
      service: ManageService,
      action: string,
      params?: Record<string, unknown>,
    ) => {
      setLoading(true);
      setError(null);
      try {
        const res = await manageResource(instanceId, { service, action, params });
        if (!res.ok) throw new Error(res.error || "Falha na operação");
        setData(res.result);
        return res.result;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setError(msg);
        throw e;
      } finally {
        setLoading(false);
      }
    },
    [instanceId],
  );

  return (
    <div className="mgr">
      <div className="mgr-header">
        <button type="button" className="btn" onClick={onBack}>
          ← Recursos
        </button>
        <div className="mgr-title-block">
          <div className="mgr-kind">{TITLES[resource.kind]}</div>
          <h3 className="mono">{resource.name}</h3>
        </div>
        {loading && <span className="spinner" />}
      </div>

      {error && <div className="error-banner">{error}</div>}

      {resource.kind === "s3" && (
        <S3Panel
          resource={resource}
          call={call}
          data={data}
          setData={setData}
          onToast={onToast}
          onChanged={onChanged}
          setError={setError}
        />
      )}
      {resource.kind === "sqs" && (
        <SqsPanel
          resource={resource}
          call={call}
          data={data}
          setData={setData}
          onToast={onToast}
          onChanged={onChanged}
          setError={setError}
        />
      )}
      {resource.kind === "dynamodb" && (
        <DynamoPanel
          resource={resource}
          call={call}
          data={data}
          setData={setData}
          onToast={onToast}
          onChanged={onChanged}
          setError={setError}
        />
      )}
      {resource.kind === "lambda" && (
        <LambdaPanel
          resource={resource}
          call={call}
          data={data}
          setData={setData}
          onToast={onToast}
          onChanged={onChanged}
          setError={setError}
        />
      )}
      {resource.kind === "sns" && (
        <SnsPanel
          resource={resource}
          call={call}
          data={data}
          setData={setData}
          onToast={onToast}
          onChanged={onChanged}
          setError={setError}
        />
      )}
      {resource.kind === "ssm" && (
        <SsmPanel
          resource={resource}
          call={call}
          data={data}
          setData={setData}
          onToast={onToast}
          onChanged={onChanged}
          setError={setError}
        />
      )}
      {resource.kind === "secrets" && (
        <SecretsPanel
          resource={resource}
          call={call}
          data={data}
          setData={setData}
          onToast={onToast}
          onChanged={onChanged}
          setError={setError}
        />
      )}
      {resource.kind === "logs" && (
        <LogsPanel
          resource={resource}
          call={call}
          data={data}
          setData={setData}
          onToast={onToast}
          onChanged={onChanged}
          setError={setError}
        />
      )}
      {resource.kind === "eventbridge" && (
        <EventBridgePanel
          resource={resource}
          call={call}
          data={data}
          setData={setData}
          onToast={onToast}
          onChanged={onChanged}
          setError={setError}
        />
      )}
    </div>
  );
}

type CallFn = (
  service: ManageService,
  action: string,
  params?: Record<string, unknown>,
) => Promise<unknown>;

interface PanelProps {
  resource: SelectedResource;
  call: CallFn;
  data: unknown;
  setData: (d: unknown) => void;
  onToast: (m: string) => void;
  onChanged: () => void;
  setError: (e: string | null) => void;
}

function JsonBlock({ value }: { value: unknown }) {
  return (
    <pre className="logs mono mgr-json">
      {value == null ? "—" : JSON.stringify(value, null, 2)}
    </pre>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="form-row">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

/* ─── S3 ─────────────────────────────────────────────────────────────── */

function S3Panel({ resource, call, data, onToast, onChanged }: PanelProps) {
  const bucket = resource.meta.bucket || resource.name;
  const [prefix, setPrefix] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [objectBody, setObjectBody] = useState<unknown>(null);
  const [newKey, setNewKey] = useState("");
  const [newBody, setNewBody] = useState("");
  const [contentType, setContentType] = useState("text/plain");

  const refresh = useCallback(async () => {
    await call("s3", "listObjects", { bucket, prefix: prefix || undefined });
    setSelectedKey(null);
    setObjectBody(null);
  }, [call, bucket, prefix]);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);

  const objects =
    (data as { objects?: { key?: string; size?: number; lastModified?: string }[] })
      ?.objects ?? [];

  async function openObject(key: string) {
    setSelectedKey(key);
    try {
      const res = await call("s3", "getObject", { bucket, key });
      setObjectBody(res);
    } catch {
      setObjectBody(null);
    }
  }

  return (
    <div className="mgr-layout">
      <div className="panel mgr-side">
        <h3>Objetos</h3>
        <div className="mgr-toolbar">
          <input
            placeholder="prefixo…"
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
          />
          <button type="button" className="btn" onClick={() => void refresh()}>
            Listar
          </button>
        </div>
        <ul className="mgr-list">
          {objects.length === 0 && <li className="empty">Nenhum objeto</li>}
          {objects.map((o) => (
            <li key={o.key}>
              <button
                type="button"
                className={`mgr-list-item ${selectedKey === o.key ? "active" : ""}`}
                onClick={() => void openObject(o.key || "")}
              >
                <div className="mono">{o.key}</div>
                <div className="item-meta">
                  {o.size != null ? `${o.size} B` : ""}{" "}
                  {o.lastModified ? `· ${o.lastModified}` : ""}
                </div>
              </button>
            </li>
          ))}
        </ul>
        <div className="mgr-actions-row">
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              if (!confirm(`Apagar bucket vazio "${bucket}"?`)) return;
              void call("s3", "deleteBucket", { bucket })
                .then(() => {
                  onToast("Bucket removido");
                  onChanged();
                })
                .catch(() => undefined);
            }}
          >
            Delete bucket
          </button>
        </div>
      </div>

      <div className="panel mgr-main">
        <h3>{selectedKey ? `Objeto: ${selectedKey}` : "Upload / conteúdo"}</h3>
        {selectedKey && objectBody != null && (
          <>
            <JsonBlock value={objectBody} />
            <div className="mgr-actions-row">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  if (!confirm(`Apagar objeto ${selectedKey}?`)) return;
                  void call("s3", "deleteObject", { bucket, key: selectedKey })
                    .then(() => {
                      onToast("Objeto apagado");
                      return refresh();
                    })
                    .catch(() => undefined);
                }}
              >
                Delete object
              </button>
            </div>
          </>
        )}
        <div className="mgr-form">
          <Field label="Key">
            <input value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="path/file.txt" />
          </Field>
          <Field label="Content-Type">
            <input value={contentType} onChange={(e) => setContentType(e.target.value)} />
          </Field>
          <Field label="Body">
            <textarea
              className="mgr-textarea mono"
              rows={8}
              value={newBody}
              onChange={(e) => setNewBody(e.target.value)}
              placeholder="conteúdo do objeto"
            />
          </Field>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!newKey}
            onClick={() => {
              void call("s3", "putObject", {
                bucket,
                key: newKey,
                body: newBody,
                contentType,
              })
                .then(() => {
                  onToast("Objeto salvo");
                  setNewKey("");
                  setNewBody("");
                  return refresh();
                })
                .catch(() => undefined);
            }}
          >
            Put object
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── SQS ────────────────────────────────────────────────────────────── */

function SqsPanel({ resource, call, onToast, onChanged }: PanelProps) {
  const queueUrl = resource.meta.url || resource.name;
  const [body, setBody] = useState('{"hello":"world"}');
  const [attrs, setAttrs] = useState<unknown>(null);
  const [messages, setMessages] = useState<
    { messageId?: string; receiptHandle?: string; body?: string; attributes?: unknown }[]
  >([]);

  const refreshAttrs = useCallback(async () => {
    const res = (await call("sqs", "getAttributes", { queueUrl })) as {
      attributes?: Record<string, string>;
    };
    setAttrs(res?.attributes ?? res);
  }, [call, queueUrl]);

  useEffect(() => {
    void refreshAttrs().catch(() => undefined);
  }, [refreshAttrs]);

  async function receive() {
    const res = (await call("sqs", "receiveMessages", {
      queueUrl,
      maxMessages: 10,
      waitTimeSeconds: 1,
    })) as { messages?: typeof messages };
    setMessages(res?.messages ?? []);
  }

  return (
    <div className="mgr-layout">
      <div className="panel mgr-side">
        <h3>Atributos</h3>
        <div className="mgr-actions-row">
          <button type="button" className="btn" onClick={() => void refreshAttrs()}>
            Atualizar
          </button>
          <button
            type="button"
            className="btn btn-warn"
            onClick={() => {
              if (!confirm("Purge de todas as mensagens?")) return;
              void call("sqs", "purgeQueue", { queueUrl })
                .then(() => {
                  onToast("Queue purged");
                  setMessages([]);
                  return refreshAttrs();
                })
                .catch(() => undefined);
            }}
          >
            Purge
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              if (!confirm("Apagar esta fila?")) return;
              void call("sqs", "deleteQueue", { queueUrl })
                .then(() => {
                  onToast("Fila removida");
                  onChanged();
                })
                .catch(() => undefined);
            }}
          >
            Delete queue
          </button>
        </div>
        <JsonBlock value={attrs} />
        <p className="item-meta mono" style={{ padding: "0 0.25rem" }}>
          {queueUrl}
        </p>
      </div>

      <div className="panel mgr-main">
        <h3>Mensagens</h3>
        <div className="mgr-form">
          <Field label="Body">
            <textarea
              className="mgr-textarea mono"
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <div className="mgr-actions-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                void call("sqs", "sendMessage", { queueUrl, body })
                  .then(() => {
                    onToast("Mensagem enviada");
                    return refreshAttrs();
                  })
                  .catch(() => undefined);
              }}
            >
              Send
            </button>
            <button type="button" className="btn" onClick={() => void receive().catch(() => undefined)}>
              Receive
            </button>
          </div>
        </div>
        <ul className="mgr-list">
          {messages.length === 0 && <li className="empty">Nenhuma mensagem recebida</li>}
          {messages.map((m) => (
            <li key={m.messageId || m.receiptHandle} className="mgr-msg">
              <div className="mono item-meta">{m.messageId}</div>
              <pre className="mgr-inline-pre mono">{m.body}</pre>
              <button
                type="button"
                className="btn btn-danger"
                disabled={!m.receiptHandle}
                onClick={() => {
                  void call("sqs", "deleteMessage", {
                    queueUrl,
                    receiptHandle: m.receiptHandle,
                  })
                    .then(() => {
                      onToast("Mensagem apagada");
                      setMessages((prev) =>
                        prev.filter((x) => x.receiptHandle !== m.receiptHandle),
                      );
                      return refreshAttrs();
                    })
                    .catch(() => undefined);
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ─── DynamoDB ───────────────────────────────────────────────────────── */

function DynamoPanel({ resource, call, data, setData, onToast, onChanged }: PanelProps) {
  const tableName = resource.meta.tableName || resource.name;
  const [desc, setDesc] = useState<unknown>(null);
  const [itemJson, setItemJson] = useState('{\n  "id": "1",\n  "name": "demo"\n}');
  const [keyJson, setKeyJson] = useState('{\n  "id": "1"\n}');

  const refresh = useCallback(async () => {
    const d = await call("dynamodb", "describeTable", { tableName });
    setDesc(d);
    const scan = await call("dynamodb", "scan", { tableName, limit: 50 });
    setData(scan);
  }, [call, tableName, setData]);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);

  const items =
    (data as { items?: Record<string, unknown>[]; count?: number })?.items ?? [];

  return (
    <div className="mgr-layout">
      <div className="panel mgr-side">
        <h3>Tabela</h3>
        <div className="mgr-actions-row">
          <button type="button" className="btn" onClick={() => void refresh()}>
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              if (!confirm(`Apagar tabela ${tableName}?`)) return;
              void call("dynamodb", "deleteTable", { tableName })
                .then(() => {
                  onToast("Tabela removida");
                  onChanged();
                })
                .catch(() => undefined);
            }}
          >
            Delete table
          </button>
        </div>
        <JsonBlock value={desc} />
      </div>

      <div className="panel mgr-main">
        <h3>Items ({items.length})</h3>
        <JsonBlock value={items} />
        <div className="mgr-form">
          <Field label="Put item (JSON plano → AttributeValue)">
            <textarea
              className="mgr-textarea mono"
              rows={6}
              value={itemJson}
              onChange={(e) => setItemJson(e.target.value)}
            />
          </Field>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              try {
                const item = JSON.parse(itemJson) as Record<string, unknown>;
                void call("dynamodb", "putItem", {
                  tableName,
                  item,
                  plainJson: true,
                })
                  .then(() => {
                    onToast("Item gravado");
                    return refresh();
                  })
                  .catch(() => undefined);
              } catch (e) {
                onToast(e instanceof Error ? e.message : "JSON inválido");
              }
            }}
          >
            Put item
          </button>
          <Field label="Delete item — key (JSON plano)">
            <textarea
              className="mgr-textarea mono"
              rows={3}
              value={keyJson}
              onChange={(e) => setKeyJson(e.target.value)}
            />
          </Field>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              try {
                const key = JSON.parse(keyJson) as Record<string, unknown>;
                void call("dynamodb", "deleteItem", {
                  tableName,
                  key,
                  plainJson: true,
                })
                  .then(() => {
                    onToast("Item apagado");
                    return refresh();
                  })
                  .catch(() => undefined);
              } catch (e) {
                onToast(e instanceof Error ? e.message : "JSON inválido");
              }
            }}
          >
            Delete item
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Lambda ─────────────────────────────────────────────────────────── */

function LambdaPanel({ resource, call, data, setData, onToast, onChanged }: PanelProps) {
  const functionName = resource.meta.functionName || resource.name;
  const [payload, setPayload] = useState("{}");
  const [invokeResult, setInvokeResult] = useState<unknown>(null);

  useEffect(() => {
    void call("lambda", "getFunction", { functionName })
      .then(setData)
      .catch(() => undefined);
  }, [call, functionName, setData]);

  return (
    <div className="mgr-layout">
      <div className="panel mgr-side">
        <h3>Configuração</h3>
        <div className="mgr-actions-row">
          <button
            type="button"
            className="btn"
            onClick={() =>
              void call("lambda", "getFunction", { functionName })
                .then(setData)
                .catch(() => undefined)
            }
          >
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              if (!confirm(`Apagar function ${functionName}?`)) return;
              void call("lambda", "deleteFunction", { functionName })
                .then(() => {
                  onToast("Function removida");
                  onChanged();
                })
                .catch(() => undefined);
            }}
          >
            Delete
          </button>
        </div>
        <JsonBlock value={data} />
      </div>
      <div className="panel mgr-main">
        <h3>Invoke</h3>
        <Field label="Payload JSON">
          <textarea
            className="mgr-textarea mono"
            rows={6}
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
          />
        </Field>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            try {
              const parsed = JSON.parse(payload) as unknown;
              void call("lambda", "invoke", {
                functionName,
                payload: parsed,
              })
                .then((r) => {
                  setInvokeResult(r);
                  onToast("Invoke ok");
                })
                .catch(() => undefined);
            } catch (e) {
              onToast(e instanceof Error ? e.message : "JSON inválido");
            }
          }}
        >
          Invoke
        </button>
        <h3 style={{ marginTop: "1rem" }}>Resultado</h3>
        <JsonBlock value={invokeResult} />
      </div>
    </div>
  );
}

/* ─── SNS ────────────────────────────────────────────────────────────── */

function SnsPanel({ resource, call, data, setData, onToast, onChanged }: PanelProps) {
  const topicArn = resource.meta.arn || resource.name;
  const [message, setMessage] = useState("hello from ministack-ui");
  const [subject, setSubject] = useState("");

  const refresh = useCallback(async () => {
    const res = await call("sns", "listSubscriptions", { topicArn });
    setData(res);
  }, [call, topicArn, setData]);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);

  return (
    <div className="mgr-layout">
      <div className="panel mgr-side">
        <h3>Subscriptions</h3>
        <div className="mgr-actions-row">
          <button type="button" className="btn" onClick={() => void refresh()}>
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              if (!confirm("Apagar tópico?")) return;
              void call("sns", "deleteTopic", { topicArn })
                .then(() => {
                  onToast("Tópico removido");
                  onChanged();
                })
                .catch(() => undefined);
            }}
          >
            Delete topic
          </button>
        </div>
        <JsonBlock value={data} />
        <p className="item-meta mono">{topicArn}</p>
      </div>
      <div className="panel mgr-main">
        <h3>Publish</h3>
        <Field label="Subject (opcional)">
          <input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
        <Field label="Message">
          <textarea
            className="mgr-textarea mono"
            rows={6}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </Field>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            void call("sns", "publish", {
              topicArn,
              message,
              subject: subject || undefined,
            })
              .then((r) => {
                onToast(`Published ${(r as { messageId?: string })?.messageId || "ok"}`);
              })
              .catch(() => undefined);
          }}
        >
          Publish
        </button>
      </div>
    </div>
  );
}

/* ─── SSM ────────────────────────────────────────────────────────────── */

function SsmPanel({ resource, call, data, setData, onToast, onChanged }: PanelProps) {
  const name = resource.meta.name || resource.name;
  const [value, setValue] = useState("");
  const [type, setType] = useState("String");

  const refresh = useCallback(async () => {
    const res = (await call("ssm", "getParameter", { name })) as {
      value?: string;
      type?: string;
    };
    setData(res);
    if (res?.value != null) setValue(res.value);
    if (res?.type) setType(res.type);
  }, [call, name, setData]);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);

  return (
    <div className="panel">
      <h3>Parameter</h3>
      <div className="mgr-actions-row">
        <button type="button" className="btn" onClick={() => void refresh()}>
          Refresh
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => {
            if (!confirm(`Apagar parameter ${name}?`)) return;
            void call("ssm", "deleteParameter", { name })
              .then(() => {
                onToast("Parameter removido");
                onChanged();
              })
              .catch(() => undefined);
          }}
        >
          Delete
        </button>
      </div>
      <JsonBlock value={data} />
      <div className="mgr-form">
        <Field label="Type">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="String">String</option>
            <option value="StringList">StringList</option>
            <option value="SecureString">SecureString</option>
          </select>
        </Field>
        <Field label="Value">
          <textarea
            className="mgr-textarea mono"
            rows={5}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            void call("ssm", "putParameter", {
              name,
              value,
              type,
              overwrite: true,
            })
              .then(() => {
                onToast("Parameter atualizado");
                return refresh();
              })
              .catch(() => undefined);
          }}
        >
          Put parameter
        </button>
      </div>
    </div>
  );
}

/* ─── Secrets ────────────────────────────────────────────────────────── */

function SecretsPanel({ resource, call, data, setData, onToast, onChanged }: PanelProps) {
  const secretId = resource.meta.name || resource.meta.arn || resource.name;
  const [secretString, setSecretString] = useState("");

  const refresh = useCallback(async () => {
    const desc = await call("secrets", "describe", { secretId });
    const val = (await call("secrets", "getValue", { secretId })) as {
      secretString?: string;
    };
    setData({ describe: desc, value: val });
    if (val?.secretString != null) setSecretString(val.secretString);
  }, [call, secretId, setData]);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);

  return (
    <div className="panel">
      <h3>Secret</h3>
      <div className="mgr-actions-row">
        <button type="button" className="btn" onClick={() => void refresh()}>
          Refresh
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => {
            if (!confirm(`Apagar secret ${secretId}?`)) return;
            void call("secrets", "delete", { secretId, force: true })
              .then(() => {
                onToast("Secret removido");
                onChanged();
              })
              .catch(() => undefined);
          }}
        >
          Delete
        </button>
      </div>
      <JsonBlock value={data} />
      <div className="mgr-form">
        <Field label="SecretString">
          <textarea
            className="mgr-textarea mono"
            rows={6}
            value={secretString}
            onChange={(e) => setSecretString(e.target.value)}
          />
        </Field>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            void call("secrets", "putValue", { secretId, secretString })
              .then(() => {
                onToast("Secret atualizado");
                return refresh();
              })
              .catch(() => undefined);
          }}
        >
          Put secret value
        </button>
      </div>
    </div>
  );
}

/* ─── CloudWatch Logs ────────────────────────────────────────────────── */

function LogsPanel({ resource, call, data, setData, onToast, onChanged }: PanelProps) {
  const logGroupName = resource.meta.name || resource.name;
  const [stream, setStream] = useState<string | null>(null);
  const [events, setEvents] = useState<unknown>(null);

  const refreshStreams = useCallback(async () => {
    const res = await call("logs", "describeStreams", { logGroupName });
    setData(res);
  }, [call, logGroupName, setData]);

  useEffect(() => {
    void refreshStreams().catch(() => undefined);
  }, [refreshStreams]);

  const streams =
    (data as { streams?: { name?: string; lastEventTimestamp?: number; storedBytes?: number }[] })
      ?.streams ?? [];

  async function openStream(name: string) {
    setStream(name);
    const res = await call("logs", "getEvents", {
      logGroupName,
      logStreamName: name,
      limit: 100,
    });
    setEvents(res);
  }

  return (
    <div className="mgr-layout">
      <div className="panel mgr-side">
        <h3>Streams</h3>
        <div className="mgr-actions-row">
          <button type="button" className="btn" onClick={() => void refreshStreams()}>
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              if (!confirm(`Apagar log group ${logGroupName}?`)) return;
              void call("logs", "deleteLogGroup", { logGroupName })
                .then(() => {
                  onToast("Log group removido");
                  onChanged();
                })
                .catch(() => undefined);
            }}
          >
            Delete group
          </button>
        </div>
        <ul className="mgr-list">
          {streams.length === 0 && <li className="empty">Nenhum stream</li>}
          {streams.map((s) => (
            <li key={s.name}>
              <button
                type="button"
                className={`mgr-list-item ${stream === s.name ? "active" : ""}`}
                onClick={() => void openStream(s.name || "").catch(() => undefined)}
              >
                <div className="mono">{s.name}</div>
                <div className="item-meta">
                  {s.storedBytes != null ? `${s.storedBytes} B` : ""}
                  {s.lastEventTimestamp
                    ? ` · ${new Date(s.lastEventTimestamp).toISOString()}`
                    : ""}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="panel mgr-main">
        <h3>{stream ? `Events: ${stream}` : "Selecione um stream"}</h3>
        <JsonBlock value={events} />
      </div>
    </div>
  );
}

/* ─── EventBridge ────────────────────────────────────────────────────── */

function EventBridgePanel({
  resource,
  call,
  data,
  setData,
  onToast,
  onChanged,
}: PanelProps) {
  const eventBusName = resource.meta.name || resource.name;
  const [detail, setDetail] = useState('{"hello":true}');
  const [source, setSource] = useState("ministack.ui");
  const [detailType, setDetailType] = useState("ui.event");

  const refresh = useCallback(async () => {
    const res = await call("eventbridge", "listRules", { eventBusName });
    setData(res);
  }, [call, eventBusName, setData]);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);

  const rules =
    (data as { rules?: { name?: string; state?: string; scheduleExpression?: string }[] })
      ?.rules ?? [];

  return (
    <div className="mgr-layout">
      <div className="panel mgr-side">
        <h3>Rules</h3>
        <div className="mgr-actions-row">
          <button type="button" className="btn" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
        <ul className="mgr-list">
          {rules.length === 0 && <li className="empty">Nenhuma rule</li>}
          {rules.map((r) => (
            <li key={r.name} className="mgr-msg">
              <div className="mono">{r.name}</div>
              <div className="item-meta">
                {r.state} {r.scheduleExpression ? `· ${r.scheduleExpression}` : ""}
              </div>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  if (!confirm(`Apagar rule ${r.name}?`)) return;
                  void call("eventbridge", "deleteRule", {
                    name: r.name,
                    eventBusName,
                  })
                    .then(() => {
                      onToast("Rule removida");
                      return refresh();
                    })
                    .catch(() => undefined);
                }}
              >
                Delete rule
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="panel mgr-main">
        <h3>Put events</h3>
        <Field label="Source">
          <input value={source} onChange={(e) => setSource(e.target.value)} />
        </Field>
        <Field label="DetailType">
          <input value={detailType} onChange={(e) => setDetailType(e.target.value)} />
        </Field>
        <Field label="Detail (JSON)">
          <textarea
            className="mgr-textarea mono"
            rows={6}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
          />
        </Field>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            try {
              const parsed = JSON.parse(detail) as unknown;
              void call("eventbridge", "putEvents", {
                eventBusName,
                source,
                detailType,
                detail: parsed,
              })
                .then(() => {
                  onToast("Evento publicado");
                  onChanged();
                })
                .catch(() => undefined);
            } catch (e) {
              onToast(e instanceof Error ? e.message : "JSON inválido");
            }
          }}
        >
          Put event
        </button>
      </div>
    </div>
  );
}
