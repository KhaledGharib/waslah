"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const from = params.get("from") || "/dashboard";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const res = await signIn("credentials", { email, password, redirect: false });
    setLoading(false);
    if (res?.error) {
      setError("البريد أو كلمة المرور غير صحيحة.");
      return;
    }
    router.push(from);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="card w-full max-w-sm p-7">
      <h1 className="display mb-1 text-2xl">تسجيل الدخول</h1>
      <p className="mb-6 text-sm text-muted">تابع تنفيذ مشاريع أودو.</p>

      <label htmlFor="email">البريد الإلكتروني</label>
      <input id="email" type="email" required className="field mb-4" value={email} onChange={(e) => setEmail(e.target.value)} />

      <label htmlFor="password">كلمة المرور</label>
      <input id="password" type="password" required className="field mb-4" value={password} onChange={(e) => setPassword(e.target.value)} />

      {error && <p className="mb-4 text-sm text-signal">{error}</p>}

      <button type="submit" disabled={loading} className="btn btn-signal w-full">
        {loading ? "جارٍ الدخول…" : "دخول"}
      </button>
      <p className="mt-5 text-center text-sm text-muted">
        ليس لديك حساب؟ <Link href="/register">أنشئ حساباً</Link>
      </p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="board-bg flex min-h-screen items-center justify-center p-6">
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
