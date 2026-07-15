import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { open } from "@/lib/crypto";
import { listInstalledModules, verifyConnection } from "@/lib/odoo";
import { generatePlan } from "@/lib/ai";

const schema = z.object({
  selectedApps: z.array(z.string()).min(1),
  answers: z.record(z.string(), z.string()),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });

  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "اختر تطبيقاً واحداً على الأقل." }, { status: 400 });

  const project = await db.project.findFirst({
    where: { id, userId: session.user.id },
    include: { connection: true },
  });
  if (!project) return NextResponse.json({ error: "المشروع غير موجود." }, { status: 404 });

  // Persist the wizard answers.
  await db.project.update({
    where: { id: project.id },
    data: {
      selectedApps: JSON.stringify(parsed.data.selectedApps),
      answers: JSON.stringify(parsed.data.answers),
    },
  });

  // Ground the plan in the live instance where possible (best-effort, never blocks).
  let installedModules: string[] | undefined;
  const conn = project.connection;
  if (conn?.verified) {
    try {
      const password = open({ ciphertext: conn.encPassword, iv: conn.iv, authTag: conn.authTag });
      const v = await verifyConnection({ url: conn.url, database: conn.database, username: conn.username, password });
      if (v.ok && v.uid) {
        installedModules = await listInstalledModules(
          { url: conn.url, database: conn.database, username: conn.username, password },
          v.uid
        );
      }
    } catch {
      // If the live read fails we still produce a plan from the answers.
    }
  }

  const plan = await generatePlan({
    projectName: project.name,
    odooVersion: project.odooVersion,
    selectedApps: parsed.data.selectedApps,
    answers: parsed.data.answers,
    installedModules,
  });

  await db.plan.upsert({
    where: { projectId: project.id },
    create: {
      projectId: project.id,
      summary: plan.summary,
      tasks: JSON.stringify(plan.tasks),
      source: plan.source,
    },
    update: { summary: plan.summary, tasks: JSON.stringify(plan.tasks), source: plan.source },
  });

  await db.project.update({ where: { id: project.id }, data: { status: "planned" } });

  return NextResponse.json({ ok: true, source: plan.source, summary: plan.summary, tasks: plan.tasks });
}
