"use client";

import { useState } from "react";
import { APPS } from "@/lib/apps";

type Status = "present" | "missing" | "unknown";
type Row = { taskId: string; app: string; title: string; status: Status; message: string };
type Summary = { present: number; missing: number; unknown: number; total: number };

const STATUS_STYLE: Record<Status, { label: string; color: string }> = {
  present: { label: "موجود", color: "#6fd6b6" },
  missing: { label: "مفقود", color: "#e06c6c" },
  unknown: { label: "غير مؤكّد", color: "#d6b46f" },
};

function appName(key: string) {
  return APPS.find((a) => a.key === key)?.name ?? key;
}

// Reads the live Odoo back and shows, per plan task, whether what it intended
// actually exists — a gap report between the answers-driven plan and reality.
export default function VerifyReport({ projectId }: { projectId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [rows, setRows] = useState<Row[]>([]);

  async function run() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/projects/${projectId}/verify`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setSummary(data.summary);
        setRows(data.results ?? []);
      } else {
        setError(data.error || "تعذّر التحقق.");
      }
    } catch {
      setError("تعذّر الاتصال بالخادم.");
    }
    setBusy(false);
  }

  return (
    <div className="card mt-6 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="display text-lg text-paper">التحقق من التنفيذ</h3>
          <p className="text-sm text-muted">قارن ما نفّذته الخطة بما هو موجود فعلاً في قاعدة أودو.</p>
        </div>
        <button className="btn btn-signal" onClick={run} disabled={busy}>
          {busy ? "جارٍ التحقق…" : "تحقّق الآن"}
        </button>
      </div>

      {error && <p className="mt-3 text-sm text-signal">{error}</p>}

      {summary && (
        <>
          <div className="mt-4 flex flex-wrap gap-4 text-sm">
            <span style={{ color: "#6fd6b6" }}>موجود: {summary.present}</span>
            <span style={{ color: "#e06c6c" }}>مفقود: {summary.missing}</span>
            <span style={{ color: "#d6b46f" }}>غير مؤكّد: {summary.unknown}</span>
            <span className="text-muted">الإجمالي: {summary.total}</span>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {rows.map((r) => (
              <div key={r.taskId} className="rounded-lg border border-line p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="eyebrow">{appName(r.app)}</span>
                  <span className="mono text-xs" style={{ color: STATUS_STYLE[r.status].color }}>
                    ● {STATUS_STYLE[r.status].label}
                  </span>
                </div>
                <p className="mt-1 text-sm">{r.title}</p>
                <p className="mt-1 text-xs text-muted">{r.message}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
