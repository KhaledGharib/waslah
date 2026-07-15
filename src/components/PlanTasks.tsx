"use client";

import { useState } from "react";
import { APPS } from "@/lib/apps";

type ExecStatus = "applied" | "skipped" | "failed" | "preview";
type ExecResult = { status: ExecStatus; message: string; detail?: string };
type Action = { kind: string; [k: string]: unknown };
type Task = {
  id: string;
  app: string;
  title: string;
  detail: string;
  done: boolean;
  action?: Action;
  result?: ExecResult;
};

type Phase = "idle" | "previewing" | "previewed" | "running" | "done";

function appName(key: string) {
  return APPS.find((a) => a.key === key)?.name ?? key;
}

const STATUS_STYLE: Record<ExecStatus, { label: string; color: string }> = {
  applied: { label: "تم التطبيق", color: "#6fd6b6" },
  skipped: { label: "موجود مسبقاً", color: "#9aa0a6" },
  failed: { label: "فشل", color: "#e06c6c" },
  preview: { label: "معاينة", color: "#d6b46f" },
};

export default function PlanTasks({ projectId, initial }: { projectId: string; initial: Task[] }) {
  const [tasks, setTasks] = useState<Task[]>(initial);
  const [preview, setPreview] = useState<Record<string, ExecResult>>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const [current, setCurrent] = useState<string | null>(null); // task being applied now

  const executable = tasks.filter((t) => t.action);
  const done = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

  async function toggle(taskId: string, next: boolean) {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, done: next } : t)));
    await fetch(`/api/projects/${projectId}/tasks`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId, done: next }),
    });
  }

  // One call to the execute endpoint. Returns the result (or a synthetic failure).
  async function callExecute(taskId: string, dryRun: boolean): Promise<ExecResult> {
    try {
      const res = await fetch(`/api/projects/${projectId}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, dryRun }),
      });
      const data = (await res.json()) as { result?: ExecResult; error?: string };
      return data.result ?? { status: "failed", message: data.error ?? "فشل غير متوقع." };
    } catch {
      return { status: "failed", message: "تعذّر الاتصال بالخادم." };
    }
  }

  // Step 1 — dry-run every executable task and show what it would do. No writes.
  async function previewAll() {
    setPhase("previewing");
    const acc: Record<string, ExecResult> = {};
    for (const t of executable) {
      setCurrent(t.id);
      acc[t.id] = await callExecute(t.id, true);
      setPreview({ ...acc });
    }
    setCurrent(null);
    setPhase("previewed");
  }

  // Step 2 — after confirmation, apply the tasks one by one, in order.
  async function runAll() {
    setPhase("running");
    for (const t of executable) {
      setCurrent(t.id);
      const result = await callExecute(t.id, false);
      setTasks((prev) =>
        prev.map((x) =>
          x.id === t.id
            ? { ...x, result, done: result.status === "applied" || result.status === "skipped" ? true : x.done }
            : x
        )
      );
      // Clear the transient preview for this task now that it has a real result.
      setPreview((p) => {
        const { [t.id]: _removed, ...rest } = p;
        return rest;
      });
    }
    setCurrent(null);
    setPhase("done");
  }

  const busy = phase === "previewing" || phase === "running";
  const previewCount = Object.keys(preview).length;
  const willChange = Object.values(preview).filter((r) => r.status === "preview").length;
  const appliedCount = executable.filter(
    (t) => t.result?.status === "applied" || t.result?.status === "skipped"
  ).length;
  const failedCount = executable.filter((t) => t.result?.status === "failed").length;

  const groups = tasks.reduce<Record<string, Task[]>>((acc, t) => {
    (acc[t.app] ??= []).push(t);
    return acc;
  }, {});

  return (
    <div>
      <div className="mb-6 flex items-center gap-4">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-mint transition-all" style={{ width: `${pct}%` }} />
        </div>
        <span className="mono text-sm text-muted">{done}/{tasks.length} · {pct}%</span>
      </div>

      {/* Batch execution control bar */}
      {executable.length > 0 && (
        <div className="card mb-6 p-4">
          {phase === "idle" && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">
                {executable.length} مهمة قابلة للتنفيذ على أودو. عاين الخطة أولاً دون أي تغيير.
              </p>
              <button type="button" className="btn btn-signal" onClick={previewAll}>
                معاينة الخطة
              </button>
            </div>
          )}

          {phase === "previewing" && (
            <p className="text-sm text-muted">
              جارٍ المعاينة… ({previewCount}/{executable.length})
            </p>
          )}

          {phase === "previewed" && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">
                المعاينة جاهزة: {willChange} إجراء سيُطبَّق، والباقي موجود مسبقاً.{" "}
                <span className="text-muted">لن يتم أي تغيير حتى تؤكد.</span>
              </p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-ghost" onClick={() => { setPreview({}); setPhase("idle"); }}>
                  إلغاء
                </button>
                <button type="button" className="btn btn-signal" onClick={runAll}>
                  تأكيد وبدء التنفيذ
                </button>
              </div>
            </div>
          )}

          {phase === "running" && (
            <p className="text-sm text-muted">
              جارٍ التنفيذ مهمة تلو الأخرى… يُرجى عدم إغلاق الصفحة.
            </p>
          )}

          {phase === "done" && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">
                اكتمل التنفيذ: <span style={{ color: "#6fd6b6" }}>{appliedCount} ناجحة</span>
                {failedCount > 0 && <>، <span style={{ color: "#e06c6c" }}>{failedCount} فاشلة</span></>}.
              </p>
              {failedCount > 0 && (
                <button type="button" className="btn btn-ghost" onClick={previewAll} disabled={busy}>
                  إعادة المعاينة
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="space-y-6">
        {Object.entries(groups).map(([app, list]) => (
          <div key={app}>
            <h3 className="eyebrow mb-3">{appName(app)}</h3>
            <div className="space-y-2">
              {list.map((t) => {
                const pv = preview[t.id];
                const isCurrent = current === t.id;
                return (
                  <div
                    key={t.id}
                    className="card p-4"
                    style={{
                      opacity: t.done ? 0.75 : 1,
                      outline: isCurrent ? "1px solid #6fd6b6" : "none",
                    }}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={t.done}
                        // Manual tasks are toggled by hand; executable ones are driven by the runner.
                        disabled={!!t.action}
                        onChange={(e) => toggle(t.id, e.target.checked)}
                        className="mt-1 h-5 w-5 shrink-0 accent-[#6fd6b6]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className="font-semibold"
                            style={{ textDecoration: t.done ? "line-through" : "none" }}
                          >
                            {t.title}
                          </span>
                          {t.action ? (
                            <span className="mono rounded bg-line px-1.5 py-0.5 text-[10px] text-muted">
                              قابل للتنفيذ
                            </span>
                          ) : null}
                          {isCurrent ? (
                            <span className="mono text-[10px]" style={{ color: "#6fd6b6" }}>
                              …جارٍ
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-sm text-muted">{t.detail}</p>

                        {t.result ? (
                          <p className="mt-2 text-sm" style={{ color: STATUS_STYLE[t.result.status].color }}>
                            {STATUS_STYLE[t.result.status].label} — {t.result.message}
                          </p>
                        ) : pv ? (
                          <p className="mt-2 text-sm" style={{ color: STATUS_STYLE[pv.status].color }}>
                            {STATUS_STYLE[pv.status].label} — {pv.message}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
