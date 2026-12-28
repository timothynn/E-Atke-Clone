import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { db, lock, log, read, save, digest, hash, Tx } from "../../../db";
import { rights, roles } from "../../../rules";
import { User } from "@prisma/client";
import { interactive, session } from "../../../oidc";
const demo = !process.env.OIDC_ISSUER && process.env.DEMO_MODE !== "false";
const keys = process.env.OIDC_JWKS
  ? createRemoteJWKSet(new URL(process.env.OIDC_JWKS))
  : null;
function check(ok: unknown, status = 403): asserts ok {
  if (!ok) throw new Error(String(status));
}
async function identity(req: NextRequest) {
  if (demo) {
    const role = z
      .enum(roles)
      .parse(req.cookies.get("role")?.value || roles[0]);
    return db.user.findUniqueOrThrow({
      where: { email: role.toLowerCase() + "@example.invalid" },
    });
  }
  check(keys && process.env.OIDC_ISSUER && process.env.OIDC_AUDIENCE);
  const token =
    req.headers.get("authorization")?.replace(/^Bearer /, "") ||
    (interactive && req.cookies.get("akteAccess")?.value);
  check(token);
  const { payload } = await jwtVerify(token, keys, {
    issuer: process.env.OIDC_ISSUER,
    audience: process.env.OIDC_AUDIENCE,
    algorithms: ["RS256"],
  }).catch(() => {
    throw Error("403");
  });
  check(payload.email_verified === true && typeof payload.email === "string");
  const user = await db.user.findUnique({ where: { email: payload.email } });
  check(user);
  return user;
}
const scope = (u: User) =>
  rights(u.role).registry ? {} : { orgUnitId: u.orgUnitId };
const visible = (u: User) => ({
  OR: [{ processId: null, ownerId: u.id }, { process: { file: scope(u) } }],
});
async function snapshot(tx: Tx, u: User) {
  const { admin } = rights(u.role);
  const files = await tx.file.findMany({
    where: scope(u),
    orderBy: { ref: "asc" },
  });
  const processes = await tx.process.findMany({
    where: { file: scope(u) },
    orderBy: { id: "asc" },
  });
  const documents = await tx.document.findMany({
    where: visible(u),
    include: {
      versions: {
        omit: { storageKey: true },
        orderBy: { id: "desc" },
        include: { author: { select: { name: true } } },
      },
    },
    orderBy: { id: "desc" },
  });
  const steps = await tx.workflowStep.findMany({
    where: { process: { file: scope(u) } },
    orderBy: { sequence: "asc" },
  });
  const logs = admin
    ? await tx.auditLog.findMany({ orderBy: { id: "asc" } })
    : [];
  const valid = logs.every(
    (l, i) =>
      l.prevHash === (logs[i - 1]?.entryHash || "0".repeat(64)) &&
      l.entryHash ===
        digest(l.prevHash, l.action, l.entityType, l.entityId, l.payload),
  );
  return {
    demo,
    interactive,
    u,
    files,
    processes,
    documents,
    steps,
    valid,
    logs: logs.reverse().map(({ payload, ...l }) => l),
    nodes: await tx.planNode.findMany({ orderBy: { code: "asc" } }),
    units: await tx.orgUnit.findMany({
      where: rights(u.role).registry ? {} : { id: u.orgUnitId },
    }),
    users: demo
      ? await tx.user.findMany({
          orderBy: { id: "asc" },
          select: { name: true, role: true },
        })
      : [],
  };
}
export type Snapshot = Awaited<ReturnType<typeof snapshot>>;
import { exportXml } from "../../../xdomea";
async function xml(tx: Tx, u: User) {
  check(rights(u.role).registry);
  await lock(tx);
  const files = await tx.file.findMany({
    include: { processes: { include: { documents: true } } },
  });
  const output = exportXml(files);
  await log(tx, u, "export", "export", 0, {
    count: files.length,
    sha256: hash(output),
  });
  return output;
}
function failure(e: unknown) {
  const n = e instanceof z.ZodError ? 400 : Number((e as Error).message);
  const status = [400, 403, 409].includes(n) ? n : 500;
  if (status === 500) console.error(e);
  return NextResponse.json({ status }, { status });
}
export async function GET(req: NextRequest) {
  try {
    if (req.nextUrl.pathname.startsWith("/api/session/"))
      return await session(req);
    if (
      interactive &&
      !req.cookies.has("akteAccess") &&
      !req.headers.has("authorization") &&
      req.nextUrl.pathname === "/api/state"
    )
      return NextResponse.json({ login: true });
    const u = await identity(req);
    const path = req.nextUrl.pathname;
    if (path === "/api/state")
      return NextResponse.json(
        await db.$transaction((tx) => snapshot(tx, u), {
          isolationLevel: "RepeatableRead",
        }),
        { headers: { "Cache-Control": "private,no-store" } },
      );
    if (path === "/api/export/xdomea") {
      check(req.headers.get("sec-fetch-site") !== "cross-site");
      return new Response(await db.$transaction((tx) => xml(tx, u)), {
        headers: {
          "Content-Type": "application/xml",
          "Content-Disposition": 'attachment; filename="xdomea.xml"',
          "Cache-Control": "no-store",
        },
      });
    }
    check(path === "/api/blob", 400);
    const id = z.coerce
      .number()
      .int()
      .positive()
      .parse(req.nextUrl.searchParams.get("id"));
    const v = await db.documentVersion.findFirst({
      where: { id, document: visible(u) },
    });
    check(v);
    const bytes = await read(v.storageKey);
    check(hash(bytes) === v.sha256, 409);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type":
          v.mimeType === "text/plain"
            ? "text/plain; charset=utf-8"
            : v.mimeType,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private,no-store",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'",
        "Content-Disposition":
          (req.nextUrl.searchParams.has("download") ? "attachment" : "inline") +
          '; filename="version-' +
          v.id +
          "." +
          (v.mimeType.includes("officedocument")
            ? "docx"
            : v.mimeType.split("/")[1].replace("plain", "txt")) +
          '"',
      },
    });
  } catch (e) {
    return failure(e);
  }
}
const id = z.coerce.number().int().positive();
const title = z.string().trim().min(1).max(250);
const access = z.enum(["OPEN", "VS_NFD"]);
const meta = { title, confidentiality: access };
const fileMeta = {
  ...meta,
  retentionYears: z
    .string()
    .min(1)
    .pipe(z.coerce.number<string>().int().min(0).max(150)),
  disposal: z.enum(["A", "B", "V"]),
  resubmissionAt: z
    .union([z.iso.date(), z.literal("")])
    .transform((x) => (x ? new Date(x) : null)),
};
const docMeta = {
  ...meta,
  direction: z.enum(["INCOMING", "OUTGOING", "INTERNAL"]),
};
const note = z.string().max(2000).default("");
const content = { note, body: z.string().max(1000000).optional() };
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("locale"), locale: z.enum(["de", "en", "fr"]) }),
  z.object({
    action: z.literal("node"),
    parentId: id.optional(),
    code: z.string().regex(/^\d{1,5}$/),
    name: title,
  }),
  z.object({ action: z.literal("rename"), id, name: title }),
  z.object({
    action: z.literal("newFile"),
    planNodeId: id,
    orgUnitId: id,
    ...fileMeta,
  }),
  z.object({ action: z.literal("newProcess"), fileId: id, title }),
  z.object({
    action: z.literal("newDoc"),
    processId: id.optional(),
    ...docMeta,
    ...content,
  }),
  z.object({ action: z.literal("version"), id, ...content }),
  z.object({ action: z.literal("file"), id, ...fileMeta }),
  z.object({ action: z.literal("process"), id, title }),
  z.object({ action: z.literal("document"), id, ...docMeta }),
  z.object({ action: z.literal("filing"), id, processId: id }),
  z.object({
    action: z.literal("append"),
    processId: id,
    activity: z.enum(["ACTION", "COSIGN", "SIGN", "INFO", "MEDIA_BREAK"]),
    targetRole: z.enum(roles),
    note,
  }),
  z.object({ action: z.enum(["complete", "return"]), id }),
  z.object({ action: z.enum(["close", "reopen", "dispose"]), id }),
]);
const types: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
async function upload(
  x: z.infer<typeof schema>,
  file: FormDataEntryValue | null,
) {
  if (x.action !== "newDoc" && x.action !== "version") return;
  const binary = file instanceof File && file.size > 0;
  const ext = binary ? file.name.split(".").pop()!.toLowerCase() : "txt";
  check(Object.hasOwn(types, ext), 400);
  const bytes = binary
    ? Buffer.from(await file.arrayBuffer())
    : Buffer.from(x.body || "");
  check(bytes.length && bytes.length <= 20000000, 400);
  const signatures: Record<string, string> = {
    png: "89504e470d0a1a0a",
    jpg: "ffd8ff",
    jpeg: "ffd8ff",
    pdf: "25504446",
    docx: "504b0304",
  };
  check(
    ext === "txt" ||
      bytes.subarray(0, 8).toString("hex").startsWith(signatures[ext]),
    400,
  );
  const contentText = ext === "txt" ? bytes.toString("utf8") : null;
  check(
    contentText === null || (contentText.trim() && !contentText.includes("\0")),
    400,
  );
  return { bytes, contentText, mimeType: types[ext] };
}
export async function POST(req: NextRequest) {
  try {
    check(
      req.nextUrl.pathname === "/api/action" &&
        req.headers.get("x-akte") === "1" &&
        (!req.headers.get("origin") ||
          new URL(req.headers.get("origin")!).host === req.headers.get("host")),
    );
    check(Number(req.headers.get("content-length")) <= 22000000, 400);
    const form = await req.formData();
    if (form.has("role")) {
      check(demo);
      const response = NextResponse.json({});
      response.cookies.set("role", z.enum(roles).parse(form.get("role")), {
        httpOnly: true,
        sameSite: "strict",
        path: "/",
      });
      return response;
    }
    const u = await identity(req);
    check(form.get("actor") === String(u.id), 409);
    const r = rights(u.role);
    const x = schema.parse(Object.fromEntries(form));
    const data = await upload(x, form.get("upload"));
    const result = await db.$transaction(
      async (tx) => {
        await lock(tx);
        async function event(type: string, id: number, payload: unknown) {
          await log(tx, u, x.action, type, id, payload);
          return { type, id };
        }
        const year = new Date().getFullYear();
        const seq = (n: number) => String(n + 1).padStart(3, "0");
        async function docRef(filed: boolean) {
          const prefix = filed ? "DOK-" + year + "-" : "ENTWURF-";
          return (
            prefix +
            seq(
              filed
                ? await tx.document.count({
                    where: { ref: { startsWith: prefix } },
                  })
                : await tx.document.count(),
            )
          );
        }
        async function active(id: number) {
          const p = await tx.process.findFirst({
            where: {
              id,
              status: "OPEN",
              file: { ...scope(u), status: "ACTIVE" },
            },
          });
          check(p);
          return p;
        }
        switch (x.action) {
          case "locale":
            await tx.user.update({
              where: { id: u.id },
              data: { locale: x.locale },
            });
            return {};
          case "node": {
            check(r.registry);
            const parent = x.parentId
              ? await tx.planNode.findUnique({ where: { id: x.parentId } })
              : null;
            check(
              (!x.parentId || parent) &&
                x.code.length === (parent?.level || 0) + 1 &&
                x.code.startsWith(parent?.code || ""),
              400,
            );
            const n = await tx.planNode.create({
              data: {
                code: x.code,
                name: x.name,
                parentId: x.parentId,
                level: x.code.length,
              },
            });
            return event("node", n.id, n);
          }
          case "rename": {
            check(r.registry);
            return event(
              "node",
              x.id,
              await tx.planNode.update({
                where: { id: x.id },
                data: { name: x.name },
              }),
            );
          }
          case "newFile": {
            check(r.registry);
            const { action, ...fields } = x;
            const node = await tx.planNode.findUnique({
              where: { id: x.planNodeId },
            });
            check(node && node.level >= 4, 400);
            const prefix = node.code + "-" + year + "-";
            const f = await tx.file.create({
              data: {
                ...fields,
                ref:
                  prefix +
                  seq(
                    await tx.file.count({
                      where: { ref: { startsWith: prefix } },
                    }),
                  ),
              },
            });
            return event("file", f.id, f);
          }
          case "file":
          case "close":
          case "reopen":
          case "dispose": {
            const f = await tx.file.findFirst({
              where: { id: x.id, ...scope(u) },
            });
            check(f);
            if (x.action === "file") {
              check((r.edit || r.registry) && f.status === "ACTIVE");
              const { id, action, ...fields } = x;
              return event(
                "file",
                id,
                await tx.file.update({ where: { id }, data: fields }),
              );
            }
            check(r.registry);
            check(f.status === (x.action === "close" ? "ACTIVE" : "ZDA"), 409);
            if (x.action === "dispose") {
              const due = new Date(f.closedAt!);
              due.setUTCFullYear(due.getUTCFullYear() + f.retentionYears);
              check(due <= new Date(), 409);
            }
            return event(
              "file",
              f.id,
              await tx.file.update({
                where: { id: f.id },
                data: {
                  status:
                    x.action === "dispose"
                      ? "AUSSONDERUNG"
                      : x.action === "close"
                        ? "ZDA"
                        : "ACTIVE",
                  closedAt:
                    x.action === "close"
                      ? new Date()
                      : x.action === "reopen"
                        ? null
                        : f.closedAt,
                },
              }),
            );
          }
          case "newProcess": {
            check(r.edit);
            const f = await tx.file.findFirst({
              where: { id: x.fileId, ...scope(u), status: "ACTIVE" },
            });
            check(f);
            const ref =
              f.ref +
              " / V" +
              String(
                1 + (await tx.process.count({ where: { fileId: f.id } })),
              ).padStart(2, "0");
            const p = await tx.process.create({
              data: { ref, fileId: f.id, title: x.title },
            });
            return event("process", p.id, p);
          }
          case "process": {
            check(r.edit);
            await active(x.id);
            return event(
              "process",
              x.id,
              await tx.process.update({
                where: { id: x.id },
                data: { title: x.title },
              }),
            );
          }
          case "newDoc":
          case "document":
          case "version":
          case "filing": {
            check(r.edit);
            const prev =
              x.action === "newDoc"
                ? null
                : await tx.document.findFirst({
                    where: { id: x.id, ...visible(u) },
                  });
            if (x.action !== "newDoc") check(prev);
            if (prev?.processId) await active(prev.processId);
            if ("processId" in x && x.processId) await active(x.processId);
            if (x.action === "filing") {
              check(prev && !prev.processId);
              return event(
                "document",
                x.id,
                await tx.document.update({
                  where: { id: x.id },
                  data: { processId: x.processId, ref: await docRef(true) },
                }),
              );
            }
            if (x.action === "document") {
              const { action, id, ...fields } = x;
              return event(
                "document",
                id,
                await tx.document.update({ where: { id }, data: fields }),
              );
            }
            check(data, 400);
            const currentVersion = Number(prev?.currentVersion || 0) + 1 + ".0";
            const fields = { currentVersion, contentText: data.contentText };
            const d =
              x.action === "newDoc"
                ? await tx.document.create({
                    data: {
                      ...fields,
                      ref: await docRef(!!x.processId),
                      processId: x.processId,
                      title: x.title,
                      ownerId: u.id,
                      direction: x.direction,
                      confidentiality: x.confidentiality,
                    },
                  })
                : await tx.document.update({
                    where: { id: x.id },
                    data: fields,
                  });
            const version = await tx.documentVersion.create({
              data: {
                ...(await save(data.bytes, data.mimeType)),
                documentId: d.id,
                version: currentVersion,
                authorId: u.id,
                note: x.note,
              },
            });
            return event("document", d.id, version);
          }
          case "append": {
            check(r.edit);
            await active(x.processId);
            if (["SIGN", "COSIGN"].includes(x.activity))
              check(["REFERATSLEITUNG", "ADMIN"].includes(x.targetRole), 400);
            const { action, ...fields } = x;
            const steps = await tx.workflowStep.findMany({
              where: { processId: x.processId },
            });
            const step = await tx.workflowStep.create({
              data: {
                ...fields,
                sequence: steps.length + 1,
                status: steps.some((s) => s.status === "CURRENT")
                  ? "PENDING"
                  : "CURRENT",
              },
            });
            return event("process", x.processId, step);
          }
          case "complete":
          case "return": {
            const s = await tx.workflowStep.findUnique({ where: { id: x.id } });
            check(s && s.status === "CURRENT" && r.act(s.targetRole));
            const { processId } = s;
            await active(processId);
            await tx.workflowStep.update({
              where: { id: s.id },
              data: {
                status: x.action === "return" ? "RETURNED" : "DONE",
                actedById: u.id,
                actedAt: new Date(),
              },
            });
            const pending = await tx.workflowStep.findMany({
              where: { processId, status: "PENDING" },
              orderBy: { sequence: "desc" },
            });
            if (x.action === "return") {
              for (const p of pending)
                await tx.workflowStep.update({
                  where: { id: p.id },
                  data: { sequence: p.sequence + 1 },
                });
              await tx.workflowStep.create({
                data: {
                  processId,
                  sequence: s.sequence + 1,
                  status: "CURRENT",
                  activity: "ACTION",
                  targetRole: "SACHBEARBEITER",
                  note: s.note,
                },
              });
            } else if (pending.length)
              await tx.workflowStep.update({
                where: { id: pending.at(-1)!.id },
                data: { status: "CURRENT" },
              });
            return event("process", processId, s);
          }
        }
      },
      { timeout: 30000 },
    );
    return NextResponse.json(result);
  } catch (e) {
    if (["P2002", "P2003", "P2025"].includes((e as { code: string }).code))
      return failure(Error("409"));
    return failure(e);
  }
}
