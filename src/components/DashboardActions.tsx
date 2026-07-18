"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";

export function SignOutButton() {
  return (
    <button className="btn btn-ghost" onClick={() => signOut({ callbackUrl: "/" })}>
      خروج
    </button>
  );
}

// One click: create the project (placeholder name) and jump straight into the
// wizard. The project is renamed automatically from the Odoo company at connect.
export function NewProjectButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        const { id } = await res.json();
        router.push(`/projects/new?project=${id}`);
        return; // keep the spinner up through navigation
      }
      setError("تعذّر إنشاء المشروع.");
    } catch {
      setError("تعذّر الاتصال بالخادم.");
    }
    setLoading(false);
  }

  return (
    <div className="flex items-center gap-3">
      {error && <span className="text-sm text-signal">{error}</span>}
      <button className="btn btn-signal" disabled={loading} onClick={create}>
        {loading ? "جارٍ البدء…" : "+ تنفيذ جديد"}
      </button>
    </div>
  );
}
