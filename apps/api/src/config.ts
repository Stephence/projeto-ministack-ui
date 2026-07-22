import os from "node:os";

export const config = {
  port: Number(process.env.PORT ?? 4000),
  host: process.env.HOST ?? "0.0.0.0",
  corsOrigin: process.env.CORS_ORIGIN ?? "*",
  awsRegion: process.env.AWS_REGION ?? process.env.MINISTACK_REGION ?? "us-east-1",
  awsAccessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "test",
  awsSecretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "test",
  staticEndpoints: (process.env.MINISTACK_ENDPOINTS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  dockerSocket:
    process.env.DOCKER_SOCKET ||
    process.env.DOCKER_HOST ||
    (os.platform() === "win32" ? "//./pipe/docker_engine" : "/var/run/docker.sock"),
};
