import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const migration = readFileSync("supabase/migrations/20261030120000_salary_cashbook_future_only.sql", "utf8");
const detach = readFileSync("docs/rollback/salary-cashbook-detach.sql", "utf8");
let db: PGlite;
const teacher = "00000000-0000-4000-8000-000000000001";
const teacher2 = "00000000-0000-4000-8000-000000000002";
const salary = "10000000-0000-4000-8000-000000000001";
const salary2 = "10000000-0000-4000-8000-000000000002";
const rows = async (sql: string) => (await db.query(sql)).rows as Record<string, unknown>[];
const enable = () => db.exec("UPDATE public.salary_cashbook_integration SET enabled=true WHERE id=1");
const insert = (id = salary, overrides = "", teacherId = teacher) => db.exec(`
  INSERT INTO public.teacher_salaries(id,teacher_id,month,net_paid,date_paid,payment_mode,
    base_salary,loan_deduction,other_deduction,bonus_amount,attendance_deduction,notes)
  VALUES ('${id}','${teacherId}','2026-10',23000,
    (clock_timestamp() AT TIME ZONE 'Asia/Karachi')::date,'cash',30000,7000,0,0,0,'Test payment') ${overrides}`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    SET TIME ZONE 'Asia/Karachi';
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
    CREATE FUNCTION public.has_permission(uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
    CREATE TABLE public.teachers(id uuid PRIMARY KEY, name text);
    CREATE TABLE public.teacher_salaries(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), teacher_id uuid REFERENCES public.teachers(id) ON DELETE CASCADE,
      month text, net_paid numeric, date_paid date, payment_mode text, base_salary numeric,
      loan_deduction numeric, other_deduction numeric, bonus_amount numeric, attendance_deduction numeric, notes text);
    INSERT INTO public.teachers VALUES ('${teacher}','Test teacher'),('${teacher2}','Second teacher');
    GRANT USAGE ON SCHEMA public,auth TO authenticated;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.teacher_salaries TO authenticated;
    ALTER TABLE public.teacher_salaries ENABLE ROW LEVEL SECURITY;
    CREATE POLICY test_salary_permission ON public.teacher_salaries TO authenticated
      USING (current_setting('test.salary_access',true)='yes')
      WITH CHECK (current_setting('test.salary_access',true)='yes');
  `);
  await db.exec(readFileSync("supabase/migrations/20261014120000_create_isolated_cashbook.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20261015130000_cashbook_optional_customer.sql", "utf8"));
  await db.exec(migration);
}, 60000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec(`RESET ROLE;
    UPDATE public.salary_cashbook_integration SET enabled=false WHERE id=1;
    TRUNCATE public.teacher_salaries CASCADE;
    TRUNCATE public.salary_cashbook_audit;
    UPDATE public.cashbook_settings SET currency='PKR' WHERE id=1;`);
});

describe("salary Cash Book database integration", () => {
  it("installs disabled and does not post salaries until activated", async () => {
    await insert();
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
  });
  it("posts only net paid, with date, teacher, mode, source and deduction breakdown", async () => {
    await enable(); await insert();
    const [entry] = await rows("SELECT * FROM public.cashbook_transactions");
    expect(entry).toMatchObject({ amount: "23000.00", type: "cash_out", category: "Salary",
      customer_id: null, customer_name: "Test teacher", payment_mode: "Cash", source_salary_id: salary });
    expect(entry.remarks).toContain("Loan/advance deductions: 7000");
    expect(await rows("SELECT * FROM public.salary_cashbook_audit WHERE action='INSERT'")).toHaveLength(1);
    expect(await rows("SELECT * FROM public.cashbook_customers")).toHaveLength(0);
  });
  it("does not backfill old salaries, including edits after activation", async () => {
    await insert(); await enable();
    await db.exec(`UPDATE public.teacher_salaries SET net_paid=20000 WHERE id='${salary}'`);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
  });
  it("skips new backdated payments, independent of salary month", async () => {
    await enable();
    await db.exec(`INSERT INTO public.teacher_salaries(id,teacher_id,month,net_paid,date_paid,payment_mode)
      VALUES ('${salary}','${teacher}','2020-01',100,'2020-01-01','cash')`);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    await insert(salary2, "", teacher2);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(1);
  });
  it("normalizes Online and keeps the same entry on source corrections", async () => {
    await enable(); await insert();
    const [before] = await rows("SELECT id FROM public.cashbook_transactions");
    await db.exec(`UPDATE public.teacher_salaries SET net_paid=24000,payment_mode=' Online ',notes='Corrected' WHERE id='${salary}'`);
    const [after] = await rows("SELECT * FROM public.cashbook_transactions");
    expect(after.id).toBe(before.id);
    expect(after.amount).toBe("24000.00"); expect(after.payment_mode).toBe("Online");
    expect(after.remarks).toContain("Corrected");
    expect(await rows("SELECT * FROM public.salary_cashbook_audit WHERE action='UPDATE'")).toHaveLength(1);
  });
  it("protects linked entries from direct edits, source removal, spoofing and deletion", async () => {
    await enable(); await insert();
    for (const sql of [
      "UPDATE public.cashbook_transactions SET amount=1",
      "UPDATE public.cashbook_transactions SET source_salary_id=NULL",
      "DELETE FROM public.cashbook_transactions",
    ]) await expect(db.exec(sql)).rejects.toThrow(/Teacher Salaries|source link/);
    await db.exec(`SELECT set_config('app.salary_cashbook_source','${salary}',false)`);
    await expect(db.exec("UPDATE public.cashbook_transactions SET amount=1")).rejects.toThrow(/Teacher Salaries/);
    await db.exec("SELECT set_config('app.salary_cashbook_source','',false)");
    expect((await rows("SELECT amount FROM public.cashbook_transactions"))[0].amount).toBe("23000.00");
  });
  it("rejects duplicate request IDs but preserves legitimate same-month partial payments", async () => {
    await enable(); await insert();
    await expect(insert()).rejects.toThrow(/duplicate key/);
    await insert(salary2);
    expect(await rows("SELECT * FROM public.teacher_salaries")).toHaveLength(2);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(2);
  });
  it("cancels source and derived entry together, retaining the audit snapshots", async () => {
    await enable(); await insert();
    await db.exec(`DELETE FROM public.teacher_salaries WHERE id='${salary}'`);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.teacher_salaries")).toHaveLength(0);
    expect((await rows("SELECT previous_entry FROM public.salary_cashbook_audit WHERE action='DELETE'"))[0].previous_entry).toMatchObject({ source_salary_id: salary });
  });
  it("disables only new posts and still synchronizes existing links", async () => {
    await enable(); await insert();
    await db.exec("UPDATE public.salary_cashbook_integration SET enabled=false WHERE id=1");
    await insert(salary2, "", teacher2);
    await db.exec(`UPDATE public.teacher_salaries SET net_paid=21000 WHERE id='${salary}'`);
    expect((await rows("SELECT amount FROM public.cashbook_transactions"))).toEqual([{ amount: "21000.00" }]);
    await enable();
    await db.exec(`UPDATE public.teacher_salaries SET net_paid=10000 WHERE id='${salary2}'`);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(1);
  });
  it("skips zero cash movements and rejects negative eligible payments atomically", async () => {
    await enable();
    await db.exec(`INSERT INTO public.teacher_salaries(id,teacher_id,month,net_paid,date_paid,payment_mode)
      VALUES ('${salary}','${teacher}','2026-10',0,current_date,'cash')`);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    await expect(db.exec(`INSERT INTO public.teacher_salaries(id,teacher_id,month,net_paid,date_paid,payment_mode)
      VALUES ('${salary2}','${teacher2}','2026-10',-1,current_date,'cash')`)).rejects.toThrow(/non-negative/);
    expect(await rows("SELECT * FROM public.teacher_salaries")).toHaveLength(1);
  });
  it("rolls back the salary and audit when Cash Book fails", async () => {
    await enable();
    await db.exec("ALTER TABLE public.cashbook_transactions ADD CONSTRAINT test_failure CHECK (amount < 100)");
    try {
      await expect(insert()).rejects.toThrow(/test_failure/);
      expect(await rows("SELECT * FROM public.teacher_salaries")).toHaveLength(0);
      expect(await rows("SELECT * FROM public.salary_cashbook_audit")).toHaveLength(0);
    } finally { await db.exec("ALTER TABLE public.cashbook_transactions DROP CONSTRAINT test_failure"); }
  });
  it("requires PKR and rejects unsupported modes without a partial salary", async () => {
    await db.exec("UPDATE public.cashbook_settings SET currency='USD'");
    await enable(); await expect(insert()).rejects.toThrow(/PKR/);
    await db.exec("UPDATE public.cashbook_settings SET currency='PKR'");
    await expect(db.exec(`INSERT INTO public.teacher_salaries(id,teacher_id,month,net_paid,date_paid,payment_mode)
      VALUES ('${salary}','${teacher}','2026-10',100,current_date,'split')`)).rejects.toThrow(/Cash or Online/);
    expect(await rows("SELECT * FROM public.teacher_salaries")).toHaveLength(0);
  });
  it("allows manual ledger edits and blocks currency changes while linked", async () => {
    await enable(); await insert();
    await expect(db.exec("UPDATE public.cashbook_settings SET currency='USD'")).rejects.toThrow(/PKR/);
    await db.exec(`INSERT INTO public.cashbook_transactions(type,transaction_date,transaction_time,amount,customer_name,category,payment_mode)
      VALUES ('cash_in',current_date,'12:00',500,'No customer','Sales','Cash');
      UPDATE public.cashbook_transactions SET amount=600 WHERE source_salary_id IS NULL;`);
    expect((await rows("SELECT amount FROM public.cashbook_transactions WHERE source_salary_id IS NULL"))[0].amount).toBe("600.00");
  });
  it("lets salary-only writers post through RLS without direct Cash Book privileges", async () => {
    await enable();
    await db.exec("REVOKE ALL ON public.cashbook_transactions FROM authenticated; SET ROLE authenticated; SELECT set_config('test.salary_access','yes',false)");
    try {
      await insert();
      await expect(db.exec("SELECT * FROM public.salary_cashbook_integration")).rejects.toThrow(/permission denied/);
      await expect(db.exec("SELECT * FROM public.salary_cashbook_audit")).rejects.toThrow(/permission denied/);
      await expect(db.exec("SELECT public.sync_salary_cashbook()")).rejects.toThrow(/permission denied/);
    } finally { await db.exec("RESET ROLE; GRANT SELECT,INSERT,UPDATE,DELETE ON public.cashbook_transactions TO authenticated"); }
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(1);
  });
  it("does not let unauthorized salary writers invoke the integration", async () => {
    await enable(); await db.exec("SET ROLE authenticated; SELECT set_config('test.salary_access','no',false)");
    try { await expect(insert()).rejects.toThrow(/row-level security/); }
    finally { await db.exec("RESET ROLE"); }
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
  });
  it("fully detaches without deleting salaries, cash movements or audit", async () => {
    await enable(); await insert();
    await db.exec(detach);
    expect(await rows("SELECT * FROM public.teacher_salaries")).toHaveLength(1);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(1);
    expect(await rows("SELECT * FROM public.salary_cashbook_audit")).toHaveLength(1);
    await db.exec("UPDATE public.cashbook_transactions SET amount=22000");
    // Restore the test fixture only; production reinstallation requires reconciliation.
    await db.exec("DROP TABLE public.salary_cashbook_audit");
    await db.exec(migration);
  });
});
