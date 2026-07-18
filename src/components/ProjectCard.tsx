"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

// The implementation lifecycle, in order. A project sits at exactly one stage;
// the card's stepper fills up to it.
const STAGES = ["draft", "connected", "planned", "in_progress", "done"] as const;

const STATUS: Record<string, { label: string; color: string }> = {
  draft: { label: "مسودة", color: "#93aeb0" },
  connected: { label: "متصل", color: "#6fd6b6" },
  planned: { label: "خطة جاهزة", color: "#6bb6f2" },
  in_progress: { label: "قيد التنفيذ", color: "#f26b4e" },
  done: { label: "مكتمل", color: "#6fd6b6" },
};

export type ProjectCardData = {
  id: string;
  name: string;
  status: string;
  odooVersion: string | null;
  tasksDone: number;
  tasksTotal: number;
  updatedLabel?: string;
};

export default function ProjectCard({ project }: { project: ProjectCardData }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const s = STATUS[project.status] ?? STATUS.draft;
  const stageIndex = STAGES.indexOf(project.status as (typeof STAGES)[number]);
  const pct = project.tasksTotal ? Math.round((project.tasksDone / project.tasksTotal) * 100) : 0;
  const complete = pct === 100;

  async function remove() {
    setBusy(true);
    const res = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok) router.refresh();
    else setConfirmDelete(false);
  }

  return (
    <div className="card flex flex-col p-5 transition-colors hover:border-line-2">
      {/* Header: name + meta, with the status pill pinned to the corner. */}
      <div className="flex items-start justify-between gap-3">
        <Link href={`/projects/${project.id}`} className="min-w-0 flex-1 no-underline">
          <h2 className="display truncate text-xl text-paper">{project.name}</h2>
          <div className="mono mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span>{project.odooVersion ? `Odoo ${project.odooVersion}` : "لم يُربط بعد"}</span>
            {project.updatedLabel && <span>· {project.updatedLabel}</span>}
          </div>
        </Link>
        <span
          className="mono shrink-0 rounded-full px-2.5 py-1 text-[11px] leading-none"
          style={{ color: s.color, background: `${s.color}1a`, border: `1px solid ${s.color}40` }}
        >
          {s.label}
        </span>
      </div>

      {/* Lifecycle stepper — fills up to the project's current stage. */}
      <div className="mt-4 flex items-center gap-1.5" aria-hidden>
        {STAGES.map((st, i) => (
          <div
            key={st}
            className="h-1 flex-1 rounded-full transition-colors"
            style={{ background: stageIndex >= 0 && i <= stageIndex ? s.color : "#1c3a42" }}
          />
        ))}
      </div>

      {/* Task progress — the product's core signal, so it gets a real bar. */}
      <Link href={`/projects/${project.id}`} className="mt-4 block no-underline">
        {project.tasksTotal > 0 ? (
          <>
            <div className="flex items-center justify-between text-xs text-muted">
              <span>تقدّم التنفيذ</span>
              <span className="mono" style={{ color: complete ? "#6fd6b6" : "var(--color-paper)" }}>
                {project.tasksDone}/{project.tasksTotal} · {pct}%
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${pct}%`, background: complete ? "#6fd6b6" : "var(--color-signal)" }}
              />
            </div>
          </>
        ) : (
          <p className="text-xs text-muted">لا توجد خطة بعد — أكمل الإعداد لتوليد المهام.</p>
        )}
      </Link>

      {/* Footer: open shortcut + subtle delete. */}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
        <Link href={`/projects/${project.id}`} className="mono text-xs text-mint no-underline">
          فتح المشروع ←
        </Link>
        {confirmDelete ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn px-3 py-1 text-xs"
              style={{ background: "#e06c6c", color: "#fff" }}
              disabled={busy}
              onClick={remove}
            >
              {busy ? "جارٍ الحذف…" : "تأكيد"}
            </button>
            <button
              type="button"
              className="btn btn-ghost px-3 py-1 text-xs"
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              إلغاء
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="mono text-xs text-muted transition-colors hover:text-[#e06c6c]"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            حذف
          </button>
        )}
      </div>
    </div>
  );
}
