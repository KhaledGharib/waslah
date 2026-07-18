import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { open } from "@/lib/crypto";
import { authenticate } from "@/lib/odoo";
import { validateAction } from "@/lib/actions";
import { verifyAction } from "@/lib/verify";
import type { PlanTask } from "@/lib/ai";

export const maxDuration = 120;

// Connect to the project's Odoo and re-check every executable plan task against the
// live database, returning what actually exists vs. what the plan intended.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });

  const { id } = await params;
  const project = await db.project.findFirst({
    where: { id, userId: session.user.id },
    include: { plan: true, connection: true },
  });
  if (!project?.plan) return NextResponse.json({ error: "لا توجد خطة." }, { status: 404 });

  const conn = project.connection;
  if (!conn?.verified) return NextResponse.json({ error: "لا يوجد اتصال مُتحقّق بأودو." }, { status: 400 });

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

  const tasks = JSON.parse(project.plan.tasks) as PlanTask[];

  // Verify only the executable tasks, one after another (read-only calls).
  const results = [];
  for (const task of tasks) {
    const action = validateAction(task.action);
    if (!action) continue;
    const result = await verifyAction(action, creds, uid);
    results.push({ taskId: task.id, app: task.app, title: task.title, ...result });
  }

  const summary = {
    present: results.filter((r) => r.status === "present").length,
    missing: results.filter((r) => r.status === "missing").length,
    unknown: results.filter((r) => r.status === "unknown").length,
    total: results.length,
  };

  return NextResponse.json({ ok: true, summary, results });
}
