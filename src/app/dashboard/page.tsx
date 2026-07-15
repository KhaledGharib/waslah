import Link from "next/link";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { NewProjectButton, SignOutButton } from "@/components/DashboardActions";
import ProjectCard, { type ProjectCardData } from "@/components/ProjectCard";

export default async function DashboardPage() {
  const session = await auth();
  const projects = await db.project.findMany({
    where: { userId: session!.user.id },
    orderBy: { updatedAt: "desc" },
    include: { plan: true },
  });

  const active = projects.map((p): ProjectCardData => {
    const tasks = p.plan ? (JSON.parse(p.plan.tasks) as Array<{ done: boolean }>) : [];
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      odooVersion: p.odooVersion,
      tasksDone: tasks.filter((t) => t.done).length,
      tasksTotal: tasks.length,
    };
  });

  return (
    <main className="board-bg min-h-screen">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <Link href="/dashboard" className="flex items-center gap-2 no-underline">
          <span className="mono text-mint text-sm">◇</span>
          <span className="display text-xl text-paper">وَصلة</span>
        </Link>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted">{session!.user.email}</span>
          <SignOutButton />
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-6 py-8">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <p className="eyebrow mb-2">مشاريع التنفيذ</p>
            <h1 className="display text-3xl">لوحة المشاريع</h1>
          </div>
          <NewProjectButton />
        </div>

        {active.length === 0 ? (
          <div className="card p-10 text-center">
            <p className="text-muted">لا توجد مشاريع بعد. ابدأ تنفيذاً جديداً لربط قاعدة أودو.</p>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {active.map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
