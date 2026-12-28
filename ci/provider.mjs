import { chromium } from "playwright";
import assert from "node:assert/strict";
import { S3Client, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { PrismaClient } from "@prisma/client";
const b = await chromium.launch({ channel: "chrome" });
const db = new PrismaClient();
try {
  const p = await b.newPage({ baseURL: process.env.APP_ORIGIN });
  assert.equal((await p.request.get('/api/export/xdomea')).status(),403);
  assert.equal((await p.request.get('/api/session/callback?code=invalid&state=invalid')).status(),400);
  await p.goto("/");
  await p.fill("#username", "officer");
  await p.fill("#password", process.env.KEY_PASSWORD);
  await p.click("#kc-login");
  await p.locator("tbody tr").first().waitFor();
  assert.equal(await p.locator(".person select").count(), 0);
  const state = await (await p.request.get("/api/state")).json();
  assert.equal(state.u.role, "SACHBEARBEITER");
  assert.equal(state.demo, false);
  assert.equal(
    (
      await p.request.post("/api/action", {
        headers: { "x-akte": "1" },
        multipart: { role: "ADMIN" },
      })
    ).status(),
    403,
  );
  const s3 = new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: true,
  });
  const listing = await s3.send(new ListObjectsV2Command({ Bucket: "akte" }));
  assert.equal(listing.KeyCount, await db.documentVersion.count());
  for (const doc of state.documents)
    for (const v of doc.versions)
      assert.equal((await p.request.get("/api/blob?id=" + v.id)).status(), 200);
  console.log("Keycloak login, RBAC and MinIO passed");
  const file = state.files[0];
  await db.file.createMany({
    data: Array.from({ length: 1000 }, (_, i) => ({
      title: "Load " + i,
      ref: "LOAD-" + i,
      planNodeId: file.planNodeId,
      orgUnitId: file.orgUnitId,
      disposal: "B",
      confidentiality: "OPEN",
    })),
  });
  const started = Date.now();
  for (let i = 0; i < 10; i++)
    assert(
      (await (await p.request.get("/api/state")).json()).files.length >= 1000,
    );
  console.log("1000 files, ten state reads (ms)", Date.now() - started);
  await p.locator('a[href="/api/session/logout"]').click();
  assert(!(await p.context().cookies()).some((c) => c.name === "akteAccess"));
} finally {
  await b.close();
  await db.$disconnect();
}
