import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

let db: PGlite;
const teacher = "00000000-0000-4000-8000-000000000001";
const loan = "10000000-0000-4000-8000-000000000001";
const advance = "20000000-0000-4000-8000-000000000001";
const salary = "30000000-0000-4000-8000-000000000001";
const rows = async (sql: string) => (await db.query(sql)).rows as Record<string, unknown>[];
const enable = (kind = "") => db.exec(`UPDATE public.teacher_disbursement_cashbook_integration SET enabled=true ${kind ? `WHERE source_kind='${kind}'` : ""}`);
const issueLoan = (mode="cash", date="2099-10-31") => db.exec(`INSERT INTO public.teacher_loans(id,teacher_id,amount,remaining,date_issued,payment_mode,proof_image_url) VALUES('${loan}','${teacher}',10000,10000,'${date}','${mode}','proof')`);
const issueAdvance = (mode="cash", date="2099-10-31") => db.exec(`INSERT INTO public.teacher_advances(id,teacher_id,amount,month,date_given,payment_mode,proof_image_url,deduction_month) VALUES('${advance}','${teacher}',5000,'${date.slice(0,7)}','${date}','${mode}','proof','2099-11')`);
const reviewedAdvance='237f7da5-5c4e-4281-8115-305852c013f2';
const seedReviewedMissingAdvance=async()=>{
  // Only the isolated fixture bypasses triggers, to recreate the supplied missing-link state.
  await db.exec(`INSERT INTO public.teachers(id,name) VALUES('865c7d6e-577b-4d11-8027-8e68c73d844b','Iqbal Sahib') ON CONFLICT DO NOTHING;
    ALTER TABLE public.teacher_disbursement_cashbook_integration DISABLE TRIGGER teacher_disbursement_cashbook_activation;
    UPDATE public.teacher_disbursement_cashbook_integration SET enabled=true,activated_at='2026-11-04 09:24:02.936771+00' WHERE source_kind='advance';
    ALTER TABLE public.teacher_disbursement_cashbook_integration ENABLE TRIGGER teacher_disbursement_cashbook_activation;
    ALTER TABLE public.teacher_advances DISABLE TRIGGER advance_cashbook_post;
    INSERT INTO public.teacher_advances(id,teacher_id,month,amount,date_given,payment_mode,notes,deduction_month,created_at)
    VALUES('${reviewedAdvance}','865c7d6e-577b-4d11-8027-8e68c73d844b','2026-11',5000,'2026-11-04','cash','Advance salary','2026-11','2026-11-04 12:15:48.554832+00');
    ALTER TABLE public.teacher_advances ENABLE TRIGGER advance_cashbook_post;`);
};
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`SET TIME ZONE 'Asia/Karachi'; CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.user_id',true),'')::uuid$$;
    CREATE FUNCTION public.has_permission(uuid,text) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
    CREATE TABLE public.teachers(id uuid PRIMARY KEY,name text);
    INSERT INTO public.teachers VALUES('${teacher}','Iqbal');
    CREATE TABLE public.teacher_salary_settings(id integer PRIMARY KEY,annual_increment_percentage numeric);
    INSERT INTO public.teacher_salary_settings VALUES(1,0);
    CREATE TABLE public.teacher_loans(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),teacher_id uuid REFERENCES public.teachers(id) ON DELETE CASCADE,amount numeric,remaining numeric,date_issued date,notes text DEFAULT '',status text DEFAULT 'active',repayment_type text DEFAULT 'manual',created_at timestamptz DEFAULT now());
    CREATE TABLE public.teacher_advances(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),teacher_id uuid REFERENCES public.teachers(id) ON DELETE CASCADE,month text NOT NULL,amount numeric NOT NULL DEFAULT 0,date_given date NOT NULL,payment_mode text DEFAULT 'cash',notes text DEFAULT '',proof_image_url text DEFAULT '',created_at timestamptz DEFAULT now());
    CREATE TABLE public.teacher_salaries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),teacher_id uuid REFERENCES public.teachers(id) ON DELETE CASCADE,month text NOT NULL,base_salary numeric DEFAULT 43000,loan_deduction numeric DEFAULT 0,net_paid numeric DEFAULT 0,other_deduction numeric DEFAULT 0,bonus_amount numeric DEFAULT 0,attendance_deduction numeric DEFAULT 0,payment_mode text DEFAULT 'cash',notes text DEFAULT '',date_paid date);
    GRANT USAGE ON SCHEMA public,auth TO authenticated;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.teacher_loans,public.teacher_advances,public.teacher_salaries TO authenticated;
    ALTER TABLE public.teacher_loans ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.teacher_advances ENABLE ROW LEVEL SECURITY;
    CREATE POLICY test_loan_access ON public.teacher_loans TO authenticated USING(current_setting('test.teacher_access',true)='yes') WITH CHECK(current_setting('test.teacher_access',true)='yes');
    CREATE POLICY test_advance_access ON public.teacher_advances TO authenticated USING(current_setting('test.teacher_access',true)='yes') WITH CHECK(current_setting('test.teacher_access',true)='yes');
  `);
  for (const file of ["20261014120000_create_isolated_cashbook.sql", "20261015130000_cashbook_optional_customer.sql", "20261030120000_salary_cashbook_future_only.sql", "20261103120000_teacher_advance_recovery.sql", "20261104120000_teacher_disbursement_cashbook.sql", "20261113120000_teacher_bank_transfer.sql"]) {
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
  }
}, 60000);
beforeEach(async () => {
  await db.exec(`RESET ROLE; SELECT set_config('test.user_id','',false);
    UPDATE public.teacher_disbursement_cashbook_integration SET enabled=false;
    UPDATE public.salary_cashbook_integration SET enabled=false;
    TRUNCATE public.teacher_loans,public.teacher_advances,public.teacher_salaries CASCADE;
    TRUNCATE public.teacher_disbursement_cashbook_audit,public.salary_cashbook_audit,public.teacher_advance_recovery_audit;
    UPDATE public.teacher_salary_settings SET advance_recovery_enabled=true;
    UPDATE public.cashbook_settings SET currency='PKR';`);
});
afterAll(async () => { await db?.close(); });

describe("teacher loan and advance Cash Book posting", () => {
  it("posts Bank Transfer loans, advances and salaries with their own payment mode", async () => {
    await enable();
    await db.exec(`INSERT INTO public.teacher_loans(id,teacher_id,amount,remaining,date_issued,payment_mode)
      VALUES('${loan}','${teacher}',10000,10000,'2099-10-31','bank_transfer');
      INSERT INTO public.teacher_advances(id,teacher_id,amount,month,date_given,payment_mode,deduction_month)
      VALUES('${advance}','${teacher}',5000,'2099-10','2099-10-31','bank_transfer','2099-11');`);
    await db.exec(`UPDATE public.teacher_loans SET proof_image_url='' WHERE id='${loan}';
      UPDATE public.teacher_advances SET proof_image_url='' WHERE id='${advance}';`);
    await db.exec(`ALTER TABLE public.teacher_salaries ADD COLUMN IF NOT EXISTS proof_image_url text;
      UPDATE public.salary_cashbook_integration SET enabled=true;`);
    await db.exec(`INSERT INTO public.teacher_salaries(id,teacher_id,month,date_paid,net_paid,payment_mode,proof_image_url)
      VALUES('${salary}','${teacher}','2099-10','2099-10-31',1000,'bank_transfer','');`);
    const entries = await rows("SELECT payment_mode,type,category FROM public.cashbook_transactions");
    expect(entries).toHaveLength(3);
    expect(entries.every(entry => entry.payment_mode === "Bank Transfer" && entry.type === "cash_out")).toBe(true);
    expect(entries.map(entry => entry.category).sort()).toEqual(["Advance Salary", "Salary", "Teacher Loan"]);
    await db.exec(`UPDATE public.teacher_loans SET payment_mode='cash' WHERE id='${loan}'`);
    expect(await rows(`SELECT payment_mode FROM public.cashbook_transactions WHERE source_loan_id='${loan}'`)).toEqual([{payment_mode:"Cash"}]);
  });

  it("installs disabled, with separate switches and no historical backfill", async () => {
    await issueLoan(); await issueAdvance();
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    await enable();
    await db.exec("UPDATE public.teacher_loans SET notes='reviewed'; UPDATE public.teacher_advances SET notes='reviewed'");
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
  });
  it.each(["cash","online"])("posts both disbursements once with correct sources, dates, teacher and %s mode", async mode => {
    await enable(); await issueLoan(mode); await issueAdvance(mode);
    const entries=await rows("SELECT * FROM public.cashbook_transactions ORDER BY amount");
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({source_advance_id:advance,category:"Advance Salary",amount:"5000.00",type:"cash_out",customer_name:"Iqbal",customer_id:null,payment_mode:mode==='cash'?'Cash':'Online'});
    expect(entries[1]).toMatchObject({source_loan_id:loan,category:"Teacher Loan",amount:"10000.00",transaction_date:new Date("2099-10-31T00:00:00Z"),customer_name:"Iqbal"});
    await expect(issueLoan(mode)).rejects.toMatchObject({code:"23505"});
    await expect(issueAdvance(mode)).rejects.toMatchObject({code:"23505"});
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(2);
  });
  it("does not post an old advance when an administrator schedules its November recovery",async()=>{
    await db.exec(`UPDATE public.teacher_salary_settings SET advance_recovery_enabled=false;
      INSERT INTO public.teacher_advances(id,teacher_id,month,amount,date_given,payment_mode) VALUES('${advance}','${teacher}','2026-10',5000,'2026-10-31','cash');
      UPDATE public.teacher_salary_settings SET advance_recovery_enabled=true;`);
    await enable();
    await db.exec(`UPDATE public.teacher_advances SET deduction_month='2026-11' WHERE id='${advance}'`);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    expect((await rows("SELECT month,deduction_month,recovered_amount FROM public.teacher_advances"))[0]).toMatchObject({month:'2026-10',deduction_month:'2026-11',recovered_amount:'0.00'});
  });
  it("posts an advance issued on the activation day in Pakistan time",async()=>{
    await enable('advance');
    const [{day}]=await rows("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Karachi')::date::text AS day");
    await issueAdvance('cash',String(day));
    const [entry]=await rows("SELECT source_advance_id,transaction_date::text AS paid_date,amount FROM public.cashbook_transactions");
    expect(entry).toMatchObject({source_advance_id:advance,paid_date:day,amount:'5000.00'});
  });
  it("keeps switches independent and skips backdated disbursements", async () => {
    await enable('loan'); await issueLoan('cash','2020-01-01'); await issueAdvance();
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    expect((await rows("SELECT enabled FROM public.salary_cashbook_integration"))[0].enabled).toBe(false);
  });
  it("updates one linked entry even while disabled; plan/balance changes create no cash movement", async () => {
    await enable(); await issueLoan(); await issueAdvance();
    const before=await rows("SELECT * FROM public.cashbook_transactions ORDER BY id");
    await db.exec("UPDATE public.teacher_loans SET remaining=5000,status='active',repayment_type='percentage'; UPDATE public.teacher_advances SET deduction_month='2099-12'");
    expect(await rows("SELECT * FROM public.cashbook_transactions ORDER BY id")).toEqual(before);
    await db.exec("UPDATE public.teacher_disbursement_cashbook_integration SET enabled=false; UPDATE public.teacher_loans SET amount=9000,notes='correction'; UPDATE public.teacher_advances SET notes='correction'");
    const after=await rows("SELECT * FROM public.cashbook_transactions ORDER BY id");
    expect(after.map(e=>e.id)).toEqual(before.map(e=>e.id));
    expect((await rows("SELECT amount FROM public.cashbook_transactions WHERE source_loan_id IS NOT NULL"))[0].amount).toBe('9000.00');
    expect(await rows("SELECT * FROM public.teacher_disbursement_cashbook_audit WHERE action='UPDATE'")).toHaveLength(2);
  });
  it("combines salary deductions and advance recovery without duplicate cash movements", async () => {
    await enable(); await db.exec("UPDATE public.salary_cashbook_integration SET enabled=true");
    await issueLoan(); await issueAdvance();
    await db.exec(`INSERT INTO public.teacher_salaries(id,teacher_id,month,base_salary,loan_deduction,net_paid,date_paid,advance_deduction_snapshot,advance_recovery_amount) VALUES('${salary}','${teacher}','2099-11',43000,15000,28000,'2099-11-05',5000,5000)`);
    expect((await rows("SELECT sum(amount) AS total FROM public.cashbook_transactions"))[0].total).toBe('43000.00');
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(3);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe('5000.00');
    await expect(db.exec(`DELETE FROM public.teacher_advances WHERE id='${advance}'`)).rejects.toThrow(/cannot be deleted/);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(3);
    await db.exec(`DELETE FROM public.teacher_salaries WHERE id='${salary}'`);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe('0.00');
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(2);
  });
  it("blocks manual edits, deletion, spoofed sources and source reassignment", async () => {
    await enable(); await issueLoan(); await issueAdvance();
    await expect(db.exec("UPDATE public.cashbook_transactions SET amount=1 WHERE source_loan_id IS NOT NULL")).rejects.toThrow(/through Teacher Loans/);
    await expect(db.exec("DELETE FROM public.cashbook_transactions WHERE source_advance_id IS NOT NULL")).rejects.toThrow(/through Teacher Loans/);
    await expect(db.exec("UPDATE public.cashbook_transactions SET source_loan_id=NULL WHERE source_loan_id IS NOT NULL")).rejects.toThrow(/cannot change/);
    await expect(db.exec(`INSERT INTO public.cashbook_transactions(type,transaction_date,transaction_time,amount,customer_name,category,payment_mode,source_loan_id) VALUES('cash_out','2099-10-31','12:00',1,'Spoof','Teacher Loan','Cash','${loan}')`)).rejects.toThrow(/through Teacher Loans/);
  });
  it("cancels from source only and preserves audit snapshots", async () => {
    await enable(); await issueLoan(); await issueAdvance();
    await db.exec("DELETE FROM public.teacher_loans; DELETE FROM public.teacher_advances");
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.teacher_disbursement_cashbook_audit WHERE action='DELETE'")).toHaveLength(2);
  });
  it("rejects invalid/missing mode, amount and Online proof atomically", async () => {
    await enable();
    await expect(db.exec(`INSERT INTO public.teacher_loans(teacher_id,amount,date_issued) VALUES('${teacher}',1000,'2099-10-31')`)).rejects.toThrow(/Select Cash, Online or Bank Transfer/);
    await expect(db.exec(`INSERT INTO public.teacher_loans(teacher_id,amount,date_issued,payment_mode) VALUES('${teacher}',1000,'2099-10-31','online')`)).rejects.toThrow(/payment proof/);
    await expect(db.exec(`INSERT INTO public.teacher_loans(teacher_id,amount,date_issued,payment_mode) VALUES('${teacher}',-1,'2099-10-31','cash')`)).rejects.toThrow(/positive disbursement/);
    expect(await rows("SELECT * FROM public.teacher_loans")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
  });
  it("rolls back the source payment when a ledger write fails", async () => {
    await enable();
    await db.exec("ALTER TABLE public.cashbook_transactions ADD CONSTRAINT test_reject_large CHECK(amount<1000)");
    try { await expect(issueLoan()).rejects.toThrow(/test_reject_large/); await expect(issueAdvance()).rejects.toThrow(/test_reject_large/); }
    finally { await db.exec("ALTER TABLE public.cashbook_transactions DROP CONSTRAINT test_reject_large"); }
    expect(await rows("SELECT * FROM public.teacher_loans")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.teacher_advances")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.teacher_disbursement_cashbook_audit")).toHaveLength(0);
  });
  it("supports teacher-only permissions and denies direct config/audit writes", async () => {
    await enable(); await db.exec(`SET ROLE authenticated; SELECT set_config('test.user_id','${teacher}',false); SELECT set_config('test.teacher_access','yes',false)`);
    try {
      await issueLoan(); await issueAdvance();
      await expect(db.exec("UPDATE public.teacher_disbursement_cashbook_integration SET enabled=false")).rejects.toThrow(/permission denied/);
      await expect(db.exec("SELECT * FROM public.teacher_disbursement_cashbook_audit")).rejects.toThrow(/permission denied/);
    } finally { await db.exec("RESET ROLE"); }
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(2);
  });
  it("respects source RLS and locks PKR currency for active integrations/retained links", async () => {
    await enable(); await db.exec("SET ROLE authenticated; SELECT set_config('test.teacher_access','no',false)");
    try { await expect(issueLoan()).rejects.toThrow(/row-level security/); } finally { await db.exec("RESET ROLE"); }
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    await expect(db.exec("UPDATE public.cashbook_settings SET currency='USD'")).rejects.toThrow(/PKR/);
    await issueLoan(); await db.exec("UPDATE public.teacher_disbursement_cashbook_integration SET enabled=false");
    await expect(db.exec("UPDATE public.cashbook_settings SET currency='USD'")).rejects.toThrow(/PKR/);
  });
  it("repairs the reviewed missing advance once, preserves source details, and can undo only that repair",async()=>{
    await seedReviewedMissingAdvance();
    const before=await rows(`SELECT * FROM public.teacher_advances WHERE id='${reviewedAdvance}'`);
    const repair=readFileSync('docs/repairs/20261104-iqbal-advance-cashbook.sql','utf8');
    const undo=readFileSync('docs/repairs/20261104-iqbal-advance-cashbook-undo.sql','utf8');
    await db.exec(repair); await db.exec(repair);
    expect(await rows(`SELECT * FROM public.teacher_advances WHERE id='${reviewedAdvance}'`)).toEqual(before);
    expect((await rows("SELECT * FROM public.cashbook_transactions"))[0]).toMatchObject({source_advance_id:reviewedAdvance,amount:'5000.00',type:'cash_out',category:'Advance Salary',payment_mode:'Cash',customer_name:'Iqbal Sahib'});
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(1);
    expect(await rows("SELECT * FROM public.teacher_disbursement_cashbook_audit")).toHaveLength(1);
    expect(await rows("SELECT oid FROM pg_proc WHERE proname='repair_iqbal_advance_237f7da5'")).toHaveLength(0);
    await db.exec(undo); await db.exec(undo);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.teacher_disbursement_cashbook_audit")).toHaveLength(2);
    expect(await rows(`SELECT * FROM public.teacher_advances WHERE id='${reviewedAdvance}'`)).toEqual(before);
    expect(await rows("SELECT oid FROM pg_proc WHERE proname='undo_iqbal_advance_237f7da5'")).toHaveLength(0);
  });
  it("stops the reviewed advance repair when a same-date manual Cash Out may already cover it",async()=>{
    await seedReviewedMissingAdvance();
    await db.exec("INSERT INTO public.cashbook_transactions(type,transaction_date,transaction_time,amount,customer_id,customer_name,category,payment_mode) VALUES('cash_out','2026-11-04','17:15',5000,NULL,'Manual entry','Advance Salary','Cash')");
    const repair=readFileSync('docs/repairs/20261104-iqbal-advance-cashbook.sql','utf8');
    try { await expect(db.exec(repair)).rejects.toThrow(/Possible existing manual Cash Out/); }
    finally { await db.exec('ROLLBACK'); }
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(1);
    expect(await rows("SELECT * FROM public.teacher_disbursement_cashbook_audit")).toHaveLength(0);
    expect((await rows(`SELECT deduction_month,recovered_amount FROM public.teacher_advances WHERE id='${reviewedAdvance}'`))[0]).toMatchObject({deduction_month:'2026-11',recovered_amount:'0.00'});
  });
  it("detaches only the new integrations while retaining payments, ledger amounts, audit and salary posting",async()=>{
    await enable(); await issueLoan(); await issueAdvance();
    const before=await rows("SELECT id,amount FROM public.cashbook_transactions ORDER BY id");
    await db.exec(readFileSync("docs/rollback/teacher-disbursement-cashbook-detach.sql","utf8"));
    expect(await rows("SELECT id,amount FROM public.cashbook_transactions ORDER BY id")).toEqual(before);
    expect(await rows("SELECT * FROM public.teacher_loans")).toHaveLength(1);
    expect(await rows("SELECT * FROM public.teacher_advances")).toHaveLength(1);
    expect(await rows("SELECT * FROM public.teacher_disbursement_cashbook_audit")).toHaveLength(2);
    await db.exec("UPDATE public.salary_cashbook_integration SET enabled=true");
    await db.exec(`INSERT INTO public.teacher_salaries(id,teacher_id,month,base_salary,loan_deduction,net_paid,date_paid,advance_deduction_snapshot,advance_recovery_amount) VALUES('${salary}','${teacher}','2099-11',43000,5000,38000,'2099-11-05',5000,5000)`);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(3);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe('5000.00');
  });
});
