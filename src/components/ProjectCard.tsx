"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const STATUS: Record<string, { label: string; color: string }> = {
  draft: { label: "مسودة", color: "#93aeb0" },
  connected: { label: "متصل", color: "#6fd6b6" },
  planned: { label: "خطة جاهزة", color: "#6fd6b6" },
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
};

export default function ProjectCard({ project }: { project: ProjectCardData }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const s = STATUS[project.status] ?? STATUS.draft;

  async function remove() {
    setBusy(true);
    const res = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok) router.refresh();
    else setConfirmDelete(false);
  }

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <Link href={`/projects/${project.id}`} className="min-w-0 flex-1 no-underline">
          <h2 className="display truncate text-xl text-paper">{project.name}</h2>
          <div className="mono mt-3 flex gap-4 text-xs text-muted">
            {project.odooVersion && <span>Odoo {project.odooVersion}</span>}
            {project.tasksTotal > 0 && (
              <span>{project.tasksDone}/{project.tasksTotal} مهمة</span>
            )}
          </div>
        </Link>
        <span className="mono shrink-0 text-xs" style={{ color: s.color }}>
          ● {s.label}
        </span>
      </div>

      <div className="mt-4 flex items-center gap-2 border-t border-line pt-3">
        {confirmDelete ? (
          <>
            <button
              type="button"
              className="btn text-xs"
              style={{ background: "#e06c6c", color: "#fff" }}
              disabled={busy}
              onClick={remove}
            >
              {busy ? "جارٍ الحذف…" : "تأكيد الحذف"}
            </button>
            <button
              type="button"
              className="btn btn-ghost text-xs"
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              إلغاء
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-ghost text-xs"
            style={{ color: "#e06c6c" }}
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
