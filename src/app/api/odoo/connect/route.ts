import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { seal } from "@/lib/crypto";
import { listDatabases, listInstalledModules, reviewCompany, verifyConnection, type CompanyReview } from "@/lib/odoo";

const schema = z.object({
  projectId: z.string(),
  url: z.string().min(3),
  // Optional: if omitted we try to detect it from the server via db.list.
  database: z.string().optional(),
  username: z.string().min(1),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة." }, { status: 400 });

  const project = await db.project.findFirst({
    where: { id: parsed.data.projectId, userId: session.user.id },
  });
  if (!project) return NextResponse.json({ error: "المشروع غير موجود." }, { status: 404 });

  // Resolve the database name. If the user left it blank, ask the server for its list.
  let database = parsed.data.database?.trim();
  if (!database) {
    let dbs: string[] = [];
    try {
      dbs = await listDatabases(parsed.data.url);
    } catch {
      dbs = []; // list_db disabled or server unreachable — fall through to manual.
    }
    if (dbs.length === 1) {
      database = dbs[0];
    } else if (dbs.length > 1) {
      // Multiple databases — the user must pick one; the client shows a selector.
      return NextResponse.json({ ok: false, needDatabase: true, databases: dbs }, { status: 200 });
    } else {
      return NextResponse.json(
        { ok: false, needDatabase: true, error: "تعذّر تحديد قاعدة البيانات تلقائياً. أدخل الاسم يدوياً." },
        { status: 200 }
      );
    }
  }

  const result = await verifyConnection({ ...parsed.data, database });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 200 });
  }

  // Let the AI start from the live instance: snapshot installed modules and review
  // the existing company setup. Both are best-effort — neither blocks the connection.
  let installedModules: string[] = [];
  let review: CompanyReview = { companyName: null, country: null, vat: false, companyCount: 1 };
  if (result.uid) {
    const creds = { url: parsed.data.url, database, username: parsed.data.username, password: parsed.data.password };
    try {
      installedModules = await listInstalledModules(creds, result.uid);
    } catch {
      installedModules = [];
    }
    try {
      review = await reviewCompany(creds, result.uid);
    } catch {
      // leave defaults
    }
  }

  // Encrypt the password before it touches the database. Plaintext is never stored.
  const sealed = seal(parsed.data.password);

  await db.odooConnection.upsert({
    where: { projectId: project.id },
    create: {
      projectId: project.id,
      url: parsed.data.url,
      database,
      username: parsed.data.username,
      encPassword: sealed.ciphertext,
      iv: sealed.iv,
      authTag: sealed.authTag,
      verified: true,
      detectedVersion: result.serverVersion,
    },
    update: {
      url: parsed.data.url,
      database,
      username: parsed.data.username,
      encPassword: sealed.ciphertext,
      iv: sealed.iv,
      authTag: sealed.authTag,
      verified: true,
      detectedVersion: result.serverVersion,
    },
  });

  // Projects are created with a placeholder name; once connected, name them after
  // the Odoo database so the user never has to type it.
  const autoName = project.name === "تنفيذ جديد" ? database : null;

  await db.project.update({
    where: { id: project.id },
    data: {
      status: "connected",
      odooVersion: result.serverVersion,
      installedModules: JSON.stringify(installedModules),
      ...(autoName ? { name: autoName } : {}),
      // Auto-detected from the live DB.
      companyName: review.companyName,
      country: review.country,
      vatRegistered: review.vat,
      multiCompany: review.companyCount > 1,
    },
  });

  return NextResponse.json({ ok: true, version: result.serverVersion, database });
}
