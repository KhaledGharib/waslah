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

export function NewProjectButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);

  async function create() {
    if (!name.trim()) return;
    setLoading(true);
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    setLoading(false);
    if (res.ok) {
      const { id } = await res.json();
      router.push(`/projects/new?project=${id}`);
    }
  }

  if (!open) {
    return (
      <button className="btn btn-signal" onClick={() => setOpen(true)}>
        + تنفيذ جديد
      </button>
    );
  }

  return (
    <div className="card flex flex-wrap items-center gap-2 p-2">
      <input
        autoFocus
        className="field !w-56"
        placeholder="اسم المشروع (مثال: عميل النخبة)"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && create()}
      />
      <button className="btn btn-signal" disabled={loading} onClick={create}>
        {loading ? "…" : "ابدأ"}
      </button>
      <button className="btn btn-ghost" onClick={() => setOpen(false)}>
        إلغاء
      </button>
    </div>
  );
}
