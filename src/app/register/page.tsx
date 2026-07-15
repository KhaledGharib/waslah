"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const res = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "تعذّر إنشاء الحساب.");
      setLoading(false);
      return;
    }
    // Auto sign-in after registration.
    await signIn("credentials", { email, password, redirect: false });
    setLoading(false);
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <main className="board-bg flex min-h-screen items-center justify-center p-6">
      <form onSubmit={onSubmit} className="card w-full max-w-sm p-7">
        <h1 className="display mb-1 text-2xl">أنشئ حساباً</h1>
        <p className="mb-6 text-sm text-muted">ابدأ أول تنفيذ خلال دقائق.</p>

        <label htmlFor="name">الاسم</label>
        <input id="name" className="field mb-4" value={name} onChange={(e) => setName(e.target.value)} />

        <label htmlFor="email">البريد الإلكتروني</label>
        <input id="email" type="email" required className="field mb-4" value={email} onChange={(e) => setEmail(e.target.value)} />

        <label htmlFor="password">كلمة المرور</label>
        <input id="password" type="password" required minLength={8} className="field mb-2" value={password} onChange={(e) => setPassword(e.target.value)} />
        <p className="mb-4 text-xs text-muted">8 أحرف على الأقل.</p>

        {error && <p className="mb-4 text-sm text-signal">{error}</p>}

        <button type="submit" disabled={loading} className="btn btn-signal w-full">
          {loading ? "جارٍ الإنشاء…" : "إنشاء الحساب"}
        </button>
        <p className="mt-5 text-center text-sm text-muted">
          لديك حساب؟ <Link href="/login">سجّل الدخول</Link>
        </p>
      </form>
    </main>
  );
}
