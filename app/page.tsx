"use client";
import { useState, useEffect, Fragment, ReactNode } from "react";
import {
  Files,
  Folder,
  FolderOpen,
  FileText,
  Inbox,
  AlarmClock,
  Search,
  ChevronDown,
  ChevronRight,
  Plus,
  Download,
  RefreshCw,
  ArrowUpDown,
  X,
  Check,
  CornerUpLeft,
  Menu,
  Copy,
  SlidersHorizontal,
  FilePenLine,
  Workflow,
  Archive,
  UserRound,
  PanelRight,
  ShieldCheck,
  BookOpen,
} from "lucide-react";
import type { Snapshot } from "./api/[...path]/route";
import { rights, roles } from "../rules";
import de from "../messages/de.json";
import en from "../messages/en.json";
import fr from "../messages/fr.json";
const langs = { de, en, fr };
type Lang = keyof typeof langs;
type Wire<T> = T extends Date
  ? string
  : T extends object
    ? { [K in keyof T]: Wire<T[K]> }
    : T;
type Data = Wire<Snapshot>;
type Kind = "file" | "process" | "document";
type Selection = { type: Kind; id: number };
type Row =
  Data["files"][number] | Data["processes"][number] | Data["documents"][number];
const icons = { file: Folder, process: Files, document: FileText };
const nav = {
  tasks: Inbox,
  drafts: FilePenLine,
  due: AlarmClock,
  all: FolderOpen,
};
const pick = (type: Kind, id: number) => ({ type, id });
const blob = (id: number) => "/api/blob?id=" + id;
export default function Page() {
  const [s, set] = useState<Data>(),
    [lang, L] = useState<Lang>("de"),
    [view, V] = useState("all"),
    [sel, S] = useState<Selection>(),
    [branch, B] = useState(0),
    [expanded, E] = useState<number[]>([]),
    [query, Q] = useState(""),
    [filter, F] = useState(""),
    [tab, T] = useState("preview"),
    [modal, M] = useState(""),
    [parent, P] = useState(0),
    [busy, H] = useState(false),
    [error, A] = useState(""),
    [sort, O] = useState(["", ""]),
    [drawer, D] = useState(""),
    [version, W] = useState(0),
    [activity, Y] = useState("ACTION");
  const t = (k: string) => langs[lang][k as keyof typeof de] || k;
  const date = (v: string | null, time = false) =>
    v
      ? new Intl.DateTimeFormat(lang, {
          dateStyle: "medium",
          ...(time ? { timeStyle: "short" as const } : { timeZone: "UTC" }),
        }).format(new Date(v))
      : "—";
  function fail(e: unknown) {
    A(
      (
        { 400: "invalid", 403: "denied", 409: "conflict" } as Record<
          string,
          string
        >
      )[String(e)] || "error",
    );
  }
  async function refresh(initial = false) {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (!res.ok) throw res.status;
    const data: Data = await res.json();
    if ("login" in data) {
      location.assign("/api/session/login");
      return;
    }
    set(data);
    if (initial) {
      const local = localStorage.getItem("locale");
      L(
        data.demo && ["en", "de", "fr"].includes(local || "")
          ? (local as Lang)
          : data.u.locale,
      );
      E(data.nodes.filter((n) => n.code.startsWith("1")).map((n) => n.id));
      S(data.files[0] ? pick("file", data.files[0].id) : undefined);
    }
  }
  useEffect(() => {
    refresh(true).catch(fail);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  function go(v: string, selection?: Selection, b = 0) {
    V(v);
    S(selection);
    B(b);
    Q("");
    F("");
    T(v === "tasks" ? "routing" : "preview");
    D(v === "tasks" && selection ? "right" : "");
    W(0);
    O(["", ""]);
    A("");
  }
  async function send(action: string, fields: FormData = new FormData()) {
    if (!s || busy) return;
    H(true);
    A("");
    fields.set("actor", String(s.u.id));
    fields.set("action", action);
    try {
      const res = await fetch("/api/action", {
        method: "POST",
        headers: { "x-akte": "1" },
        body: fields,
      });
      if (!res.ok) throw res.status;
      const { type, id } = await res.json();
      if (action === "locale") return;
      await refresh(action === "role");
      M("");
      if (action === "role") {
        V("all");
        B(0);
        Q("");
        F("");
        T("preview");
        D("");
        W(0);
      }
      if (
        action === "newFile" ||
        action === "newProcess" ||
        action === "filing"
      )
        go(type, pick(type, id));
      if (action === "newDoc") {
        if (!fields.has("processId")) go("drafts", pick(type, id));
        else {
          S(pick(type, id));
          T("preview");
          W(0);
        }
        D("right");
      }
      if (action === "version") {
        T("preview");
        W(0);
      }
      if (action === "node") {
        E([...expanded, parent]);
        go("all", undefined, id);
      }
      if (["complete", "return"].includes(action) && view === "tasks")
        go("tasks");
      if (action === "append") T("routing");
    } catch (e) {
      fail(e);
    } finally {
      H(false);
    }
  }
  function single(action: string, key: string, value: string) {
    const fd = new FormData();
    fd.set(key, value);
    void send(action, fd);
  }
  const alert = error && (
    <div role="alert">
      {t(error)}{" "}
      <button aria-label={t("cancel")} onClick={() => A("")}>
        <X />
      </button>
    </div>
  );
  if (!s)
    return (
      <main className="p-10">
        {error ? (
          <>
            {alert}
            <button onClick={() => location.reload()}>{t("retry")}</button>
          </>
        ) : (
          t("loading")
        )}
      </main>
    );
  const { u, files, processes, documents, steps, nodes, units } = s;
  const r = rights(u.role);
  const fileBy = (id?: number) => files.find((f) => f.id === id);
  const proc = (id?: number | null) => processes.find((p) => p.id === id);
  const node = (id?: number) => nodes.find((n) => n.id === id);
  const doc =
    sel?.type === "document"
      ? documents.find((d) => d.id === sel.id)
      : undefined;
  const p = proc(sel?.type === "process" ? sel.id : doc?.processId);
  const f = fileBy(sel?.type === "file" ? sel.id : p?.fileId);
  const item = doc || p || f;
  const active = f?.status === "ACTIVE",
    open = active && p?.status === "OPEN";
  const editable = r.edit && (!f || open || (!p && active));
  const available = processes.filter(
    (a) => a.status === "OPEN" && fileBy(a.fileId)?.status === "ACTIVE",
  );
  const tasks = available.filter((a) =>
    steps.some(
      (b) =>
        b.processId === a.id &&
        b.targetRole === u.role &&
        b.status === "CURRENT",
    ),
  );
  const drafts = documents.filter((a) => !a.processId);
  const due = files.filter((a) => a.status === "ACTIVE" && a.resubmissionAt);
  const lists = { all: files, tasks, drafts, due };
  const under = files.filter(
    (a) =>
      (!filter || filter === a.status) &&
      node(a.planNodeId)?.code.startsWith(node(branch)?.code || ""),
  );
  const search = !!query.trim();
  const hits = (rows: Row[]) =>
    rows.filter((a) =>
      [a.ref, a.title, "contentText" in a ? a.contentText : ""]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
    );
  const badge = (value: string) => (
    <span className={"badge " + value}>{t(value)}</span>
  );
  const overdue = (v: string | null) =>
    v && v.slice(0, 10) < new Date().toISOString().slice(0, 10);
  const add = (action: string, primary = true) => (
    <button
      className={primary ? "primary" : ""}
      onClick={() => {
        M(action);
        Y("ACTION");
        A("");
      }}
    >
      <Plus />
      {t(action)}
    </button>
  );
  const choose = (type: Kind, id: number) => {
    if (search && type === "document") {
      V(documents.find((a) => a.id === id)?.processId ? "process" : "drafts");
      B(0);
    }
    S(pick(type, id));
    W(0);
    T(view === "tasks" && !search ? "routing" : "preview");
    D("right");
  };
  const enter = (type: Kind, id: number) =>
    type === "document" ? choose(type, id) : go(type, pick(type, id));
  function tree(parentId: number | null): ReactNode {
    return nodes
      .filter((n) => n.parentId === parentId)
      .map((n) => {
        const has = nodes.some((a) => a.parentId === n.id),
          show = expanded.includes(n.id);
        return (
          <Fragment key={n.id}>
            <div
              className={"tree " + (branch === n.id ? "chosen" : "")}
              style={{ paddingLeft: 8 + (n.level - 1) * 12 }}
            >
              <button
                className="tiny"
                aria-label={n.name}
                aria-expanded={has ? show : undefined}
                disabled={!has}
                onClick={() =>
                  E(
                    show
                      ? expanded.filter((i) => i !== n.id)
                      : [...expanded, n.id],
                  )
                }
              >
                {has && (show ? <ChevronDown /> : <ChevronRight />)}
              </button>
              <button
                title={n.name}
                onClick={() => {
                  if (has && !show) E([...expanded, n.id]);
                  go("all", undefined, n.id);
                }}
              >
                <Folder />
                <span>
                  {n.code} {n.name}
                </span>
              </button>
              {r.registry && n.level < 5 && (
                <button
                  className="tiny"
                  title={t("node")}
                  onClick={() => {
                    P(n.id);
                    M("node");
                  }}
                >
                  <Plus />
                </button>
              )}
            </div>
            {show && tree(n.id)}
          </Fragment>
        );
      });
  }
  function table(type: Kind, rows: Row[], task = false) {
    const Icon = icons[type];
    const cols = [
      "title",
      ...(task
        ? ["activity", "note"]
        : type === "file"
          ? ["status", "resubmissionAt"]
          : type === "process"
            ? ["status", "updatedAt"]
            : ["direction", "currentVersion", "updatedAt"]),
    ];
    function val(row: Row, k: string) {
      const step = steps.find(
        (a) => a.processId === row.id && a.status === "CURRENT",
      );
      return String(
        (task && k === "activity"
          ? step?.activity
          : task && k === "note"
            ? step?.note
            : (row as unknown as Record<string, unknown>)[k]) ?? "",
      );
    }
    const sorted = sort[0]
      ? [...rows].sort(
          (a, b) =>
            val(a, sort[0]).localeCompare(val(b, sort[0]), lang, {
              numeric: true,
            }) * (sort[1] === "desc" ? -1 : 1),
        )
      : rows;
    return (
      <div className="gridbox">
        <table>
          <thead>
            <tr>
              {cols.map((k) => (
                <th key={k}>
                  <button
                    onClick={() =>
                      O([
                        k,
                        sort[0] === k && sort[1] === "asc" ? "desc" : "asc",
                      ])
                    }
                  >
                    {t(k)}
                    {sort[0] === k ? (
                      sort[1] === "asc" ? (
                        " ↑"
                      ) : (
                        " ↓"
                      )
                    ) : (
                      <ArrowUpDown />
                    )}
                  </button>
                </th>
              ))}
              <th><span className="sr-only">{t('details')}</span></th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((a) => (
              <tr
                key={a.id}
                className={
                  sel?.type === type && a.id === sel.id ? "selected" : ""
                }
                onClick={() => choose(type, a.id)}
              >
                {cols.map((k) => {
                  const v = val(a, k);
                  return (
                    <td key={k}>
                      {k === "title" ? (
                        <div className="rowtitle">
                          <Icon />
                          <div>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                enter(type, a.id);
                              }}
                            >
                              {a.title}
                            </button>
                            <small>
                              {a.ref}{" "}
                              {"confidentiality" in a &&
                                a.confidentiality === "VS_NFD" &&
                                badge("VS_NFD")}
                            </small>
                          </div>
                        </div>
                      ) : k === "status" || k === "activity" ? (
                        badge(v)
                      ) : k === "resubmissionAt" ? (
                        <span
                          title={overdue(v) ? t("overdue") : ""}
                          className={overdue(v) ? "late" : ""}
                        >
                          {date(v)}
                        </span>
                      ) : k === "updatedAt" ? (
                        date(v, true)
                      ) : k === "direction" ? (
                        t(v)
                      ) : (
                        v
                      )}
                    </td>
                  );
                })}
                <td>
                  <button
                    aria-label={t("details")}
                    onClick={(e) => {
                      e.stopPropagation();
                      enter(type, a.id);
                    }}
                  >
                    <ChevronRight />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <div className="empty">
            <Inbox />
            {t("empty")}
          </div>
        )}
      </div>
    );
  }
  const current =
    doc?.versions.find((v) => v.id === version) || doc?.versions[0];
  const metaFields = (a: Row) =>
    Object.entries(a)
      .filter(([k]) =>
        [
          "ref",
          "status",
          "retentionYears",
          "disposal",
          "confidentiality",
          "resubmissionAt",
          "direction",
          "currentVersion",
          "updatedAt",
          "orgUnitId",
        ].includes(k),
      )
      .map(([k, v]) => (
        <Fragment key={k}>
          <dt>{t(k)}</dt>
          <dd>
            {k === "orgUnitId"
              ? units.find((n) => n.id === v)?.code
              : k === "resubmissionAt" || k === "updatedAt"
                ? date(v ? String(v) : null, k === "updatedAt")
                : k === "status" || k === "confidentiality"
                  ? badge(String(v))
                  : ["disposal", "direction"].includes(k)
                    ? t(String(v))
                    : String(v)}
          </dd>
        </Fragment>
      ));
  function form(action: string) {
    const editing = ["file", "process", "document"].includes(action);
    const obj = editing ? item : undefined;
    function input(k: string, value: string | number = "", type = "text") {
      return (
        <label>
          {t(k)}
          <input type={type} name={k} defaultValue={value} />
        </label>
      );
    }
    function select(
      k: string,
      values: readonly string[] | [number, string][],
      value?: string | number,
    ) {
      return (
        <label>
          {t(k)}
          <select name={k} defaultValue={value}>
            {values.map((a) =>
              typeof a === "string" ? (
                <option key={a} value={a}>
                  {t(a)}
                </option>
              ) : (
                <option key={a[0]} value={a[0]}>
                  {a[1]}
                </option>
              ),
            )}
          </select>
        </label>
      );
    }
    const isFile = action === "newFile" || action === "file",
      isDoc = action === "newDoc" || action === "document";
    const signature = ["SIGN", "COSIGN"].includes(activity);
    const hidden = (k: string, v?: number) =>
      v ? <input type="hidden" name={k} value={v} /> : null;
    return (
      <form
        key={action + item?.ref}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void send(action, new FormData(e.currentTarget));
        }}
      >
        {hidden(
          "id",
          action === "rename"
            ? branch
            : ["close", "dispose", "reopen"].includes(action)
              ? f?.id
              : item?.id,
        )}
        {action === "node" && (
          <>
            {hidden("parentId", parent)}
            <small>
              {node(parent)?.name || t("root")} · {t("hint")}
            </small>
            {input("code", node(parent)?.code)}
            {input("name")}
          </>
        )}
        {action === "rename" && input("name", node(branch)?.name)}
        {action === "newFile" && (
          <>
            {select(
              "planNodeId",
              nodes
                .filter((a) => a.level >= 4)
                .map((a) => [a.id, a.code + " " + a.name] as [number, string]),
              branch,
            )}
            {select(
              "orgUnitId",
              units.map(
                (a) => [a.id, a.code + " · " + a.name] as [number, string],
              ),
            )}
          </>
        )}
        {action === "newProcess" && hidden("fileId", f?.id)}
        {(editing || isFile || isDoc || action === "newProcess") &&
          input("title", obj?.title)}
        {isFile && (
          <>
            {input(
              "retentionYears",
              editing ? f?.retentionYears : 10,
              "number",
            )}
            {select("disposal", ["A", "B", "V"], editing ? f?.disposal : "B")}
            {input(
              "resubmissionAt",
              editing ? f?.resubmissionAt?.slice(0, 10) : "",
              "date",
            )}
          </>
        )}
        {isDoc &&
          select(
            "direction",
            ["INCOMING", "OUTGOING", "INTERNAL"],
            editing ? doc?.direction : "INTERNAL",
          )}
        {(isFile || isDoc) &&
          select(
            "confidentiality",
            ["OPEN", "VS_NFD"],
            editing && obj && "confidentiality" in obj
              ? obj.confidentiality
              : f?.confidentiality,
          )}
        {action === "newDoc" &&
          view === "process" &&
          hidden("processId", p?.id)}
        {(action === "newDoc" || action === "version") && (
          <>
            <label>
              {t("body")}
              <textarea name="body" rows={4} />
            </label>
            <span>{t("or")}</span>
            <label className="upload">
              {t("upload")} · PDF, TXT, PNG, JPG, DOCX ≤ 20 MB
              <input
                type="file"
                accept=".pdf,.txt,.png,.jpg,.jpeg,.docx"
                name="upload"
                onChange={(e) => {
                  const el = e.currentTarget;
                  el.nextElementSibling!.textContent =
                    el.files?.[0]?.name || "";
                }}
              />
              <b />
            </label>
            {input("note")}
          </>
        )}
        {action === "filing" &&
          (available.length ? (
            select(
              "processId",
              available.map(
                (a) => [a.id, a.ref + " · " + a.title] as [number, string],
              ),
            )
          ) : (
            <p>{t("empty")}</p>
          ))}
        {action === "append" && (
          <>
            {hidden("processId", p?.id)}
            <label>
              {t("activity")}
              <select
                name="activity"
                value={activity}
                onChange={(e) => Y(e.target.value)}
              >
                {["ACTION", "COSIGN", "SIGN", "INFO", "MEDIA_BREAK"].map(
                  (k) => (
                    <option key={k} value={k}>
                      {t(k)}
                    </option>
                  ),
                )}
              </select>
            </label>
            {select(
              "targetRole",
              signature
                ? roles.filter((a) => a === "ADMIN" || a === "REFERATSLEITUNG")
                : roles,
            )}
            {input("note")}
          </>
        )}
        {["close", "reopen", "dispose"].includes(action) && (
          <p>
            {t("confirm")} · {f?.ref} · {t(f!.disposal)}
          </p>
        )}
        <div className="actions">
          {!editing && (
            <button
              type="button"
              onClick={() => {
                M("");
                A("");
              }}
            >
              {t("cancel")}
            </button>
          )}
          <button
            className="primary"
            disabled={busy || (action === "filing" && !available.length)}
          >
            <Check />
            {t(editing ? "save" : action)}
          </button>
        </div>
      </form>
    );
  }
  const related = processes.filter((a) => a.fileId === f?.id);
  const docs = documents.filter((a) => a.processId === p?.id);
  const timeline = steps.filter((a) => a.processId === p?.id);
  const logRows = s.logs.filter(
    (l) => !sel || (l.entityType === sel.type && l.entityId === sel.id),
  );
  const dueDate = new Date(f?.closedAt || 0);
  dueDate.setUTCFullYear(dueDate.getUTCFullYear() + (f?.retentionYears || 0));
  const overview = view === "all" || view === "due";
  const title = search
    ? t("results")
    : view === "file"
      ? f?.title
      : view === "process"
        ? p?.title
        : node(branch)?.name || t(view);
  const count = overview
    ? view === "due"
      ? due.length
      : under.length
    : view === "drafts"
      ? drafts.length
      : view === "tasks"
        ? tasks.length
        : null;
  const root = () => go("all");
  return (
    <>
      <div className="stripe" />
      <header>
        <button
          aria-label={t("desk")}
          className="mobile"
          disabled={!!modal}
          onClick={() => D("left")}
        >
          <Menu />
        </button>
        <button className="brand" disabled={!!modal} onClick={root}>
          <span>
            <BookOpen />
          </span>
          E-Akte Bund
        </button>
        <b className="tenant">
          {units.find((n) => n.id === u.orgUnitId)?.code}
        </b>
        <div className="search">
          <Search />
          <input
            disabled={!!modal}
            placeholder={t("search")}
            aria-label={t("search")}
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          {query && (
            <button aria-label={t("cancel")} onClick={() => Q("")}>
              <X />
            </button>
          )}
        </div>
        {r.registry && (
          <a
            className="export"
            href="/api/export/xdomea"
            onClick={() => setTimeout(() => refresh().catch(fail), 1000)}
          >
            <Download /> XDOMEA 3.0 XML
          </a>
        )}
        <div className="person">
          <i>
            {u.name
              .split(" ")
              .map((a) => a[0])
              .join("")}
          </i>
          <div>
            <strong>{u.name}</strong>
            <small>{t(u.role)}</small>
          </div>
          {s.demo && (
            <>
              <ChevronDown />
              <select
                disabled={busy || !!modal}
                aria-label={t("targetRole")}
                value={u.role}
                onChange={(e) => single("role", "role", e.target.value)}
              >
                {s.users.map((a) => (
                  <option key={a.role} value={a.role}>
                    {a.name} · {t(a.role)}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        {s.interactive && (
          <a href="/api/session/logout">
            {{ de: "Abmelden", en: "Sign out", fr: "Déconnexion" }[lang]}
          </a>
        )}
        <div className="langs">
          {(["de", "en", "fr"] as const).map((k) => (
            <button
              disabled={busy}
              key={k}
              className={lang === k ? "on" : ""}
              onClick={() => {
                L(k);
                localStorage.setItem("locale", k);
                single("locale", "locale", k);
              }}
            >
              {k.toUpperCase()}
            </button>
          ))}
        </div>
      </header>
      <div className="workspace">
        {drawer && <div className="shade" onClick={() => D("")} />}
        <aside aria-label={t('desk')} className={drawer === "left" ? "visible" : ""}>
          <h4>{t("desk")}</h4>
          {Object.entries(nav).map(([k, Icon]) => (
            <button
              key={k}
              className={
                "nav " + (view === k && !branch && !search ? "chosen" : "")
              }
              onClick={() => {
                const row = lists[k as keyof typeof lists][0];
                go(
                  k,
                  row
                    ? pick(
                        k === "tasks"
                          ? "process"
                          : k === "drafts"
                            ? "document"
                            : "file",
                        row.id,
                      )
                    : undefined,
                );
              }}
            >
              <Icon />
              {t(k)}
              <b>{lists[k as keyof typeof lists].length}</b>
            </button>
          ))}
          <hr />
          <h4>
            {t("plan")}
            {r.registry && (
              <button
                title={t("node")}
                onClick={() => {
                  P(0);
                  M("node");
                }}
              >
                <Plus />
              </button>
            )}
          </h4>
          {tree(null)}
          {r.admin && (
            <>
              <hr />
              <button
                className="nav"
                onClick={() => {
                  go("all");
                  T("audit");
                  D("right");
                }}
              >
                <ShieldCheck />
                {t("audit")}
              </button>
            </>
          )}
        </aside>
        <main>
          <div className="crumb">
            <button onClick={root}>{t("plan")}</button>
            {(branch || (f && (view === "file" || view === "process"))) &&
            !search ? (
              <>
                <ChevronRight />
                <button
                  onClick={() => go("all", undefined, branch || f!.planNodeId)}
                >
                  {node(branch || f?.planNodeId)?.code}
                </button>
              </>
            ) : null}
            {!search && (view === "file" || view === "process") && f ? (
              <>
                <ChevronRight />
                <button onClick={() => go("file", pick("file", f.id))}>
                  {f.ref}
                </button>
                {view === "process" && (
                  <>
                    {" "}
                    <ChevronRight />
                    {p?.ref.split(" / ")[1]}
                  </>
                )}
              </>
            ) : (
              <>
                <ChevronRight />
                {search ? t("results") : t(view)}
              </>
            )}
            <button
              className="inspect"
              aria-label={t("details")}
              onClick={() => D("right")}
            >
              <PanelRight />
            </button>
          </div>
          <div className="heading">
            <h1>
              {title} {!search && count !== null && <sup>{count}</sup>}
            </h1>
            <div className="actions">
              {!search &&
                (view === "all" && r.registry ? (
                  <>
                    {!!branch && (
                      <button onClick={() => M("rename")}>{t("rename")}</button>
                    )}
                    {add("newFile")}
                  </>
                ) : view === "file" && active && r.edit ? (
                  add("newProcess")
                ) : r.edit &&
                  (view === "drafts" || (view === "process" && open)) ? (
                  add("newDoc")
                ) : null)}
            </div>
          </div>
          {!modal && alert}
          {search ? (
            (["file", "process", "document"] as const).map((type, i) => (
              <Fragment key={type}>
                <h3>{t(type)}</h3>
                {table(type, hits([files, processes, documents][i]))}
              </Fragment>
            ))
          ) : (
            <>
              {(view === "file" || view === "process") && f && (
                <section className="summary">
                  <strong>{f.ref}</strong>
                  {badge(f.status)}
                  {badge(f.confidentiality)}
                  <span>
                    {t("retentionYears")} · {f.retentionYears}
                  </span>
                  {t(f.disposal)}
                  {r.registry && (
                    <div className="actions">
                      {(active
                        ? ["close"]
                        : f.status === "ZDA"
                          ? [
                              "reopen",
                              ...(dueDate <= new Date() ? ["dispose"] : []),
                            ]
                          : []
                      ).map((k) => (
                        <button key={k} onClick={() => M(k)}>
                          <Archive />
                          {t(k)}
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}
              <div className="bar">
                {view === "all" ? (
                  <label>
                    <SlidersHorizontal />
                    <select
                      aria-label={t("filter")}
                      value={filter}
                      onChange={(e) => {
                        F(e.target.value);
                        S(undefined);
                      }}
                    >
                      <option value="">{t("filter")}</option>
                      {["ACTIVE", "ZDA", "AUSSONDERUNG", "ARCHIVED"].map(
                        (k) => (
                          <option key={k} value={k}>
                            {t(k)}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                ) : (
                  <h3>
                    {t(
                      view === "file"
                        ? "processes"
                        : view === "process" || view === "drafts"
                          ? "documents"
                          : view === "due"
                            ? "all"
                            : "activity",
                    )}
                  </h3>
                )}
                <button
                  title={t("refresh")}
                  onClick={() => refresh().catch(fail)}
                >
                  <RefreshCw />
                </button>
              </div>
              {overview
                ? table("file", view === "due" ? due : under)
                : view === "file"
                  ? table("process", related)
                  : view === "tasks"
                    ? table("process", tasks, true)
                    : table("document", view === "drafts" ? drafts : docs)}
            </>
          )}
        </main>
        <aside aria-label={t('details')} className={"right " + (drawer === "right" ? "visible" : "")}>
          <div className="tabs">
            {[
              "preview",
              "metadata",
              "routing",
              ...(r.admin ? ["audit"] : []),
            ].map((k) => (
              <button
                key={k}
                className={tab === k ? "on" : ""}
                onClick={() => T(k)}
              >
                {t(k)}
              </button>
            ))}
          </div>
          <div className="detail">
            {item && sel && (
              <>
                <div className="kind">
                  {sel.type === "file" ? (
                    <FolderOpen />
                  ) : sel.type === "process" ? (
                    <Files />
                  ) : (
                    <FileText />
                  )}
                  {t(sel.type)} · {item.ref}
                </div>
                <h2>{item.title}</h2>
              </>
            )}
            {!item && tab !== "audit" && (
              <div className="empty">{t("select")}</div>
            )}
            {tab === "preview" && item && sel && (
              <>
                {!doc && (
                  <>
                    <button
                      className="open"
                      onClick={() => enter(sel.type, item.id)}
                    >
                      {t("details")} <ChevronRight />
                    </button>
                    <dl>{metaFields(item)}</dl>
                    <hr />
                    <h3>
                      {t(p ? "documents" : "processes")}{" "}
                      <sup>{p ? docs.length : related.length}</sup>
                    </h3>
                    {(p ? docs : related).map((a) => (
                      <button
                        key={a.id}
                        className="linkrow"
                        onClick={() => enter(p ? "document" : "process", a.id)}
                      >
                        <FileText />
                        <span>
                          {a.title}
                          <small>{a.ref}</small>
                        </span>
                        <ChevronRight />
                      </button>
                    ))}
                  </>
                )}
                {doc && current && (
                  <>
                    <div className="actions">
                      {!doc.processId && r.edit && (
                        <button className="primary" onClick={() => M("filing")}>
                          {t("filing")}
                        </button>
                      )}
                      <a href={blob(current.id) + "&download=1"}>
                        <Download />
                        {t("download")}
                      </a>
                    </div>
                    {current.mimeType.startsWith("image/") ? (
                      <img
                        className="preview"
                        src={blob(current.id)}
                        alt={doc.title}
                      />
                    ) : ["application/pdf", "text/plain"].includes(
                        current.mimeType,
                      ) ? (
                      <iframe
                        className="preview"
                        title={doc.title}
                        src={blob(current.id)}
                      />
                    ) : null}
                    <h3>{t("versions")}</h3>
                    {editable && add("version", false)}
                    {doc.versions.map((v) => (
                      <button
                        key={v.id}
                        className={
                          "linkrow " + (current.id === v.id ? "chosen" : "")
                        }
                        onClick={() => W(v.id)}
                      >
                        <b>{v.version}</b>
                        <span>
                          {v.author.name} · {date(v.createdAt, true)}
                          <small>{v.note}</small>
                          <small title={v.sha256}>
                            SHA-256 · {v.sha256.slice(0, 16)}…
                          </small>
                        </span>
                      </button>
                    ))}
                  </>
                )}
              </>
            )}
            {tab === "metadata" &&
              sel &&
              item &&
              (editable || (!p && !doc && active && r.registry) ? (
                form(sel.type)
              ) : (
                <dl>{metaFields(item)}</dl>
              ))}
            {tab === "routing" &&
              item &&
              (!p ? (
                <>
                  <h3>{t("processes")}</h3>
                  {related.map((a) => (
                    <button
                      className="linkrow"
                      key={a.id}
                      onClick={() => {
                        go("process", pick("process", a.id));
                        T("routing");
                        D("right");
                      }}
                    >
                      <Workflow />
                      {a.title}
                    </button>
                  ))}
                  {!related.length && t("empty")}
                </>
              ) : (
                <>
                  {!timeline.length && <p>{t("empty")}</p>}
                  {timeline.map((a) => (
                    <div key={a.id} className="step">
                      <i>{a.sequence}</i>
                      {badge(a.status)}
                      <h3>{t(a.activity)}</h3>
                      <p>{t(a.targetRole)}</p>
                      <small>
                        {a.note} {a.actedAt && date(a.actedAt, true)}
                      </small>
                      {open &&
                        a.status === "CURRENT" &&
                        r.act(a.targetRole) && (
                          <div className="actions">
                            <button
                              disabled={busy}
                              className="primary"
                              onClick={() =>
                                single("complete", "id", String(a.id))
                              }
                            >
                              <Check />
                              {t(
                                ["SIGN", "COSIGN"].includes(a.activity)
                                  ? "sign"
                                  : "complete",
                              )}
                            </button>
                            <button
                              disabled={busy}
                              onClick={() =>
                                single("return", "id", String(a.id))
                              }
                            >
                              <CornerUpLeft />
                              {t("return")}
                            </button>
                          </div>
                        )}
                    </div>
                  ))}
                  {open && r.edit && add("append")}
                </>
              ))}
            {tab === "audit" && r.admin && (
              <>
                <h3>
                  <ShieldCheck />
                  {t(s.valid ? "valid" : "broken")}
                </h3>
                {!logRows.length && t("empty")}
                {logRows.map((a) => (
                  <section className="log" key={a.id}>
                    <strong>
                      {t(a.action)} · {a.actorLabel}
                    </strong>
                    <small>{date(a.createdAt, true)}</small>
                    <button
                      title={t("copy") + " · " + a.entryHash}
                      onClick={() =>
                        navigator.clipboard.writeText(a.entryHash).catch(fail)
                      }
                    >
                      <Copy />
                      {a.entryHash.slice(0, 18)}…
                    </button>
                  </section>
                ))}
              </>
            )}
          </div>
        </aside>
      </div>
      {modal && (
        <div
          className="overlay"
          onKeyDown={(e) => {
            if (e.key === "Escape") M("");
          }}
        >
          <section role="dialog" aria-label={t(modal)} aria-modal="true">
            <h2>
              {t(modal)}
              <button aria-label={t("cancel")} onClick={() => M("")}>
                <X />
              </button>
            </h2>
            {alert}
            {form(modal)}
          </section>
        </div>
      )}
    </>
  );
}
