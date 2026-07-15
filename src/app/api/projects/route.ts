import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/lib/db";

const schema = z.object({ name: z.string().trim().min(1).max(120) });

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "اسم المشروع مطلوب." }, { status: 400 });

  const project = await db.project.create({
    data: { name: parsed.data.name, userId: session.user.id },
  });
  return NextResponse.json({ id: project.id }, { status: 201 });
}
