import {
  S3Client,
  ListObjectsV2Command,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  CreateBucketCommand,
  DeleteBucketCommand,
  HeadBucketCommand,
} from "@aws-sdk/client-s3";
import {
  SQSClient,
  GetQueueAttributesCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  DeleteMessageCommand,
  PurgeQueueCommand,
  CreateQueueCommand,
  DeleteQueueCommand,
  GetQueueUrlCommand,
} from "@aws-sdk/client-sqs";
import {
  DynamoDBClient,
  DescribeTableCommand,
  ScanCommand,
  PutItemCommand,
  DeleteItemCommand,
  DeleteTableCommand,
  CreateTableCommand,
} from "@aws-sdk/client-dynamodb";
import {
  LambdaClient,
  GetFunctionCommand,
  InvokeCommand,
  DeleteFunctionCommand,
  ListVersionsByFunctionCommand,
} from "@aws-sdk/client-lambda";
import {
  SNSClient,
  ListSubscriptionsByTopicCommand,
  PublishCommand,
  DeleteTopicCommand,
  CreateTopicCommand,
  SubscribeCommand,
} from "@aws-sdk/client-sns";
import {
  SSMClient,
  GetParameterCommand,
  PutParameterCommand,
  DeleteParameterCommand,
} from "@aws-sdk/client-ssm";
import {
  SecretsManagerClient,
  GetSecretValueCommand,
  PutSecretValueCommand,
  CreateSecretCommand,
  DeleteSecretCommand,
  DescribeSecretCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  CloudWatchLogsClient,
  DescribeLogStreamsCommand,
  GetLogEventsCommand,
  DeleteLogGroupCommand,
  FilterLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import {
  EventBridgeClient,
  ListRulesCommand,
  DescribeRuleCommand,
  PutEventsCommand,
  DeleteRuleCommand,
  RemoveTargetsCommand,
  ListTargetsByRuleCommand,
} from "@aws-sdk/client-eventbridge";
import { awsClientConfig } from "./ministack.js";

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

export interface ManageRequest {
  service: ManageService;
  action: string;
  params?: Record<string, unknown>;
}

function streamToString(body: unknown): Promise<string> {
  if (!body) return Promise.resolve("");
  if (typeof body === "string") return Promise.resolve(body);
  // Node.js Readable / AWS Sdk stream
  const stream = body as AsyncIterable<Uint8Array> & {
    transformToString?: () => Promise<string>;
  };
  if (typeof stream.transformToString === "function") {
    return stream.transformToString();
  }
  return (async () => {
    const chunks: Uint8Array[] = [];
    for await (const chunk of stream) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  })();
}

function cfg(
  endpoint: string,
  opts?: { region?: string; accountId?: string },
) {
  return awsClientConfig(endpoint, opts);
}

export async function manageResource(
  endpoint: string,
  req: ManageRequest,
  opts?: { region?: string; accountId?: string },
): Promise<unknown> {
  const { service, action, params = {} } = req;
  const c = cfg(endpoint, opts);

  switch (service) {
    case "s3":
      return manageS3(c, action, params);
    case "sqs":
      return manageSqs(c, action, params);
    case "dynamodb":
      return manageDynamo(c, action, params);
    case "lambda":
      return manageLambda(c, action, params);
    case "sns":
      return manageSns(c, action, params);
    case "ssm":
      return manageSsm(c, action, params);
    case "secrets":
      return manageSecrets(c, action, params);
    case "logs":
      return manageLogs(c, action, params);
    case "eventbridge":
      return manageEventBridge(c, action, params);
    default:
      throw new Error(`Unknown service: ${service}`);
  }
}

async function manageS3(
  c: ReturnType<typeof cfg>,
  action: string,
  p: Record<string, unknown>,
) {
  const s3 = new S3Client(c);
  switch (action) {
    case "listObjects": {
      const bucket = String(p.bucket ?? "");
      const res = await s3.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: p.prefix ? String(p.prefix) : undefined,
          MaxKeys: Number(p.maxKeys ?? 200),
          ContinuationToken: p.continuationToken
            ? String(p.continuationToken)
            : undefined,
        }),
      );
      return {
        bucket,
        isTruncated: res.IsTruncated ?? false,
        nextToken: res.NextContinuationToken,
        objects: (res.Contents ?? []).map((o) => ({
          key: o.Key,
          size: o.Size,
          lastModified: o.LastModified?.toISOString(),
          etag: o.ETag,
          storageClass: o.StorageClass,
        })),
        prefixes: (res.CommonPrefixes ?? []).map((x) => x.Prefix),
      };
    }
    case "getObject": {
      const res = await s3.send(
        new GetObjectCommand({
          Bucket: String(p.bucket),
          Key: String(p.key),
        }),
      );
      const body = await streamToString(res.Body);
      const maxPreview = 512 * 1024;
      return {
        key: p.key,
        contentType: res.ContentType,
        contentLength: res.ContentLength,
        lastModified: res.LastModified?.toISOString(),
        etag: res.ETag,
        body:
          body.length > maxPreview
            ? body.slice(0, maxPreview) + "\n…[truncated]"
            : body,
        truncated: body.length > maxPreview,
      };
    }
    case "putObject": {
      await s3.send(
        new PutObjectCommand({
          Bucket: String(p.bucket),
          Key: String(p.key),
          Body: String(p.body ?? ""),
          ContentType: p.contentType
            ? String(p.contentType)
            : "application/octet-stream",
        }),
      );
      return { ok: true, bucket: p.bucket, key: p.key };
    }
    case "deleteObject": {
      await s3.send(
        new DeleteObjectCommand({
          Bucket: String(p.bucket),
          Key: String(p.key),
        }),
      );
      return { ok: true };
    }
    case "createBucket": {
      await s3.send(new CreateBucketCommand({ Bucket: String(p.bucket) }));
      return { ok: true, bucket: p.bucket };
    }
    case "deleteBucket": {
      await s3.send(new DeleteBucketCommand({ Bucket: String(p.bucket) }));
      return { ok: true };
    }
    case "headBucket": {
      await s3.send(new HeadBucketCommand({ Bucket: String(p.bucket) }));
      return { ok: true, bucket: p.bucket };
    }
    default:
      throw new Error(`Unknown s3 action: ${action}`);
  }
}

async function manageSqs(
  c: ReturnType<typeof cfg>,
  action: string,
  p: Record<string, unknown>,
) {
  const sqs = new SQSClient(c);
  switch (action) {
    case "getAttributes": {
      const res = await sqs.send(
        new GetQueueAttributesCommand({
          QueueUrl: String(p.queueUrl),
          AttributeNames: ["All"],
        }),
      );
      return { attributes: res.Attributes ?? {} };
    }
    case "receiveMessages": {
      const res = await sqs.send(
        new ReceiveMessageCommand({
          QueueUrl: String(p.queueUrl),
          MaxNumberOfMessages: Number(p.maxMessages ?? 10),
          WaitTimeSeconds: Number(p.waitTimeSeconds ?? 1),
          VisibilityTimeout: Number(p.visibilityTimeout ?? 30),
          AttributeNames: ["All"],
          MessageAttributeNames: ["All"],
        }),
      );
      return {
        messages: (res.Messages ?? []).map((m) => ({
          messageId: m.MessageId,
          receiptHandle: m.ReceiptHandle,
          body: m.Body,
          md5: m.MD5OfBody,
          attributes: m.Attributes,
          messageAttributes: m.MessageAttributes,
        })),
      };
    }
    case "sendMessage": {
      const res = await sqs.send(
        new SendMessageCommand({
          QueueUrl: String(p.queueUrl),
          MessageBody: String(p.body ?? ""),
          DelaySeconds: p.delaySeconds != null ? Number(p.delaySeconds) : undefined,
          MessageGroupId: p.messageGroupId
            ? String(p.messageGroupId)
            : undefined,
          MessageDeduplicationId: p.messageDeduplicationId
            ? String(p.messageDeduplicationId)
            : undefined,
        }),
      );
      return { messageId: res.MessageId, md5: res.MD5OfMessageBody };
    }
    case "deleteMessage": {
      await sqs.send(
        new DeleteMessageCommand({
          QueueUrl: String(p.queueUrl),
          ReceiptHandle: String(p.receiptHandle),
        }),
      );
      return { ok: true };
    }
    case "purgeQueue": {
      await sqs.send(new PurgeQueueCommand({ QueueUrl: String(p.queueUrl) }));
      return { ok: true };
    }
    case "createQueue": {
      const res = await sqs.send(
        new CreateQueueCommand({
          QueueName: String(p.name),
          Attributes: (p.attributes as Record<string, string>) || undefined,
        }),
      );
      return { queueUrl: res.QueueUrl };
    }
    case "deleteQueue": {
      await sqs.send(new DeleteQueueCommand({ QueueUrl: String(p.queueUrl) }));
      return { ok: true };
    }
    case "getQueueUrl": {
      const res = await sqs.send(
        new GetQueueUrlCommand({ QueueName: String(p.name) }),
      );
      return { queueUrl: res.QueueUrl };
    }
    default:
      throw new Error(`Unknown sqs action: ${action}`);
  }
}

async function manageDynamo(
  c: ReturnType<typeof cfg>,
  action: string,
  p: Record<string, unknown>,
) {
  const ddb = new DynamoDBClient(c);
  switch (action) {
    case "describeTable": {
      const res = await ddb.send(
        new DescribeTableCommand({ TableName: String(p.tableName) }),
      );
      const t = res.Table;
      return {
        name: t?.TableName,
        status: t?.TableStatus,
        itemCount: t?.ItemCount,
        sizeBytes: t?.TableSizeBytes,
        keySchema: t?.KeySchema,
        attributeDefinitions: t?.AttributeDefinitions,
        billingMode: t?.BillingModeSummary?.BillingMode,
        creationDate: t?.CreationDateTime?.toISOString(),
        arn: t?.TableArn,
      };
    }
    case "scan": {
      const res = await ddb.send(
        new ScanCommand({
          TableName: String(p.tableName),
          Limit: Number(p.limit ?? 50),
          ExclusiveStartKey: p.exclusiveStartKey as never,
        }),
      );
      return {
        items: res.Items ?? [],
        count: res.Count,
        scannedCount: res.ScannedCount,
        lastEvaluatedKey: res.LastEvaluatedKey,
      };
    }
    case "putItem": {
      // Accept either AttributeValue map or plain JSON object
      let item = p.item as Record<string, unknown>;
      if (p.plainJson === true && item && typeof item === "object") {
        item = jsonToAttrMap(item);
      }
      await ddb.send(
        new PutItemCommand({
          TableName: String(p.tableName),
          Item: item as never,
        }),
      );
      return { ok: true };
    }
    case "deleteItem": {
      let key = p.key as Record<string, unknown>;
      if (p.plainJson === true && key && typeof key === "object") {
        key = jsonToAttrMap(key);
      }
      await ddb.send(
        new DeleteItemCommand({
          TableName: String(p.tableName),
          Key: key as never,
        }),
      );
      return { ok: true };
    }
    case "createTable": {
      const hashKey = String(p.hashKey ?? "id");
      const hashType = String(p.hashType ?? "S") as "S" | "N" | "B";
      const res = await ddb.send(
        new CreateTableCommand({
          TableName: String(p.tableName),
          AttributeDefinitions: [
            { AttributeName: hashKey, AttributeType: hashType },
          ],
          KeySchema: [{ AttributeName: hashKey, KeyType: "HASH" }],
          BillingMode: "PAY_PER_REQUEST",
        }),
      );
      return { table: res.TableDescription?.TableName, status: res.TableDescription?.TableStatus };
    }
    case "deleteTable": {
      await ddb.send(
        new DeleteTableCommand({ TableName: String(p.tableName) }),
      );
      return { ok: true };
    }
    default:
      throw new Error(`Unknown dynamodb action: ${action}`);
  }
}

/** Convert plain JSON to DynamoDB AttributeValue map (shallow / nested). */
function jsonToAttrMap(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = jsonToAttr(v);
  }
  return out;
}

function jsonToAttr(v: unknown): unknown {
  if (v === null || v === undefined) return { NULL: true };
  if (typeof v === "string") return { S: v };
  if (typeof v === "boolean") return { BOOL: v };
  if (typeof v === "number") return { N: String(v) };
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === "string")) return { SS: v };
    if (v.every((x) => typeof x === "number")) return { NS: v.map(String) };
    return { L: v.map(jsonToAttr) };
  }
  if (typeof v === "object") {
    return { M: jsonToAttrMap(v as Record<string, unknown>) };
  }
  return { S: String(v) };
}

async function manageLambda(
  c: ReturnType<typeof cfg>,
  action: string,
  p: Record<string, unknown>,
) {
  const lambda = new LambdaClient(c);
  switch (action) {
    case "getFunction": {
      const res = await lambda.send(
        new GetFunctionCommand({ FunctionName: String(p.functionName) }),
      );
      return {
        configuration: res.Configuration,
        code: res.Code
          ? {
              repositoryType: res.Code.RepositoryType,
              location: res.Code.Location,
            }
          : undefined,
        tags: res.Tags,
      };
    }
    case "invoke": {
      const payload =
        typeof p.payload === "string"
          ? p.payload
          : JSON.stringify(p.payload ?? {});
      const res = await lambda.send(
        new InvokeCommand({
          FunctionName: String(p.functionName),
          InvocationType: (p.invocationType as "RequestResponse" | "Event") || "RequestResponse",
          Payload: Buffer.from(payload),
          LogType: "Tail",
        }),
      );
      const out = res.Payload
        ? Buffer.from(res.Payload).toString("utf8")
        : "";
      const logResult = res.LogResult
        ? Buffer.from(res.LogResult, "base64").toString("utf8")
        : undefined;
      return {
        statusCode: res.StatusCode,
        functionError: res.FunctionError,
        executedVersion: res.ExecutedVersion,
        payload: tryParseJson(out),
        rawPayload: out,
        logs: logResult,
      };
    }
    case "listVersions": {
      const res = await lambda.send(
        new ListVersionsByFunctionCommand({
          FunctionName: String(p.functionName),
        }),
      );
      return {
        versions: (res.Versions ?? []).map((v) => ({
          version: v.Version,
          description: v.Description,
          lastModified: v.LastModified,
          runtime: v.Runtime,
        })),
      };
    }
    case "deleteFunction": {
      await lambda.send(
        new DeleteFunctionCommand({ FunctionName: String(p.functionName) }),
      );
      return { ok: true };
    }
    default:
      throw new Error(`Unknown lambda action: ${action}`);
  }
}

async function manageSns(
  c: ReturnType<typeof cfg>,
  action: string,
  p: Record<string, unknown>,
) {
  const sns = new SNSClient(c);
  switch (action) {
    case "listSubscriptions": {
      const res = await sns.send(
        new ListSubscriptionsByTopicCommand({ TopicArn: String(p.topicArn) }),
      );
      return {
        subscriptions: (res.Subscriptions ?? []).map((s) => ({
          arn: s.SubscriptionArn,
          protocol: s.Protocol,
          endpoint: s.Endpoint,
          owner: s.Owner,
        })),
      };
    }
    case "publish": {
      const res = await sns.send(
        new PublishCommand({
          TopicArn: String(p.topicArn),
          Message: String(p.message ?? ""),
          Subject: p.subject ? String(p.subject) : undefined,
        }),
      );
      return { messageId: res.MessageId };
    }
    case "createTopic": {
      const res = await sns.send(
        new CreateTopicCommand({ Name: String(p.name) }),
      );
      return { topicArn: res.TopicArn };
    }
    case "deleteTopic": {
      await sns.send(new DeleteTopicCommand({ TopicArn: String(p.topicArn) }));
      return { ok: true };
    }
    case "subscribe": {
      const res = await sns.send(
        new SubscribeCommand({
          TopicArn: String(p.topicArn),
          Protocol: String(p.protocol ?? "sqs"),
          Endpoint: String(p.endpoint ?? ""),
        }),
      );
      return { subscriptionArn: res.SubscriptionArn };
    }
    default:
      throw new Error(`Unknown sns action: ${action}`);
  }
}

async function manageSsm(
  c: ReturnType<typeof cfg>,
  action: string,
  p: Record<string, unknown>,
) {
  const ssm = new SSMClient(c);
  switch (action) {
    case "getParameter": {
      const res = await ssm.send(
        new GetParameterCommand({
          Name: String(p.name),
          WithDecryption: p.withDecryption !== false,
        }),
      );
      const param = res.Parameter;
      return {
        name: param?.Name,
        type: param?.Type,
        value: param?.Value,
        version: param?.Version,
        lastModifiedDate: param?.LastModifiedDate?.toISOString(),
        arn: param?.ARN,
      };
    }
    case "putParameter": {
      const res = await ssm.send(
        new PutParameterCommand({
          Name: String(p.name),
          Value: String(p.value ?? ""),
          Type: (p.type as "String" | "StringList" | "SecureString") || "String",
          Overwrite: p.overwrite !== false,
          Description: p.description ? String(p.description) : undefined,
        }),
      );
      return { version: res.Version, tier: res.Tier };
    }
    case "deleteParameter": {
      await ssm.send(new DeleteParameterCommand({ Name: String(p.name) }));
      return { ok: true };
    }
    default:
      throw new Error(`Unknown ssm action: ${action}`);
  }
}

async function manageSecrets(
  c: ReturnType<typeof cfg>,
  action: string,
  p: Record<string, unknown>,
) {
  const sm = new SecretsManagerClient(c);
  switch (action) {
    case "describe": {
      const res = await sm.send(
        new DescribeSecretCommand({ SecretId: String(p.secretId) }),
      );
      return {
        name: res.Name,
        arn: res.ARN,
        description: res.Description,
        lastChangedDate: res.LastChangedDate?.toISOString(),
        lastAccessedDate: res.LastAccessedDate?.toISOString(),
        tags: res.Tags,
      };
    }
    case "getValue": {
      const res = await sm.send(
        new GetSecretValueCommand({ SecretId: String(p.secretId) }),
      );
      return {
        name: res.Name,
        arn: res.ARN,
        versionId: res.VersionId,
        secretString: res.SecretString,
        secretBinary: res.SecretBinary
          ? Buffer.from(res.SecretBinary).toString("base64")
          : undefined,
        createdDate: res.CreatedDate?.toISOString(),
      };
    }
    case "putValue": {
      const res = await sm.send(
        new PutSecretValueCommand({
          SecretId: String(p.secretId),
          SecretString: String(p.secretString ?? ""),
        }),
      );
      return { versionId: res.VersionId, arn: res.ARN };
    }
    case "create": {
      const res = await sm.send(
        new CreateSecretCommand({
          Name: String(p.name),
          SecretString: String(p.secretString ?? ""),
          Description: p.description ? String(p.description) : undefined,
        }),
      );
      return { arn: res.ARN, name: res.Name, versionId: res.VersionId };
    }
    case "delete": {
      await sm.send(
        new DeleteSecretCommand({
          SecretId: String(p.secretId),
          ForceDeleteWithoutRecovery: p.force !== false,
        }),
      );
      return { ok: true };
    }
    default:
      throw new Error(`Unknown secrets action: ${action}`);
  }
}

async function manageLogs(
  c: ReturnType<typeof cfg>,
  action: string,
  p: Record<string, unknown>,
) {
  const logs = new CloudWatchLogsClient(c);
  switch (action) {
    case "describeStreams": {
      const res = await logs.send(
        new DescribeLogStreamsCommand({
          logGroupName: String(p.logGroupName),
          orderBy: "LastEventTime",
          descending: true,
          limit: Number(p.limit ?? 50),
        }),
      );
      return {
        streams: (res.logStreams ?? []).map((s) => ({
          name: s.logStreamName,
          creationTime: s.creationTime,
          firstEventTimestamp: s.firstEventTimestamp,
          lastEventTimestamp: s.lastEventTimestamp,
          storedBytes: s.storedBytes,
        })),
      };
    }
    case "getEvents": {
      const res = await logs.send(
        new GetLogEventsCommand({
          logGroupName: String(p.logGroupName),
          logStreamName: String(p.logStreamName),
          limit: Number(p.limit ?? 100),
          startFromHead: p.startFromHead === true,
        }),
      );
      return {
        events: (res.events ?? []).map((e) => ({
          timestamp: e.timestamp,
          message: e.message,
          ingestionTime: e.ingestionTime,
        })),
        nextForwardToken: res.nextForwardToken,
        nextBackwardToken: res.nextBackwardToken,
      };
    }
    case "filterEvents": {
      const res = await logs.send(
        new FilterLogEventsCommand({
          logGroupName: String(p.logGroupName),
          filterPattern: p.filterPattern ? String(p.filterPattern) : undefined,
          limit: Number(p.limit ?? 100),
        }),
      );
      return {
        events: (res.events ?? []).map((e) => ({
          timestamp: e.timestamp,
          message: e.message,
          logStreamName: e.logStreamName,
          eventId: e.eventId,
        })),
      };
    }
    case "deleteLogGroup": {
      await logs.send(
        new DeleteLogGroupCommand({ logGroupName: String(p.logGroupName) }),
      );
      return { ok: true };
    }
    default:
      throw new Error(`Unknown logs action: ${action}`);
  }
}

async function manageEventBridge(
  c: ReturnType<typeof cfg>,
  action: string,
  p: Record<string, unknown>,
) {
  const eb = new EventBridgeClient(c);
  switch (action) {
    case "listRules": {
      const res = await eb.send(
        new ListRulesCommand({
          EventBusName: String(p.eventBusName ?? "default"),
          Limit: Number(p.limit ?? 50),
        }),
      );
      return {
        rules: (res.Rules ?? []).map((r) => ({
          name: r.Name,
          arn: r.Arn,
          state: r.State,
          description: r.Description,
          scheduleExpression: r.ScheduleExpression,
          eventPattern: r.EventPattern,
        })),
      };
    }
    case "describeRule": {
      const res = await eb.send(
        new DescribeRuleCommand({
          Name: String(p.name),
          EventBusName: p.eventBusName ? String(p.eventBusName) : undefined,
        }),
      );
      return {
        name: res.Name,
        arn: res.Arn,
        state: res.State,
        description: res.Description,
        scheduleExpression: res.ScheduleExpression,
        eventPattern: res.EventPattern,
        roleArn: res.RoleArn,
      };
    }
    case "listTargets": {
      const res = await eb.send(
        new ListTargetsByRuleCommand({
          Rule: String(p.rule),
          EventBusName: p.eventBusName ? String(p.eventBusName) : undefined,
        }),
      );
      return {
        targets: (res.Targets ?? []).map((t) => ({
          id: t.Id,
          arn: t.Arn,
          roleArn: t.RoleArn,
          input: t.Input,
        })),
      };
    }
    case "putEvents": {
      const detail =
        typeof p.detail === "string"
          ? p.detail
          : JSON.stringify(p.detail ?? {});
      const res = await eb.send(
        new PutEventsCommand({
          Entries: [
            {
              EventBusName: String(p.eventBusName ?? "default"),
              Source: String(p.source ?? "ministack.ui"),
              DetailType: String(p.detailType ?? "ui.event"),
              Detail: detail,
            },
          ],
        }),
      );
      return {
        failedEntryCount: res.FailedEntryCount,
        entries: res.Entries,
      };
    }
    case "deleteRule": {
      const bus = String(p.eventBusName ?? "default");
      const rule = String(p.name);
      try {
        const targets = await eb.send(
          new ListTargetsByRuleCommand({ Rule: rule, EventBusName: bus }),
        );
        const ids = (targets.Targets ?? []).map((t) => t.Id!).filter(Boolean);
        if (ids.length) {
          await eb.send(
            new RemoveTargetsCommand({
              Rule: rule,
              EventBusName: bus,
              Ids: ids,
            }),
          );
        }
      } catch {
        // ignore missing targets
      }
      await eb.send(
        new DeleteRuleCommand({ Name: rule, EventBusName: bus, Force: true }),
      );
      return { ok: true };
    }
    default:
      throw new Error(`Unknown eventbridge action: ${action}`);
  }
}

function tryParseJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
