import "dotenv/config";
import { db, save, log, lock } from "./db";
import { roles } from "./rules";
async function seed() {
  await db.$transaction(
    async (tx) => {
      await lock(tx);
      if (await tx.user.count()) return;
      const units = await Promise.all(
        ["REF-102", "REG-Z"].map((code, i) =>
          tx.orgUnit.create({
            data: {
              code,
              name: i
                ? "Zentrale Registratur"
                : "Organisation und Digitalisierung",
            },
          }),
        ),
      );
      const users = await Promise.all(
        roles.map((role, i) =>
          tx.user.create({
            data: {
              name: [
                "Anna Weber",
                "Martin Keller",
                "Laura Schmidt",
                "Jonas Braun",
              ][i],
              role,
              orgUnitId: units[+(i > 1)].id,
              email: role.toLowerCase() + "@example.invalid",
            },
          }),
        ),
      );
      const nodes = new Map<string, number>();
      for (const row of [
        "1 Zentralverwaltung",
        "10 Organisation",
        "100 Verwaltungsmodernisierung",
        "1001 Digitalisierung",
        "10010 Elektronische Aktenführung",
        "1002 Beschaffung",
        "10020 IT-Beschaffung",
        "2 Haushalt und Personal",
        "21 Personal",
        "210 Personalentwicklung",
        "2101 Fortbildung",
        "21010 Schulungsmaßnahmen",
      ]) {
        const [code, ...a] = row.split(" ");
        nodes.set(
          code,
          (
            await tx.planNode.create({
              data: {
                code,
                name: a.join(" "),
                level: code.length,
                parentId: nodes.get(code.slice(0, -1)),
              },
            })
          ).id,
        );
      }
      const year = new Date().getFullYear();
      for (let i = 0; i < 3; i++) {
        const code = ["10010", "10020", "21010"][i];
        const file = await tx.file.create({
          data: {
            title: [
              "Einführung der elektronischen Akte",
              "Beschaffung mobiler Arbeitsplätze",
              "Fortbildungsplanung 2024",
            ][i],
            ref: code + "-" + (i === 2 ? 2024 : year) + "-001",
            planNodeId: nodes.get(code)!,
            orgUnitId: units[0].id,
            status: i === 2 ? "ZDA" : "ACTIVE",
            retentionYears: i === 2 ? 1 : 10,
            closedAt: i === 2 ? new Date("2024-12-31") : null,
            disposal: i === 0 ? "A" : i === 1 ? "B" : "V",
            confidentiality: i === 2 ? "VS_NFD" : "OPEN",
            resubmissionAt:
              i === 2 ? null : new Date(Date.now() + (i ? 7 : -2) * 86400000),
          },
        });
        await log(tx, users[2], "newFile", "file", file.id, file);
        const p = await tx.process.create({
          data: {
            fileId: file.id,
            title: [
              "Freigabe des Einführungskonzepts",
              "Angebotsprüfung und Vergabe",
              "Inhouse-Schulungen",
            ][i],
            ref: file.ref + " / V01",
            status: i === 2 ? "CLOSED" : "OPEN",
          },
        });
        await log(tx, users[0], "newProcess", "process", p.id, p);
        if (i < 2)
          for (const sequence of [1, 2]) {
            const done = !i && sequence === 1;
            const step = await tx.workflowStep.create({
              data: {
                sequence,
                processId: p.id,
                activity: sequence === 1 ? "ACTION" : "SIGN",
                targetRole: roles[sequence - 1],
                note:
                  sequence === 1
                    ? "Unterlagen prüfen"
                    : "Zur abschließenden Freigabe",
                status: done
                  ? "DONE"
                  : sequence === 1 || !i
                    ? "CURRENT"
                    : "PENDING",
                actedById: done ? users[0].id : null,
                actedAt: done ? new Date() : null,
              },
            });
            await log(tx, users[0], "append", "process", p.id, step);
          }
        const title = [
          "Einführungskonzept E-Akte",
          "Angebotsvergleich 2026",
          "Vermerk zur Projektbesprechung",
        ][i];
        const contentText = [
          "Die Einführung erfolgt in zwei Phasen. Im ersten Quartal startet der Pilotbetrieb im Referat 102.",
          "Für die Beschaffung wurden drei Angebote eingeholt. Die Auswertung erfolgt nach Wirtschaftlichkeit und Lieferzeit.",
          "Die nächste Sitzung findet im Januar statt. Bitte die Tagesordnung abstimmen.",
        ][i];
        const d = await tx.document.create({
          data: {
            title,
            ref: i === 2 ? "ENTWURF-001" : "DOK-" + year + "-00" + (i + 1),
            ownerId: users[0].id,
            processId: i === 2 ? null : p.id,
            contentText,
            confidentiality: "OPEN",
            direction: i === 1 ? "INCOMING" : "INTERNAL",
            currentVersion: i === 2 ? "1.0" : "2.0",
          },
        });
        for (let v = 1; v <= (i === 2 ? 1 : 2); v++) {
          const version = await tx.documentVersion.create({
            data: {
              documentId: d.id,
              version: v + ".0",
              note: title,
              authorId: users[0].id,
              ...(await save(
                Buffer.from(v === 1 && i !== 2 ? title : contentText),
                "text/plain",
              )),
            },
          });
          await log(
            tx,
            users[0],
            v === 1 ? "newDoc" : "version",
            "document",
            d.id,
            version,
          );
        }
      }
    },
    { timeout: 30000 },
  );
}
seed().finally(() => db.$disconnect());
