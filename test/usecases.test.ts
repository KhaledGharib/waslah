// Use-case tests for Waslah's plan + execution engine, run against an in-memory
// fake Odoo (see fake-odoo.ts). No real Odoo database is required — start the app's
// engine, point it at the fake, and assert what it writes.
//
//   npm test
//
// Each test starts a fresh fake instance (its own ephemeral port + empty DB), so
// cases are isolated and idempotency re-runs start from a known state.

import { test } from "node:test";
import assert from "node:assert/strict";

import { generatePlan, type PlanInput } from "../src/lib/ai";
import { executeAction, type ExecutableAction, type ExecResult } from "../src/lib/actions";
import { authenticate } from "../src/lib/odoo";
import { startFakeOdoo, type FakeOdoo } from "./fake-odoo";

// Make sure the deterministic (verified) generator is used, never a live LLM call.
delete process.env.WASLAH_USE_AI;

type RunResult = { taskId: string; kind?: string; result: ExecResult };

// Generate a plan for the given intake and apply every executable task in order,
// exactly as the UI's "run all" does. Returns the per-task outcomes.
async function runPlan(fake: FakeOdoo, input: PlanInput): Promise<{ tasks: RunResult[]; planSource: string }> {
  const creds = { url: fake.url, database: "waslah_test", username: "admin", password: "admin" };
  const uid = await authenticate(creds);
  const plan = await generatePlan(input);
  const tasks: RunResult[] = [];
  for (const t of plan.tasks) {
    if (!t.action) {
      tasks.push({ taskId: t.id, result: { status: "skipped", message: "manual" } });
      continue;
    }
    const result = await executeAction(t.action as ExecutableAction, creds, uid, false);
    tasks.push({ taskId: t.id, kind: t.action.kind, result });
  }
  return { tasks, planSource: plan.source };
}

function tally(tasks: RunResult[]) {
  const by = (s: string) => tasks.filter((t) => t.result.status === s).length;
  return { applied: by("applied"), skipped: by("skipped"), failed: by("failed") };
}

function failures(tasks: RunResult[]): string[] {
  return tasks.filter((t) => t.result.status === "failed").map((t) => `${t.kind}: ${t.result.message} ${t.result.detail ?? ""}`);
}

// --- Full-plan use cases (generate → execute) ------------------------------

test("use case: sales + CRM — installs apps, creates teams, stages, sources", async () => {
  const fake = await startFakeOdoo();
  try {
    const input: PlanInput = {
      projectName: "شركة تجارية",
      selectedApps: ["sales", "crm"],
      answers: {
        "sales.teams": "2",
        "crm.stages": "جديد ← مؤهل ← عرض سعر ← فوز",
        "crm.sources": "الموقع، المعارض، الإحالات",
      },
    };

    const first = await runPlan(fake, input);
    assert.equal(first.planSource, "fallback");
    assert.deepEqual(failures(first.tasks), [], "no task should fail");

    assert.ok(fake.installed("sale_management"), "sales module installed");
    assert.ok(fake.installed("crm"), "crm module installed");
    assert.ok(fake.installed("utm"), "utm auto-installed for utm.source");
    assert.equal(fake.count("crm.team"), 2, "2 sales teams");
    assert.equal(fake.count("crm.stage"), 4, "4 pipeline stages");
    assert.equal(fake.count("utm.source"), 3, "3 lead sources");

    // Idempotency: a second run must change nothing and fail nothing.
    const second = await runPlan(fake, input);
    assert.deepEqual(failures(second.tasks), [], "re-run has no failures");
    assert.equal(fake.count("crm.team"), 2, "no duplicate teams");
    assert.equal(fake.count("crm.stage"), 4, "no duplicate stages");
    assert.equal(fake.count("utm.source"), 3, "no duplicate sources");
    // Record creation and installs must skip on re-run. (apply_settings has no
    // skip-path by design — it re-applies the same toggle harmlessly.)
    const rerunWrites = second.tasks.filter((t) => t.kind === "ensure_record" || t.kind === "install_module");
    assert.ok(
      rerunWrites.every((t) => t.result.status === "skipped"),
      "creates and installs are skipped on second run"
    );
  } finally {
    await fake.close();
  }
});

test("use case: inventory — warehouses from count, lot tracking toggle", async () => {
  const fake = await startFakeOdoo();
  try {
    const input: PlanInput = {
      projectName: "مستودعات",
      selectedApps: ["inventory"],
      answers: { "inventory.warehouses": "3", "inventory.tracking": "كلاهما" },
    };

    const run = await runPlan(fake, input);
    assert.deepEqual(failures(run.tasks), []);
    assert.ok(fake.installed("stock"));
    assert.equal(fake.count("stock.warehouse"), 3, "3 warehouses");
    assert.equal(fake.appliedSettings["group_stock_production_lot"], true, "lot tracking enabled");

    const codes = fake.records("stock.warehouse").map((r) => r.code);
    assert.deepEqual(codes, ["WH1", "WH2", "WH3"]);

    const rerun = await runPlan(fake, input);
    assert.deepEqual(failures(rerun.tasks), []);
    assert.equal(fake.count("stock.warehouse"), 3, "no duplicate warehouses");
  } finally {
    await fake.close();
  }
});

test("use case: restaurant POS — restaurant mode, outlets, payment methods", async () => {
  const fake = await startFakeOdoo();
  try {
    const input: PlanInput = {
      projectName: "مطعم",
      selectedApps: ["pos"],
      answers: { "pos.branches": "2", "pos.restaurant": "نعم", "pos.payment": "نقد، بطاقة، مدى" },
    };

    const run = await runPlan(fake, input);
    assert.deepEqual(failures(run.tasks), []);
    assert.ok(fake.installed("point_of_sale"));
    assert.ok(fake.installed("pos_restaurant"), "restaurant mode installed");
    assert.equal(fake.count("pos.config"), 2, "2 outlets");
    assert.equal(fake.count("pos.payment.method"), 3, "3 payment methods");
  } finally {
    await fake.close();
  }
});

test("use case: Saudi accounting — installs localization", async () => {
  const fake = await startFakeOdoo();
  try {
    const input: PlanInput = {
      projectName: "منشأة سعودية",
      selectedApps: ["accounting"],
      answers: { "accounting.localization": "السعودية", "accounting.vat": "نعم" },
    };

    const run = await runPlan(fake, input);
    assert.deepEqual(failures(run.tasks), []);
    assert.ok(fake.installed("account"));
    assert.ok(fake.installed("l10n_sa"), "Saudi localization installed");
  } finally {
    await fake.close();
  }
});

test("use case: many apps at once — installs precede record creation, zero failures", async () => {
  const fake = await startFakeOdoo();
  try {
    const input: PlanInput = {
      projectName: "شركة متكاملة",
      selectedApps: ["sales", "inventory", "crm", "purchase", "hr", "project", "pos", "accounting"],
      answers: {
        "sales.teams": "1",
        "inventory.warehouses": "2",
        "crm.stages": "جديد ← فوز",
        "purchase.approval": "نعم",
        "hr.leave": "إجازة سنوية، إجازة مرضية",
        "project.timesheets": "نعم",
        "pos.branches": "1",
        "accounting.localization": "السعودية",
      },
    };

    const run = await runPlan(fake, input);
    assert.deepEqual(failures(run.tasks), [], "a full multi-app plan applies cleanly");
    assert.equal(fake.count("crm.stage"), 2);
    assert.equal(fake.count("stock.warehouse"), 2);
    assert.equal(fake.count("crm.team"), 1);
    assert.equal(fake.count("hr.leave.type"), 2);
    assert.ok(fake.installed("purchase_requisition"), "purchase approvals module installed");
    assert.ok(fake.installed("hr_timesheet"), "timesheets module installed");
  } finally {
    await fake.close();
  }
});

// --- Engine-primitive use cases (raw actions) ------------------------------

test("engine: ensure_record is idempotent (create once, skip after)", async () => {
  const fake = await startFakeOdoo();
  try {
    const creds = { url: fake.url, database: "waslah_test", username: "admin", password: "admin" };
    const uid = await authenticate(creds);
    // crm.stage needs crm; ensureModelAvailable should auto-install it.
    const action: ExecutableAction = {
      kind: "ensure_record",
      model: "crm.stage",
      match: { name: "مؤهل" },
      values: { name: "مؤهل", sequence: 20 },
    };

    const first = await executeAction(action, creds, uid, false);
    assert.equal(first.status, "applied");
    assert.equal(fake.count("crm.stage"), 1);

    const second = await executeAction(action, creds, uid, false);
    assert.equal(second.status, "skipped", "existing record is not duplicated");
    assert.equal(fake.count("crm.stage"), 1);
  } finally {
    await fake.close();
  }
});

test("engine: invalid fields are dropped, not fatal", async () => {
  const fake = await startFakeOdoo();
  try {
    const creds = { url: fake.url, database: "waslah_test", username: "admin", password: "admin" };
    const uid = await authenticate(creds);
    const action: ExecutableAction = {
      kind: "ensure_record",
      model: "crm.stage",
      // "color" and "made_up" are not fields on crm.stage in our schema.
      match: { name: "جديد" },
      values: { name: "جديد", sequence: 10, color: 5, made_up: "x" },
    };

    const res = await executeAction(action, creds, uid, false);
    assert.equal(res.status, "applied");
    assert.match(res.message, /تُجوهلت حقول غير متوفرة/, "reports the dropped fields");
    const rec = fake.records("crm.stage")[0];
    assert.equal(rec.name, "جديد");
    assert.equal("made_up" in rec, false, "invented field not written");
    assert.equal("color" in rec, false, "invented field not written");
  } finally {
    await fake.close();
  }
});

test("engine: write_record updates then skips when already set", async () => {
  const fake = await startFakeOdoo();
  try {
    const creds = { url: fake.url, database: "waslah_test", username: "admin", password: "admin" };
    const uid = await authenticate(creds);
    const action: ExecutableAction = {
      kind: "write_record",
      model: "res.company",
      match: { id: 1 },
      values: { vat: "300000000000003" },
    };

    const first = await executeAction(action, creds, uid, false);
    assert.equal(first.status, "applied");
    assert.equal(fake.records("res.company")[0].vat, "300000000000003");

    const second = await executeAction(action, creds, uid, false);
    assert.equal(second.status, "skipped", "no write when the value already matches");
  } finally {
    await fake.close();
  }
});

test("engine: install_module installs once, then reports already installed", async () => {
  const fake = await startFakeOdoo();
  try {
    const creds = { url: fake.url, database: "waslah_test", username: "admin", password: "admin" };
    const uid = await authenticate(creds);
    const action: ExecutableAction = { kind: "install_module", module: "fleet" };

    const first = await executeAction(action, creds, uid, false);
    assert.equal(first.status, "applied");
    assert.ok(fake.installed("fleet"));

    const second = await executeAction(action, creds, uid, false);
    assert.equal(second.status, "skipped");
  } finally {
    await fake.close();
  }
});

test("engine: unknown model for an uninstalled app fails clearly", async () => {
  const fake = await startFakeOdoo();
  try {
    const creds = { url: fake.url, database: "waslah_test", username: "admin", password: "admin" };
    const uid = await authenticate(creds);
    // mrp.production isn't in the engine's MODEL_MODULE map, and mrp isn't installed,
    // so the engine can't auto-provision it — it should fail with a clear message,
    // not crash.
    const action: ExecutableAction = {
      kind: "ensure_record",
      model: "mrp.production",
      match: { name: "أمر تصنيع 1" },
      values: { name: "أمر تصنيع 1" },
    };
    const res = await executeAction(action, creds, uid, false);
    assert.equal(res.status, "failed");
    assert.match(res.message, /غير متاح/);
  } finally {
    await fake.close();
  }
});

test("engine: dry-run previews without writing", async () => {
  const fake = await startFakeOdoo();
  try {
    const creds = { url: fake.url, database: "waslah_test", username: "admin", password: "admin" };
    const uid = await authenticate(creds);
    await executeAction({ kind: "install_module", module: "crm" }, creds, uid, false);
    const action: ExecutableAction = {
      kind: "ensure_record",
      model: "crm.stage",
      match: { name: "معاينة" },
      values: { name: "معاينة" },
    };
    const preview = await executeAction(action, creds, uid, true);
    assert.equal(preview.status, "preview");
    assert.equal(fake.count("crm.stage"), 0, "dry-run wrote nothing");
  } finally {
    await fake.close();
  }
});
