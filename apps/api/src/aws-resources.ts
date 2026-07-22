import {
  S3Client,
  ListBucketsCommand,
} from "@aws-sdk/client-s3";
import {
  SQSClient,
  ListQueuesCommand,
} from "@aws-sdk/client-sqs";
import {
  DynamoDBClient,
  ListTablesCommand,
} from "@aws-sdk/client-dynamodb";
import {
  LambdaClient,
  ListFunctionsCommand,
} from "@aws-sdk/client-lambda";
import {
  SNSClient,
  ListTopicsCommand,
} from "@aws-sdk/client-sns";
import {
  SSMClient,
  DescribeParametersCommand,
} from "@aws-sdk/client-ssm";
import {
  SecretsManagerClient,
  ListSecretsCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  CloudWatchLogsClient,
  DescribeLogGroupsCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import {
  EventBridgeClient,
  ListEventBusesCommand,
} from "@aws-sdk/client-eventbridge";
import {
  STSClient,
  GetCallerIdentityCommand,
} from "@aws-sdk/client-sts";
import { awsClientConfig } from "./ministack.js";
import type { ResourceSnapshot } from "./types.js";

async function safe<T>(fn: () => Promise<T>): Promise<{ data?: T; error?: string }> {
  try {
    return { data: await fn() };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function collectResources(
  endpoint: string,
  opts?: { region?: string; accountId?: string },
): Promise<ResourceSnapshot> {
  const cfg = awsClientConfig(endpoint, opts);
  const errors: Record<string, string> = {};

  const s3 = new S3Client(cfg);
  const sqs = new SQSClient(cfg);
  const ddb = new DynamoDBClient(cfg);
  const lambda = new LambdaClient(cfg);
  const sns = new SNSClient(cfg);
  const ssm = new SSMClient(cfg);
  const secrets = new SecretsManagerClient(cfg);
  const logs = new CloudWatchLogsClient(cfg);
  const events = new EventBridgeClient(cfg);
  const sts = new STSClient(cfg);

  const [
    s3Res,
    sqsRes,
    ddbRes,
    lambdaRes,
    snsRes,
    ssmRes,
    secretsRes,
    logsRes,
    eventsRes,
    stsRes,
  ] = await Promise.all([
    safe(() => s3.send(new ListBucketsCommand({}))),
    safe(() => sqs.send(new ListQueuesCommand({}))),
    safe(() => ddb.send(new ListTablesCommand({}))),
    safe(() => lambda.send(new ListFunctionsCommand({ MaxItems: 100 }))),
    safe(() => sns.send(new ListTopicsCommand({}))),
    safe(() => ssm.send(new DescribeParametersCommand({ MaxResults: 50 }))),
    safe(() => secrets.send(new ListSecretsCommand({ MaxResults: 50 }))),
    safe(() => logs.send(new DescribeLogGroupsCommand({ limit: 50 }))),
    safe(() => events.send(new ListEventBusesCommand({ Limit: 50 }))),
    safe(() => sts.send(new GetCallerIdentityCommand({}))),
  ]);

  if (s3Res.error) errors.s3 = s3Res.error;
  if (sqsRes.error) errors.sqs = sqsRes.error;
  if (ddbRes.error) errors.dynamodb = ddbRes.error;
  if (lambdaRes.error) errors.lambda = lambdaRes.error;
  if (snsRes.error) errors.sns = snsRes.error;
  if (ssmRes.error) errors.ssm = ssmRes.error;
  if (secretsRes.error) errors.secrets = secretsRes.error;
  if (logsRes.error) errors.logs = logsRes.error;
  if (eventsRes.error) errors.eventbridge = eventsRes.error;
  if (stsRes.error) errors.sts = stsRes.error;

  const s3Buckets =
    s3Res.data?.Buckets?.map((b) => ({
      name: b.Name ?? "unknown",
      creationDate: b.CreationDate?.toISOString(),
    })) ?? [];

  const sqsQueues =
    sqsRes.data?.QueueUrls?.map((url) => ({
      url,
      name: url.split("/").pop() ?? url,
    })) ?? [];

  const dynamoTables =
    ddbRes.data?.TableNames?.map((name) => ({ name })) ?? [];

  const lambdaFunctions =
    lambdaRes.data?.Functions?.map((f) => ({
      name: f.FunctionName ?? "unknown",
      runtime: f.Runtime,
      memorySize: f.MemorySize,
      timeout: f.Timeout,
      lastModified: f.LastModified,
    })) ?? [];

  const snsTopics =
    snsRes.data?.Topics?.map((t) => {
      const arn = t.TopicArn ?? "";
      return { arn, name: arn.split(":").pop() ?? arn };
    }) ?? [];

  const ssmParameters =
    ssmRes.data?.Parameters?.map((p) => ({
      name: p.Name ?? "unknown",
      type: p.Type,
    })) ?? [];

  const secretList =
    secretsRes.data?.SecretList?.map((s) => ({
      name: s.Name ?? "unknown",
      arn: s.ARN,
    })) ?? [];

  const logGroups =
    logsRes.data?.logGroups?.map((g) => ({
      name: g.logGroupName ?? "unknown",
      storedBytes: g.storedBytes,
    })) ?? [];

  const eventBuses =
    eventsRes.data?.EventBuses?.map((b) => ({
      name: b.Name ?? "unknown",
      arn: b.Arn,
    })) ?? [];

  return {
    s3Buckets,
    sqsQueues,
    dynamoTables,
    lambdaFunctions,
    snsTopics,
    ssmParameters,
    secrets: secretList,
    logGroups,
    eventBuses,
    callerIdentity: stsRes.data
      ? {
          account: stsRes.data.Account,
          arn: stsRes.data.Arn,
          userId: stsRes.data.UserId,
        }
      : undefined,
    errors,
    collectedAt: new Date().toISOString(),
  };
}
