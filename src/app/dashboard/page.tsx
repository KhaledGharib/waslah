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

  const dateFmt = new Intl.DateTimeFormat("ar", { day: "numeric", month: "long" });

  const active = projects.map((p): ProjectCardData => {
    const tasks = p.plan ? (JSON.parse(p.plan.tasks) as Array<{ done: boolean }>) : [];
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      odooVersion: p.odooVersion,
      tasksDone: tasks.filter((t) => t.done).length,
      tasksTotal: tasks.length,
      updatedLabel: `آخر تحديث ${dateFmt.format(p.updatedAt)}`,
    };
  });

  // Portfolio-level rollup shown in the summary strip.
  const inProgress = active.filter((p) => p.status === "in_progress").length;
  const completed = active.filter((p) => p.status === "done").length;
  const totalTasks = active.reduce((sum, p) => sum + p.tasksTotal, 0);
  const doneTasks = active.reduce((sum, p) => sum + p.tasksDone, 0);
  const overall = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const stats = [
    { label: "المشاريع", value: String(active.length), color: "var(--color-paper)" },
    { label: "قيد التنفيذ", value: String(inProgress), color: "#f26b4e" },
    { label: "مكتملة", value: String(completed), color: "#6fd6b6" },
    { label: "نسبة الإنجاز", value: `${overall}%`, color: "#6fd6b6" },
  ];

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
          <>
            <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {stats.map((stat) => (
                <div key={stat.label} className="card p-4">
                  <div className="mono text-xs text-muted">{stat.label}</div>
                  <div className="display mt-1 text-2xl" style={{ color: stat.color }}>
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {active.map((p) => (
                <ProjectCard key={p.id} project={p} />
              ))}
            </div>
          </>
        )}
      </section>
    </main>
  );
}
