import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import type { PlanTask } from "@/lib/ai";

const schema = z.object({ taskId: z.string(), done: z.boolean() });

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });

  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة." }, { status: 400 });

  const project = await db.project.findFirst({
    where: { id, userId: session.user.id },
    include: { plan: true },
  });
  if (!project?.plan) return NextResponse.json({ error: "لا توجد خطة." }, { status: 404 });

  const tasks = JSON.parse(project.plan.tasks) as PlanTask[];
  const next = tasks.map((t) => (t.id === parsed.data.taskId ? { ...t, done: parsed.data.done } : t));
  const allDone = next.length > 0 && next.every((t) => t.done);

  await db.plan.update({ where: { projectId: project.id }, data: { tasks: JSON.stringify(next) } });
  await db.project.update({
    where: { id: project.id },
    data: { status: allDone ? "done" : "in_progress" },
  });

  return NextResponse.json({ ok: true });
}
