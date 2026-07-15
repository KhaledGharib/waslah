import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";

// Permanently delete a project and everything attached to it (plan + connection
// cascade via the schema). Irreversible.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });

  const { id } = await params;
  const result = await db.project.deleteMany({
    where: { id, userId: session.user.id },
  });
  if (result.count === 0) return NextResponse.json({ error: "المشروع غير موجود." }, { status: 404 });

  return NextResponse.json({ ok: true });
}
