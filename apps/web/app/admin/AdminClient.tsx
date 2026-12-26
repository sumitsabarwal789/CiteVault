"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, fetchHealth, type AdminOverview, type Health } from "@/lib/api";
import { formatSize } from "@/lib/format";
import { AnswersChart } from "./AnswersChart";

const PERIODS = [7, 30, 90];
const OPERATION: Record<string, string> = { chat: "Answers", embed: "Search and indexing" };
const SIGN_IN: Record<string, string> = { password: "Password", github: "GitHub", google: "Google" };

const number = (n: number) => n.toLocaleString();
const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const dateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const duration = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

interface Service {
  name: string;
  ok: boolean;
  detail: string;
}

function services(health: Health | null, llm: AdminOverview["llm"]): Service[] {
  const check = (name: string, key: keyof Health["checks"]): Service => {
    const c = health?.checks[key];
    return { name, ok: c?.status === "ok", detail: c ? (c.status === "ok" ? "Working" : (c.error ?? "Not responding")) : "Couldn't check" };
  };
  const list = [check("Database", "postgres"), check("Queue", "redis"), check("File storage", "storage")];
  if (llm.cloud) list.push({ name: "Cloud model", ok: llm.cloud.keySet, detail: llm.cloud.keySet ? `API key set for ${llm.cloud.model}` : "No API key" });
  if (llm.ollama) {
    const { status, missing } = llm.ollama;
    list.push({
      name: "Ollama",
      ok: status === "ok",
      detail: status === "ok" ? "Working" : status === "missing" ? `Not downloaded: ${missing.join(", ")}` : "Not reachable",
    });
  }
  return list;
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      <p className="mt-1 text-xs text-zinc-500">{note}</p>
    </div>
  );
}

function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {note && <p className="text-xs text-zinc-500">{note}</p>}
      </div>
      <div className="rounded-lg border border-zinc-200 p-4">{children}</div>
    </section>
  );
}

function Table({ columns, children }: { columns: { label: string; right?: boolean }[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-zinc-500">
          <tr>
            {columns.map((c) => (
              <th key={c.label} className={`pr-4 pb-2 font-normal whitespace-nowrap last:pr-0 ${c.right ? "text-right" : ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const ROW = "border-t border-zinc-100 align-top [&>td]:py-2 [&>td]:pr-4 [&>td:last-child]:pr-0";
const NUM = "text-right whitespace-nowrap tabular-nums";

function Allowance({ used, limit }: { used: number; limit: number }) {
  const percent = Math.min(100, (used / limit) * 100);
  return (
    <span title={`${number(used)} of ${number(limit)} tokens`} className={percent >= 90 ? "font-medium text-red-700" : ""}>
      {used > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`}
    </span>
  );
}

export function AdminClient() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  const load = useCallback(async (period: number) => {
    const request = ++latest.current;
    try {
      const [overview, status] = await Promise.all([
        api<AdminOverview>(`/v1/admin/overview?days=${period}`),
        fetchHealth().catch(() => null),
      ]);
      if (request !== latest.current) return; // a newer period was picked meanwhile
      setData(overview);
      setHealth(status);
      setError(null);
    } catch (err) {
      if (request !== latest.current) return;
      if (err instanceof ApiError && err.status === 401) {
        window.location.href = "/login?returnTo=/admin";
        return;
      }
      if (err instanceof ApiError && err.status === 403) setData(null);
      setError((err as Error).message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(30);
  }, [load]);

  function show(period: number) {
    setDays(period);
    setLoading(true);
    void load(period);
  }

  const alert = error && (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
      {error}
    </p>
  );
  if (!data) return alert || <p className="text-sm text-zinc-500">Loading…</p>;

  const { totals, llm, limits } = data;
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={days === p}
            onClick={() => show(p)}
            className={`rounded-md border px-3 py-1 ${days === p ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 hover:bg-zinc-50"}`}
          >
            {p} days
          </button>
        ))}
        <button type="button" onClick={() => show(days)} disabled={loading} className="ml-auto text-zinc-600 hover:text-zinc-900 disabled:opacity-50">
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      {alert}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Tile label="Users" value={number(totals.users)} note={`${number(totals.newUsers)} new in ${data.days} days`} />
        <Tile label="Documents" value={number(totals.documents)} note={`${number(totals.newDocuments)} new in ${data.days} days`} />
        <Tile label="Storage used" value={formatSize(totals.storageBytes)} note="Uploaded files" />
        <Tile label="Answers" value={number(totals.answers)} note={`Last ${data.days} days`} />
        <Tile label="Tokens used" value={number(totals.tokens)} note={`Last ${data.days} days`} />
        <Tile label="Failed model requests" value={number(totals.failedRequests)} note={`Last ${data.days} days`} />
      </div>

      <Panel title="Services">
        <ul className="grid gap-3 text-sm sm:grid-cols-2">
          {services(health, llm).map((s) => (
            <li key={s.name} className="flex items-baseline gap-2">
              <span aria-hidden="true" className={s.ok ? "text-emerald-800" : "text-red-700"}>
                {s.ok ? "✓" : "✕"}
              </span>
              <span className="min-w-0">
                <span className="font-medium">{s.name}</span>
                <span className={`block text-xs break-words ${s.ok ? "text-zinc-500" : "text-red-700"}`}>{s.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Documents that need attention" note="Failed, or still waiting after 15 minutes.">
        {data.problems.length === 0 ? (
          <p className="text-sm text-zinc-500">None right now.</p>
        ) : (
          <Table columns={[{ label: "Document" }, { label: "Owner" }, { label: "Problem" }, { label: "Since", right: true }]}>
            {data.problems.map((d) => (
              <tr key={d.id} className={ROW}>
                <td className="font-medium break-words">{d.title}</td>
                <td className="text-zinc-600">{d.email}</td>
                <td className="text-red-700">{d.status === "failed" ? (d.error ?? "Failed") : d.status === "pending" ? "Stuck in the queue" : "Stuck processing"}</td>
                <td className={NUM}>{dateTime(d.updatedAt)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel title="Answers per day" note="Days start at midnight UTC.">
        {totals.answers === 0 ? <p className="text-sm text-zinc-500">No answers in the last {data.days} days.</p> : <AnswersChart daily={data.daily} />}
      </Panel>

      <Panel title="Model usage" note={`Last ${data.days} days.`}>
        {data.models.length === 0 ? (
          <p className="text-sm text-zinc-500">No model requests in the last {data.days} days.</p>
        ) : (
          <Table
            columns={[
              { label: "Model" },
              { label: "Used for" },
              { label: "Requests", right: true },
              { label: "Failed", right: true },
              { label: "Tokens in", right: true },
              { label: "Tokens out", right: true },
              { label: "Typical time", right: true },
            ]}
          >
            {data.models.map((m) => (
              <tr key={`${m.provider}/${m.model}/${m.operation}`} className={ROW}>
                <td className="font-medium">{m.model ?? m.provider}</td>
                <td className="text-zinc-600">{OPERATION[m.operation] ?? m.operation}</td>
                <td className={NUM}>{number(m.requests)}</td>
                <td className={`${NUM} ${m.failed ? "text-red-700" : ""}`}>{number(m.failed)}</td>
                <td className={NUM}>{number(m.promptTokens)}</td>
                <td className={NUM}>{number(m.completionTokens)}</td>
                <td className={NUM}>{m.medianLatencyMs === null ? "–" : duration(m.medianLatencyMs)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel
        title="Users"
        note={`${data.users.length < totals.users ? `The ${data.users.length} most recently active. ` : ""}Daily limits reset at midnight UTC.`}
      >
        <Table
          columns={[
            { label: "User" },
            { label: "Joined" },
            { label: "Last active" },
            { label: "Documents", right: true },
            { label: "Answers", right: true },
            { label: "Chat limit used", right: true },
            { label: "Processing limit used", right: true },
          ]}
        >
          {data.users.map((u) => (
            <tr key={u.id} className={ROW}>
              <td>
                <span className="font-medium">{u.email}</span>
                <span className="block text-xs text-zinc-500">
                  {[u.displayName, u.signIn.map((s) => SIGN_IN[s] ?? s).join(", ") || "No sign-in method"].filter(Boolean).join(" · ")}
                </span>
              </td>
              <td className="whitespace-nowrap">{date(u.createdAt)}</td>
              <td className="whitespace-nowrap">{u.lastActiveAt ? dateTime(u.lastActiveAt) : "Never"}</td>
              <td className={NUM}>
                {number(u.documents)}
                {u.documents > 0 && <span className="block text-xs text-zinc-500">{formatSize(u.storageBytes)}</span>}
              </td>
              <td className={NUM}>{number(u.answers)}</td>
              <td className={NUM}>
                <Allowance used={u.generationTokensToday} limit={limits.generation} />
              </td>
              <td className={NUM}>
                <Allowance used={u.embeddingTokensToday} limit={limits.embedding} />
              </td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}
