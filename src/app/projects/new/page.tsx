"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { APPS } from "@/lib/apps";
import PlanTasks from "@/components/PlanTasks";

type PlanTaskData = {
  id: string;
  app: string;
  title: string;
  detail: string;
  done: boolean;
  action?: { kind: string; [k: string]: unknown };
};

const STEP_LABELS = ["الربط", "التطبيقات", "الأسئلة", "تنفيذ الخطة"];

function Stepper({ step }: { step: number }) {
  return (
    <div className="mb-8 flex items-center gap-2">
      {STEP_LABELS.map((label, i) => (
        <div key={label} className="flex flex-1 items-center gap-2">
          <div
            className="mono flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm"
            style={{
              borderColor: i <= step ? "#6fd6b6" : "#1c3a42",
              color: i <= step ? "#6fd6b6" : "#93aeb0",
              background: i === step ? "rgba(111,214,182,0.1)" : "transparent",
            }}
          >
            {i + 1}
          </div>
          <span className="text-sm" style={{ color: i <= step ? "#f4f0e8" : "#93aeb0" }}>
            {label}
          </span>
          {i < STEP_LABELS.length - 1 && <div className="h-px flex-1" style={{ background: i < step ? "#6fd6b6" : "#1c3a42" }} />}
        </div>
      ))}
    </div>
  );
}

function Wizard() {
  const router = useRouter();
  const params = useSearchParams();
  const projectId = params.get("project") ?? "";

  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Step 1 — connection
  const [conn, setConn] = useState({ url: "", database: "", username: "", password: "" });
  const [version, setVersion] = useState<string | null>(null);
  // Databases offered by the server when the name is left blank and several exist.
  const [dbOptions, setDbOptions] = useState<string[]>([]);
  // Once the server tells us it can't auto-detect, reveal the manual field.
  const [dbManual, setDbManual] = useState(false);

  // Step 2 — apps
  const [selected, setSelected] = useState<string[]>([]);

  // Step 3 — answers
  const [answers, setAnswers] = useState<Record<string, string>>({});

  // Step 4 — the generated plan, executed inline.
  const [plan, setPlan] = useState<{ summary: string; tasks: PlanTaskData[] } | null>(null);

  const selectedApps = APPS.filter((a) => selected.includes(a.key));

  async function connect() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/odoo/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, ...conn }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);

    // Server couldn't pick a database automatically.
    if (!res.ok || !data.ok) {
      if (data.needDatabase) {
        if (Array.isArray(data.databases) && data.databases.length > 0) {
          // Several databases: let the user choose one, then reconnect.
          setDbOptions(data.databases);
          setError("تم العثور على أكثر من قاعدة بيانات — اختر واحدة.");
        } else {
          // Auto-detect disabled: reveal the manual field.
          setDbManual(true);
          setError(data.error || "أدخل اسم قاعدة البيانات يدوياً.");
        }
        return;
      }
      setError(data.error || "تعذّر الاتصال بأودو.");
      return;
    }

    setVersion(data.version ?? null);
    // Remember the resolved database (for the review step and storage display).
    if (data.database) setConn((c) => ({ ...c, database: data.database }));
    setStep(1);
  }

  function toggleApp(key: string) {
    setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  async function generate() {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/projects/${projectId}/plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selectedApps: selected, answers }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok || !data.ok) {
      setError(data.error || "تعذّر توليد الخطة.");
      return;
    }
    // Keep the plan in state and move to the execution step (no redirect).
    setPlan({ summary: data.summary ?? "", tasks: data.tasks ?? [] });
    setStep(3);
  }

  if (!projectId) {
    return (
      <div className="card p-8 text-center">
        <p className="text-muted">لم يُحدَّد مشروع. ارجع إلى اللوحة وابدأ تنفيذاً جديداً.</p>
        <Link href="/dashboard" className="btn btn-ghost mt-4">
          إلى اللوحة
        </Link>
      </div>
    );
  }

  return (
    <div className="card p-6 md:p-8">
      <Stepper step={step} />

      {/* Step 1 — connect */}
      {step === 0 && (
        <div>
          <h2 className="display mb-1 text-2xl">اربط قاعدة أودو</h2>
          <p className="mb-6 text-sm text-muted">اتصال مشفّر عبر JSON-RPC. كلمة المرور تُخزَّن مشفّرة ولا تُسجَّل.</p>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label htmlFor="url">رابط القاعدة</label>
              <input id="url" className="field" placeholder="https://mycompany.odoo.com" value={conn.url} onChange={(e) => setConn({ ...conn, url: e.target.value })} />
            </div>
            <div>
              {dbOptions.length > 0 ? (
                <>
                  <label htmlFor="db">اختر قاعدة البيانات</label>
                  <select
                    id="db"
                    className="field"
                    value={conn.database}
                    onChange={(e) => setConn({ ...conn, database: e.target.value })}
                  >
                    <option value="">اختر…</option>
                    {dbOptions.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </>
              ) : (
                <>
                  <label htmlFor="db">
                    اسم قاعدة البيانات <span className="text-muted">(اختياري)</span>
                  </label>
                  <input
                    id="db"
                    className="field"
                    placeholder={dbManual ? "أدخل الاسم يدوياً" : "يُكتشف تلقائياً إن تُرك فارغاً"}
                    value={conn.database}
                    onChange={(e) => setConn({ ...conn, database: e.target.value })}
                  />
                </>
              )}
            </div>
            <div>
              <label htmlFor="user">المستخدم</label>
              <input id="user" className="field" placeholder="admin@…" value={conn.username} onChange={(e) => setConn({ ...conn, username: e.target.value })} />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="pass">كلمة المرور</label>
              <input id="pass" type="password" className="field" value={conn.password} onChange={(e) => setConn({ ...conn, password: e.target.value })} />
            </div>
          </div>
          {error && <p className="mt-4 text-sm text-signal">{error}</p>}
          <div className="mt-6 flex justify-between">
            <Link href="/dashboard" className="btn btn-ghost">إلغاء</Link>
            <button className="btn btn-signal" disabled={busy} onClick={connect}>
              {busy ? "جارٍ التحقق…" : "تحقّق واتصل"}
            </button>
          </div>
        </div>
      )}

      {/* Step 2 — apps */}
      {step === 1 && (
        <div>
          <h2 className="display mb-1 text-2xl">اختر التطبيقات</h2>
          <p className="mb-6 text-sm text-muted">
            {version ? `تم الاتصال بأودو ${version}. ` : ""}اختر ما تريد تنفيذه.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {APPS.map((app) => {
              const on = selected.includes(app.key);
              return (
                <button
                  key={app.key}
                  onClick={() => toggleApp(app.key)}
                  className="card p-4 text-right transition"
                  style={{ borderColor: on ? "#6fd6b6" : "#1c3a42", background: on ? "rgba(111,214,182,0.06)" : "#0f2a32" }}
                >
                  <div className="flex items-center justify-between">
                    <span className="display text-lg text-paper">{app.name}</span>
                    <span className="mono text-sm" style={{ color: on ? "#6fd6b6" : "#93aeb0" }}>{on ? "✓" : "+"}</span>
                  </div>
                  <p className="mt-1 text-sm text-muted">{app.tagline}</p>
                </button>
              );
            })}
          </div>
          <div className="mt-6 flex justify-between">
            <button className="btn btn-ghost" onClick={() => setStep(0)}>رجوع</button>
            <button className="btn btn-signal" disabled={selected.length === 0} onClick={() => setStep(2)}>
              متابعة ({selected.length})
            </button>
          </div>
        </div>
      )}

      {/* Step 3 — questions */}
      {step === 2 && (
        <div>
          <h2 className="display mb-1 text-2xl">أجب على الأسئلة</h2>
          <p className="mb-6 text-sm text-muted">أسئلة مخصّصة لكل تطبيق اخترته.</p>
          <div className="space-y-6">
            {selectedApps.map((app) => (
              <div key={app.key}>
                <h3 className="eyebrow mb-3">{app.name}</h3>
                <div className="space-y-4">
                  {app.questions.map((q) => (
                    <div key={q.id}>
                      <label htmlFor={q.id}>{q.label}</label>
                      {q.type === "textarea" ? (
                        <textarea id={q.id} rows={3} className="field" placeholder={q.placeholder} value={answers[q.id] ?? ""} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />
                      ) : q.type === "select" ? (
                        <select id={q.id} className="field" value={answers[q.id] ?? ""} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}>
                          <option value="">اختر…</option>
                          {q.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : q.type === "boolean" ? (
                        <select id={q.id} className="field" value={answers[q.id] ?? ""} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}>
                          <option value="">اختر…</option>
                          <option value="نعم">نعم</option>
                          <option value="لا">لا</option>
                        </select>
                      ) : (
                        <input id={q.id} className="field" placeholder={q.placeholder} value={answers[q.id] ?? ""} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {error && <p className="mt-4 text-sm text-signal">{error}</p>}
          <div className="mt-6 flex justify-between">
            <button className="btn btn-ghost" onClick={() => setStep(1)}>رجوع</button>
            <button className="btn btn-signal" disabled={busy} onClick={generate}>
              {busy ? "جارٍ توليد الخطة…" : "ولّد الخطة"}
            </button>
          </div>
        </div>
      )}

      {/* Step 4 — execute the plan */}
      {step === 3 && plan && (
        <div>
          <h2 className="display mb-1 text-2xl">تنفيذ الخطة</h2>
          <p className="mb-6 text-sm text-muted">
            عاين الخطة أولاً، ثم أكّد لتُطبَّق مهمة تلو الأخرى على أودو.
          </p>
          <div className="card mb-6 p-5">
            <div className="mono mb-2 text-xs text-muted">ملخص الخطة</div>
            <p className="leading-relaxed">{plan.summary}</p>
          </div>

          <PlanTasks projectId={projectId} initial={plan.tasks} />

          <div className="mt-8 flex justify-between border-t border-line pt-6">
            <button className="btn btn-ghost" onClick={() => setStep(2)}>رجوع للأسئلة</button>
            <Link
              href={`/projects/${projectId}`}
              className="btn btn-signal"
              onClick={() => router.refresh()}
            >
              إنهاء والانتقال للمشروع
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default function NewProjectPage() {
  return (
    <main className="board-bg min-h-screen">
      <header className="mx-auto flex max-w-3xl items-center gap-2 px-6 py-5">
        <span className="mono text-mint text-sm">◇</span>
        <span className="display text-xl">وَصلة</span>
      </header>
      <section className="mx-auto max-w-3xl px-6 pb-16">
        <Suspense>
          <Wizard />
        </Suspense>
      </section>
    </main>
  );
}
