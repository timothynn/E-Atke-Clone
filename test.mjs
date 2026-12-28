import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const baseURL = "http://127.0.0.1:3318";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const l = (s) => page.locator(s);
  const state = async () => (await page.request.get("/api/state")).json();
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const role = async (value) => {
    const done = page.waitForResponse((res) =>
      res.url().endsWith("/api/state"),
    );
    await l(".person select").selectOption(value);
    await done;
    await page.waitForFunction(
      (v) =>
        document.querySelector(".person select")?.value === v &&
        !document.querySelector(".person select").disabled,
      value,
    );
  };
  await page.goto("/");
  await l("tbody tr").first().waitFor();
  if (process.env.WORK) {
    await page.addScriptTag({
      path: process.env.WORK + "/node_modules/axe-core/axe.min.js",
    });
    const violations = await page.evaluate(async () =>
      (await window.axe.run()).violations.map((v) => [
        v.id,
        v.impact,
        v.nodes.map((n) => n.target),
      ]),
    );
    console.log("Accessibility", JSON.stringify(violations));
    assert(!violations.some((v) => ["critical", "serious"].includes(v[1])));
  }

  page.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url());
  });

  await button("DE");
  await l("html[lang=de]").waitFor();
  await l(".bar select").selectOption("ACTIVE");
  await button("FR");
  await l("html[lang=fr]").waitFor();
  assert.equal(await l(".bar select").inputValue(), "ACTIVE");
  await button("EN");
  await l(".langs button:enabled").first().waitFor();
  await page.reload();
  await l("html[lang=en]").waitFor();
  assert.equal((await state()).u.locale, "en");
  async function post(fields, status = 200) {
    const res = await page.request.post("/api/action", {
      headers: { "x-akte": "1" },
      multipart: { actor: String((await state()).u.id), ...fields },
    });
    assert.equal(res.status(), status, JSON.stringify(fields));
    return res.json();
  }
  const officer = "SACHBEARBEITER",
    head = "REFERATSLEITUNG";
  const title = "Test & <Export> " + Date.now();
  await post({ action: "node", code: "9", name: title }, 403);
  const sig = (await state()).steps.find(
    (a) => a.status === "CURRENT" && a.targetRole === head,
  );
  if (sig) await post({ action: "complete", id: sig.id }, 403);
  assert.equal((await page.request.get("/api/export/xdomea")).status(), 403);
  await role("REGISTRATUR");
  assert.equal(await l(".nav b").first().innerText(), "0");
  const node = (await state()).nodes.find((n) => n.level === 5);
  const file = await post({
    action: "newFile",
    title,
    orgUnitId: (await state()).units.find((a) => a.code === "REF-102").id,
    planNodeId: node.id,
    retentionYears: "0",
    disposal: "A",
    confidentiality: "OPEN",
    resubmissionAt: "",
  });
  await role(officer);
  const processRow = await post({
    action: "newProcess",
    title,
    fileId: file.id,
  });
  const processId = processRow.id;
  await l(".nav").nth(1).click();
  await button("New document");
  await l("input[name=title]").fill(title);
  await l("input[type=file]").setInputFiles({
    name: "file.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(title),
  });
  await l("form .primary").click();
  await l("iframe").waitFor();
  await page.frameLocator("iframe").getByText(title, { exact: true }).waitFor();
  let draft = (await state()).documents.find((a) => a.title === title);
  assert.equal(
    draft.versions[0].sha256,
    createHash("sha256").update(title).digest("hex"),
  );
  await button("New version");
  await l("textarea").fill("Version Two");
  await l("form .primary").click();
  await page.frameLocator("iframe").getByText("Version Two").waitFor();
  await button("File draft");
  await l("form select").selectOption(String(processId));
  await l("form .primary").click();
  await l(".kind").filter({ hasText: "DOK-" }).waitFor();
  draft = (await state()).documents.find((a) => a.title === title);
  assert.equal(draft.processId, processId);
  assert.equal(draft.versions.length, 2);
  if (process.env.WORK) {
    for (const ext of ["jpg", "png", "docx", "pdf"]) {
      const buffer =
        ext === "pdf"
          ? await page.pdf()
          : ext === "docx"
            ? (await import("node:fs")).readFileSync(
                process.env.WORK + "/fixture.docx",
              )
            : await page.screenshot({ type: ext === "jpg" ? "jpeg" : "png" });
      await button("New version");
      await l("input[type=file]").setInputFiles({
        name: "fixture." + ext,
        mimeType: "application/octet-stream",
        buffer,
      });
      await l("form .primary").click();
      await l(".overlay").waitFor({ state: "hidden" });
      const v = (await state()).documents.find((a) => a.id === draft.id)
        .versions[0];
      assert.equal(v.sha256, createHash("sha256").update(buffer).digest("hex"));
      assert.deepEqual(
        await (await page.request.get("/api/blob?id=" + v.id)).body(),
        buffer,
      );
      if (ext === "jpg" || ext === "png")
        await page.waitForFunction(
          () => document.querySelector("img.preview")?.naturalWidth > 0,
        );
      if (ext === "pdf") await l("iframe.preview").waitFor();
      if (ext === "docx") assert.equal(await l("iframe.preview").count(), 0);
    }
    await post(
      {
        action: "version",
        id: draft.id,
        upload: {
          name: "bad.png",
          mimeType: "image/png",
          buffer: Buffer.from("invalid"),
        },
      },
      400,
    );
  }
  await post({
    action: "append",
    activity: "ACTION",
    targetRole: officer,
    processId,
  });
  await post({
    action: "append",
    activity: "SIGN",
    targetRole: head,
    processId,
  });
  const current = async () =>
    (await state()).steps.find(
      (a) => a.processId === processId && a.status === "CURRENT",
    );
  await post({ action: "complete", id: (await current()).id });
  assert.equal((await current()).targetRole, head);
  await role(head);
  await l(".nav").first().click();
  await l("tbody tr").filter({ hasText: title }).locator("td").nth(1).click();
  await button("Return");
  await l(".detail h2").waitFor({ state: "hidden" });
  assert.equal((await current()).targetRole, officer);
  await role("ADMIN");
  await post({ action: "complete", id: (await current()).id });
  await post({ action: "close", id: file.id });
  await post({ action: "newProcess", fileId: file.id, title }, 403);
  await post({ action: "reopen", id: file.id });
  await post({ action: "close", id: file.id });
  await post({ action: "dispose", id: file.id });
  const download = page.waitForEvent("download");
  await l(".export").click();
  const xml = await (await (await download).createReadStream()).toArray();
  assert(
    await page.evaluate(
      ([text, title]) => {
        const d = new DOMParser().parseFromString(text, "application/xml");
        return (
          !d.querySelector("parsererror") &&
          d.documentElement.namespaceURI ===
            "urn:xoev-de:xdomea:schema:3.0.0" &&
          d.documentElement.textContent.includes(title)
        );
      },
      [Buffer.concat(xml).toString(), title],
    ),
  );
  const admin = await state();
  if (process.env.WORK)
    (await import("node:fs")).writeFileSync(
      process.env.WORK + "/export.xml",
      Buffer.concat(xml),
    );
  assert(admin.valid);
  assert.equal(admin.logs[0].action, "export");
  await page.setViewportSize({ width: 390, height: 844 });
  await l(".mobile").click();
  await l("aside.visible").waitFor();
  assert.deepEqual(errors, []);
  console.log("Passed");
} finally {
  await browser.close();
}
