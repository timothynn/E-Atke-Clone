import { PrismaClient, Prisma, User } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
const g = globalThis as typeof globalThis & { db?: PrismaClient };
export const db = (g.db ??= new PrismaClient({
  transactionOptions: { maxWait: 15000, timeout: 20000 },
}));
export type Tx = Prisma.TransactionClient;
export const hash = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");
const Bucket = process.env.S3_BUCKET;
const s3 = Bucket
  ? new S3Client({
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: true,
      region: process.env.AWS_REGION || "eu-central-1",
    })
  : null;
export async function save(bytes: Buffer, mimeType: string) {
  const storageKey = randomUUID();
  if (s3)
    await s3.send(
      new PutObjectCommand({
        Bucket,
        Key: storageKey,
        Body: bytes,
        ContentType: mimeType,
      }),
    );
  else {
    await mkdir("uploads", { recursive: true });
    await writeFile("uploads/" + storageKey, bytes, { flag: "wx" });
  }
  return { storageKey, mimeType, sizeBytes: bytes.length, sha256: hash(bytes) };
}
export async function read(Key: string) {
  if (!s3) return readFile("uploads/" + Key);
  const r = await s3.send(new GetObjectCommand({ Bucket, Key }));
  return Buffer.from(await r.Body!.transformToByteArray());
}
export async function lock(tx: Tx) {
  await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(55486)");
}
export function digest(
  prev: string,
  action: string,
  type: string,
  id: number,
  payload: unknown,
) {
  return hash([prev, action, type, id, JSON.stringify(payload)].join("|"));
}
export async function log(
  tx: Tx,
  u: User,
  action: string,
  entityType: string,
  entityId: number,
  data: unknown,
) {
  const prevHash =
    (await tx.auditLog.findFirst({ orderBy: { id: "desc" } }))?.entryHash ||
    "0".repeat(64);
  const payload = {
    event: JSON.stringify({ actor: u.id, name: u.name, data }),
  };
  await tx.auditLog.create({
    data: {
      actorId: u.id,
      actorLabel: u.name,
      action,
      entityType,
      entityId,
      payload,
      prevHash,
      entryHash: digest(prevHash, action, entityType, entityId, payload),
    },
  });
}
