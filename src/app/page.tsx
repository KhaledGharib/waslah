import Link from "next/link";
import WiringGraph from "@/components/landing/WiringGraph";

const STEPS = [
  { n: "01", title: "اربط قاعدة أودو", body: "أدخل الرابط والمستخدم وكلمة المرور. نكتشف الإصدار ونتحقق من الاتصال فوراً." },
  { n: "02", title: "اختر التطبيقات", body: "المبيعات، المخزون، المحاسبة، وغيرها. كل تطبيق يطرح أسئلته الخاصة فقط." },
  { n: "03", title: "أجب بكلماتك", body: "صف دورة عملك بلغتك، والذكاء الاصطناعي يحوّلها إلى خطوات إعداد." },
  { n: "04", title: "طبّق على أودو", body: "بعد اعتمادك للخطة، تُطبَّق خطوات الإعداد على أودو مباشرةً." },
];

const FAQ = [
  {
    q: "هل تعدّلون في كود أودو؟",
    a: "لا. نتعامل مع أودو عبر واجهته الرسمية JSON-RPC فقط — إعداد وتكوين دون أي مساس بكود النظام.",
  },
  {
    q: "ما الإصدارات المدعومة؟",
    a: "أودو 14 حتى 19، المجتمع والمنشأة، مع اكتشاف الإصدار تلقائياً عند الربط.",
  },
  {
    q: "كيف تحفظون كلمات المرور؟",
    a: "تُخزَّن مشفّرة بمعيار AES-256-GCM، ولا تُكتب في أي سجل، وتُفكّ في الذاكرة لحظة الاتصال فقط.",
  },
  {
    q: "هل تُطبَّق التغييرات تلقائياً؟",
    a: "لا. تولّد المنصة خطة كمسودة، ولا يُنفَّذ شيء إلا بعد مراجعتك واعتمادك صراحةً.",
  },
];

const SECURITY = [
  {
    t: "دون مساس بالكود",
    d: "نتعامل مع أودو عبر واجهته الرسمية JSON-RPC فقط — إعداد وتكوين دون تعديل أي سطر في كود النظام.",
  },
  {
    t: "تشفير AES-256-GCM",
    d: "بيانات الاتصال تُخزَّن مشفّرة، ولا تُكتب في أي سجل، وتُفكّ في الذاكرة لحظة الاتصال فقط.",
  },
  {
    t: "لا تنفيذ دون موافقتك",
    d: "تُولَّد الخطة كمسودة مرتّبة حسب الأولوية، ولا يُطبَّق شيء على أودو إلا بعد اعتمادك صراحةً.",
  },
];

export default function LandingPage() {
  return (
    <main className="board-bg min-h-screen">
      {/* nav */}
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="flex items-center gap-2 no-underline">
          <span className="mono text-mint text-sm">◇</span>
          <span className="display text-xl text-paper">وَصلة</span>
        </Link>
        <nav className="flex items-center gap-3">
          <Link href="/login" className="btn btn-ghost">
            تسجيل الدخول
          </Link>
          <Link href="/register" className="btn btn-signal">
            ابدأ الآن
          </Link>
        </nav>
      </header>

      {/* hero */}
      <section className="mx-auto grid max-w-7xl items-center gap-12 px-6 pb-20 pt-10 md:grid-cols-[1fr_1.4fr]">
        <div>
          <p className="eyebrow mb-4">مدعوم بالذكاء الاصطناعي</p>
          <h1 className="display text-4xl leading-tight md:text-6xl">
            نفّذ أودو لعملائك،
            <br />
            <span className="text-mint">من الاتصال حتى الإطلاق</span>
          </h1>
          <p className="mt-6 max-w-md text-lg text-muted">
            اربط قاعدة أودو، اختر التطبيقات، وأجب على أسئلة بسيطة — والمنصة تبني خطة التنفيذ خطوة بخطوة.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/register" className="btn btn-signal">
              ابدأ تنفيذاً جديداً
            </Link>
            <Link href="#how" className="btn btn-ghost">
              كيف تعمل؟
            </Link>
          </div>
          <div className="mono mt-8 flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted">
            <span>● بدون بطاقة ائتمان</span>
            <span>● تفعيل فوري</span>
            <span>● يدعم Odoo 14–19</span>
          </div>
        </div>

        <div className="card p-4 md:p-6">
          <WiringGraph />
        </div>
      </section>

      {/* how it works */}
      <section id="how" className="border-t border-line bg-ink-2/40">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <p className="eyebrow mb-3">أربع خطوات</p>
          <h2 className="display mb-10 text-3xl md:text-4xl">من البداية حتى التطبيق في دقائق</h2>
          <div className="grid gap-4 md:grid-cols-4">
            {STEPS.map((s) => (
              <div key={s.n} className="card p-5">
                <span className="mono text-signal text-sm">{s.n}</span>
                <h3 className="display mt-3 text-xl">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* security / trust */}
      <section className="mx-auto max-w-6xl px-6 py-16">
        <p className="eyebrow mb-3">أمان وثقة</p>
        <h2 className="display mb-10 text-3xl md:text-4xl">مصمّم ليطمئنك</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {SECURITY.map((s) => (
            <div key={s.t} className="card p-6">
              <span className="mono text-mint text-sm">◇</span>
              <h3 className="display mt-3 text-xl">{s.t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* faq */}
      <section className="mx-auto max-w-3xl px-6 py-16">
        <p className="eyebrow mb-3">الأسئلة الشائعة</p>
        <h2 className="display mb-8 text-3xl md:text-4xl">كل ما تريد معرفته</h2>
        <div className="space-y-3">
          {FAQ.map((f) => (
            <details key={f.q} className="card group p-5 [&_summary]:cursor-pointer">
              <summary className="display flex items-center justify-between text-lg marker:content-['']">
                {f.q}
                <span className="mono text-mint transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 leading-relaxed text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* final CTA */}
      <section className="border-t border-line bg-ink-2/40">
        <div className="mx-auto max-w-4xl px-6 py-20 text-center">
          <p className="eyebrow mb-3">ابدأ الآن</p>
          <h2 className="display text-3xl md:text-5xl">جاهز لتنفيذ أودو بثقة؟</h2>
          <p className="mx-auto mt-4 max-w-md text-lg text-muted">
            اربط قاعدتك، واحصل على خطة تنفيذ جاهزة للمراجعة خلال دقائق.
          </p>
          <div className="mt-8 flex justify-center">
            <Link href="/register" className="btn btn-signal">
              ابدأ تنفيذاً جديداً
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl px-6 py-8 text-sm text-muted">
          <span className="display text-paper">وَصلة</span> © 2026 — صُمّم لتسهيل تنفيذ أنظمة أودو.
        </div>
      </footer>
    </main>
  );
}
