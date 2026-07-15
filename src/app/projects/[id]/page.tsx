import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import PlanTasks from "@/components/PlanTasks";

type Action = { kind: string; [k: string]: unknown };
type ExecResult = { status: "applied" | "skipped" | "failed" | "preview"; message: string; detail?: string };
type Task = {
  id: string;
  app: string;
  title: string;
  detail: string;
  done: boolean;
  action?: Action;
  result?: ExecResult;
};

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const project = await db.project.findFirst({
    where: { id, userId: session!.user.id },
    include: { plan: true, connection: true },
  });
  if (!project) notFound();

  const tasks: Task[] = project.plan ? JSON.parse(project.plan.tasks) : [];

  return (
    <main className="board-bg min-h-screen">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
        <Link href="/dashboard" className="flex items-center gap-2 no-underline">
          <span className="mono text-mint text-sm">◇</span>
          <span className="display text-xl text-paper">وَصلة</span>
        </Link>
        <Link href="/dashboard" className="btn btn-ghost">اللوحة</Link>
      </header>

      <section className="mx-auto max-w-3xl px-6 pb-16">
        <div className="mb-6">
          <p className="eyebrow mb-2">
            {project.odooVersion ? `Odoo ${project.odooVersion}` : "مشروع"}
            {project.connection?.verified ? " · متصل" : ""}
          </p>
          <h1 className="display text-3xl">{project.name}</h1>
        </div>

        {!project.plan ? (
          <div className="card p-8 text-center">
            <p className="mb-4 text-muted">لا توجد خطة بعد لهذا المشروع.</p>
            <Link href={`/projects/new?project=${project.id}`} className="btn btn-signal">
              أكمل الإعداد
            </Link>
          </div>
        ) : (
          <>
            <div className="card mb-6 p-5">
              <div className="mono mb-2 flex items-center justify-between text-xs text-muted">
                <span>ملخص الخطة</span>
                <span>{project.plan.source === "ai" ? "مولّدة بالذكاء الاصطناعي" : "خطة مبنية على القواعد"}</span>
              </div>
              <p className="leading-relaxed">{project.plan.summary}</p>
            </div>
            <PlanTasks projectId={project.id} initial={tasks} />
          </>
        )}
      </section>
    </main>
  );
}
