import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
type RecordFile = Prisma.FileGetPayload<{
  include: { processes: { include: { documents: true } } };
}>;
function wrap(key: string, value: string) {
  return "<xdomea:" + key + ">" + value + "</xdomea:" + key + ">";
}
function tag(key: string, v: unknown) {
  return wrap(
    key,
    String(v)
      .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&apos;"),
  );
}
function base(
  x: { ref: string; title: string; id: number },
  kind: string,
  note = "",
) {
  const id = createHash("sha256")
    .update(
      (process.env.XDOMEA_SENDER || "E-Akte Bund") + ":" + kind + ":" + x.id,
    )
    .digest("hex");
  const uuid = [
    id.slice(0, 8),
    id.slice(8, 12),
    "8" + id.slice(13, 16),
    "a" + id.slice(17, 20),
    id.slice(20, 32),
  ].join("-");
  return (
    wrap("Identifikation", tag("ID", uuid)) +
    wrap(
      "AllgemeineMetadaten",
      tag("Betreff", x.title) +
        tag("Kennzeichen", x.ref) +
        (note ? tag("Bemerkung", note) : ""),
    )
  );
}
export function exportXml(files: RecordFile[]) {
  if (!files.length) throw Error("409");
  const contact = (name: string) => wrap("Institution", tag("Name", name));
  const head =
    tag("ProzessID", randomUUID()) +
    wrap("Nachrichtentyp", "<code>0401</code>") +
    tag("Erstellungszeitpunkt", new Date().toISOString()) +
    wrap("Absender", contact(process.env.XDOMEA_SENDER || "E-Akte Bund")) +
    wrap("Empfaenger", contact(process.env.XDOMEA_RECIPIENT || "Demoarchiv")) +
    tag("Importbestaetigung", 1) +
    tag("Empfangsbestaetigung", 0);
  return (
    '<?xml version="1.0" encoding="UTF-8"?><xdomea:Abgabe.Abgabe.0401 xmlns:xdomea="urn:xoev-de:xdomea:schema:3.0.0">' +
    wrap("Kopf", head) +
    files
      .map((f) => {
        const archive =
          wrap("Aufbewahrungsdauer", tag("AnzahlJahre", f.retentionYears)) +
          wrap(
            "Aussonderungsart",
            wrap("Aussonderungsart", "<code>" + f.disposal + "</code>"),
          );
        const children = f.processes
          .map((p) =>
            wrap(
              "Vorgang",
              base(p, "process") +
                p.documents
                  .map((d) =>
                    wrap(
                      "Dokument",
                      base(
                        d,
                        "document",
                        d.currentVersion + " " + (d.contentText || ""),
                      ),
                    ),
                  )
                  .join(""),
            ),
          )
          .join("");
        return wrap(
          "Schriftgutobjekt",
          wrap(
            "Akte",
            base(f, "file", f.status) +
              wrap("ArchivspezifischeMetadaten", archive) +
              (children ? wrap("Akteninhalt", children) : ""),
          ),
        );
      })
      .join("") +
    "</xdomea:Abgabe.Abgabe.0401>"
  );
}
