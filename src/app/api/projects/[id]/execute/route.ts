import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { open } from "@/lib/crypto";
import { authenticate } from "@/lib/odoo";
import { executeAction, validateAction } from "@/lib/actions";
import type { PlanTask } from "@/lib/ai";

// Module installs reload Odoo's registry and can take minutes — give the route room
// beyond the serverless default (has no effect on the local dev server).
export const maxDuration = 300;

const schema = z.object({
  taskId: z.string(),
  dryRun: z.boolean(), // true = preview only, no write
});

// Run a single plan task's action against the project's connected Odoo instance.
// Preview (dryRun) never writes; apply performs the idempotent write and persists
// the outcome onto the task so the UI reflects it across reloads.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });

  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة." }, { status: 400 });

  const project = await db.project.findFirst({
    where: { id, userId: session.user.id },
    include: { plan: true, connection: true },
  });
  if (!project?.plan) return NextResponse.json({ error: "لا توجد خطة." }, { status: 404 });

  const conn = project.connection;
  if (!conn?.verified) {
    return NextResponse.json({ error: "لا يوجد اتصال مُتحقّق بأودو." }, { status: 400 });
  }

  const tasks = JSON.parse(project.plan.tasks) as PlanTask[];
  const task = tasks.find((t) => t.id === parsed.data.taskId);
  if (!task) return NextResponse.json({ error: "المهمة غير موجودة." }, { status: 404 });

  // Re-validate the stored action through the allowlist before touching Odoo — never
  // trust persisted JSON. A task with no valid action cannot be executed.
  const action = validateAction(task.action);
  if (!action) {
    return NextResponse.json({ error: "هذه المهمة يدوية ولا يمكن تنفيذها تلقائياً." }, { status: 400 });
  }

  let uid: number;
  let creds;
  try {
    const password = open({ ciphertext: conn.encPassword, iv: conn.iv, authTag: conn.authTag });
    creds = { url: conn.url, database: conn.database, username: conn.username, password };
    uid = await authenticate(creds);
  } catch (err) {
    const message = err instanceof Error ? err.message : "تعذّر الاتصال بأودو.";
    return NextResponse.json({ error: message }, { status: 502 });
  }

  const result = await executeAction(action, creds, uid, parsed.data.dryRun);

  // Persist the outcome (and mark done on a successful apply) — but never for a dry run.
  if (!parsed.data.dryRun) {
    const next = tasks.map((t) =>
      t.id === task.id
        ? { ...t, result, done: result.status === "applied" || result.status === "skipped" ? true : t.done }
        : t
    );
    const allDone = next.length > 0 && next.every((t) => t.done);
    await db.plan.update({ where: { projectId: project.id }, data: { tasks: JSON.stringify(next) } });
    await db.project.update({
      where: { id: project.id },
      data: { status: allDone ? "done" : "in_progress" },
    });
  }

  return NextResponse.json({ ok: true, result });
}
