import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20261103120000_teacher_advance_recovery.sql","utf8");
let db: PGlite;
const teacher="00000000-0000-4000-8000-000000000001";
const advance="10000000-0000-4000-8000-000000000001";
const salary="20000000-0000-4000-8000-000000000001";
const rows=async (query:string)=>(await db.query(query)).rows as Record<string,unknown>[];
const issue=async (amount=5000,month="2026-11",id=advance)=>db.exec(`INSERT INTO public.teacher_advances(id,teacher_id,month,amount,date_given,deduction_month) VALUES('${id}','${teacher}','2026-10',${amount},'2026-10-31','${month}')`);
const pay=async (recovery=5000,net=25000,month="2026-11",id=salary)=>db.exec(`INSERT INTO public.teacher_salaries(id,teacher_id,month,base_salary,loan_deduction,net_paid,date_paid,advance_deduction_snapshot,advance_recovery_amount) VALUES('${id}','${teacher}','${month}',30000,${recovery},${net},'2099-11-03',${recovery},${recovery})`);
beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`SET TIME ZONE 'Asia/Karachi'; CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.user_id',true),'')::uuid$$;
    CREATE FUNCTION public.has_permission(uuid,text) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
    CREATE TABLE public.teachers(id uuid PRIMARY KEY,name text);
    INSERT INTO public.teachers VALUES('${teacher}','Iqbal');
    CREATE TABLE public.teacher_salary_settings(id integer PRIMARY KEY,annual_increment_percentage numeric);
    INSERT INTO public.teacher_salary_settings VALUES(1,0);
    CREATE TABLE public.teacher_advances(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),teacher_id uuid REFERENCES public.teachers(id),month text NOT NULL,amount numeric NOT NULL DEFAULT 0,date_given date NOT NULL,payment_mode text DEFAULT 'cash',notes text DEFAULT '',proof_image_url text DEFAULT '',created_at timestamptz DEFAULT now());
    CREATE TABLE public.teacher_salaries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),teacher_id uuid REFERENCES public.teachers(id),month text NOT NULL,base_salary numeric DEFAULT 30000,loan_deduction numeric DEFAULT 0,net_paid numeric DEFAULT 0,other_deduction numeric DEFAULT 0,bonus_amount numeric DEFAULT 0,attendance_deduction numeric DEFAULT 0,payment_mode text DEFAULT 'cash',notes text DEFAULT '',date_paid date);
    GRANT USAGE ON SCHEMA public,auth TO authenticated;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.teacher_advances,public.teacher_salaries TO authenticated;
    ALTER TABLE public.teacher_salaries ENABLE ROW LEVEL SECURITY;
    CREATE POLICY test_salary_access ON public.teacher_salaries TO authenticated USING(current_setting('test.salary_access',true)='yes') WITH CHECK(current_setting('test.salary_access',true)='yes');
  `);
  await db.exec(readFileSync("supabase/migrations/20261014120000_create_isolated_cashbook.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20261015130000_cashbook_optional_customer.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20261030120000_salary_cashbook_future_only.sql","utf8"));
  await db.exec(sql);
},60000);
beforeEach(async()=>{
  await db.exec(`RESET ROLE; SELECT set_config('test.user_id','',false); UPDATE public.salary_cashbook_integration SET enabled=false;
    TRUNCATE public.teacher_salaries,public.teacher_advances CASCADE; TRUNCATE public.teacher_advance_recovery_audit;
    UPDATE public.teacher_salary_settings SET advance_recovery_enabled=true;`);
});
afterAll(async()=>{await db?.close();});
describe("tracked advance recovery",()=>{
  it("preserves primary-key replay errors after recovery so safe client retries can confirm the saved row",async()=>{
    await issue(); await pay();
    await expect(pay()).rejects.toMatchObject({code:"23505"});
    await expect(issue()).rejects.toMatchObject({code:"23505"});
    expect(await rows("SELECT * FROM public.teacher_advance_recoveries")).toHaveLength(1);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("5000.00");
  });
  it("keeps October paid and deducts a 31 October advance from November once",async()=>{
    await pay(0,30000,"2026-10"); await issue();
    await pay(5000,25000,"2026-11","20000000-0000-4000-8000-000000000002");
    expect((await rows("SELECT month,date_given,deduction_month,recovered_amount FROM public.teacher_advances"))[0]).toMatchObject({month:"2026-10",deduction_month:"2026-11",recovered_amount:"5000.00"});
    expect(await rows("SELECT * FROM public.teacher_advance_recoveries")).toHaveLength(1);
    expect((await rows("SELECT net_paid FROM public.teacher_salaries WHERE month='2026-10'"))[0].net_paid).toBe("30000");
    await pay(0,30000,"2026-12","20000000-0000-4000-8000-000000000003");
    expect(await rows("SELECT * FROM public.teacher_advance_recoveries")).toHaveLength(1);
  });
  it("rejects assigning an advance to an already fully settled month",async()=>{
    await pay(0,30000,"2026-10");
    await expect(issue(5000,"2026-10")).rejects.toThrow(/already settled/);
    expect(await rows("SELECT * FROM public.teacher_advances")).toHaveLength(0);
  });
  it("allows a partial month's recovery and later top-up without repeating deductions",async()=>{
    await pay(0,10000,"2026-11"); await issue();
    await pay(5000,5000,"2026-11","20000000-0000-4000-8000-000000000002");
    await pay(0,10000,"2026-11","20000000-0000-4000-8000-000000000003");
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("5000.00");
  });
  it("carries an unrecovered remainder forward without copying the advance",async()=>{
    await issue(40000); await pay(30000,0);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("30000.00");
    await pay(10000,20000,"2026-12","20000000-0000-4000-8000-000000000002");
    expect(await rows("SELECT * FROM public.teacher_advances")).toHaveLength(1);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("40000.00");
  });
  it("restores recovery on salary cancellation and retains audit",async()=>{
    await issue(); await pay(); await db.exec(`DELETE FROM public.teacher_salaries WHERE id='${salary}'`);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("0.00");
    expect(await rows("SELECT * FROM public.teacher_advance_recoveries")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.teacher_advance_recovery_audit WHERE action='DELETE'")).toHaveLength(1);
  });
  it("releases reduced recovery on correction and blocks recovery beyond the advance",async()=>{
    await issue(); await pay();
    await db.exec(`UPDATE public.teacher_salaries SET advance_recovery_amount=3000,advance_deduction_snapshot=3000,loan_deduction=3000,net_paid=27000 WHERE id='${salary}'`);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("3000.00");
    await expect(db.exec(`UPDATE public.teacher_salaries SET advance_recovery_amount=6000,advance_deduction_snapshot=6000,loan_deduction=6000,net_paid=24000 WHERE id='${salary}'`)).rejects.toThrow(/exceeds outstanding/);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("3000.00");
  });
  it("rolls back salary, recovery and Cash Book together if allocation fails",async()=>{
    await issue(); await db.exec("UPDATE public.salary_cashbook_integration SET enabled=true");
    await expect(pay(6000,24000)).rejects.toThrow(/recovery changed/);
    expect(await rows("SELECT * FROM public.teacher_salaries")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("0.00");
    await pay();
    expect((await rows("SELECT amount FROM public.cashbook_transactions"))[0].amount).toBe("25000.00");
  });
  it("does not alter historical salary snapshots when a later advance is inserted",async()=>{
    await pay(0,30000,"2026-10"); const before=await rows("SELECT * FROM public.teacher_salaries"); await issue();
    expect(await rows("SELECT * FROM public.teacher_salaries")).toEqual(before);
  });
  it("protects recovered advances, balances, linkage writes and historical enrolment",async()=>{
    await issue(); await pay();
    await expect(db.exec(`UPDATE public.teacher_advances SET amount=6000 WHERE id='${advance}'`)).rejects.toThrow(/locked/);
    await expect(db.exec(`DELETE FROM public.teacher_advances WHERE id='${advance}'`)).rejects.toThrow(/cannot be deleted/);
    await db.exec(`SET ROLE authenticated; SELECT set_config('test.user_id','${teacher}',false)`);
    try {
      await expect(db.exec("UPDATE public.teacher_advances SET recovered_amount=0")).rejects.toThrow(/maintained by salary/);
      await expect(db.exec("DELETE FROM public.teacher_advance_recoveries")).rejects.toThrow(/permission denied/);
      await expect(db.exec("SELECT * FROM public.teacher_advance_recovery_audit")).rejects.toThrow(/permission denied/);
    } finally { await db.exec("RESET ROLE"); }
  });
  it("rejects stale clients that omit a pending tracked deduction",async()=>{
    await issue();
    await expect(db.exec(`INSERT INTO public.teacher_salaries(teacher_id,month,net_paid,date_paid) VALUES('${teacher}','2026-11',30000,'2026-11-03')`)).rejects.toThrow(/Refresh the salary screen/);
    await expect(pay(0,30000)).rejects.toThrow(/recovery changed/);
  });
  it("supports payroll-only roles without granting recovery-table writes",async()=>{
    await issue(); await db.exec("SET ROLE authenticated; SELECT set_config('test.salary_access','yes',false)");
    try { await pay(); } finally { await db.exec("RESET ROLE"); }
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("5000.00");
  });
  it("does not allocate when salary RLS rejects the original payment",async()=>{
    await issue(); await db.exec("SET ROLE authenticated; SELECT set_config('test.salary_access','no',false)");
    try { await expect(pay()).rejects.toThrow(/row-level security/); } finally { await db.exec("RESET ROLE"); }
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("0.00");
  });
  it("allows disabling new scheduling while existing recoveries continue",async()=>{
    await issue(); await db.exec("UPDATE public.teacher_salary_settings SET advance_recovery_enabled=false");
    await expect(issue(1000,"2026-12","10000000-0000-4000-8000-000000000002")).rejects.toThrow(/disabled/);
    await pay(); expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("5000.00");
  });
  it("requires explicit administrator review to schedule an existing legacy advance",async()=>{
    await db.exec(`UPDATE public.teacher_salary_settings SET advance_recovery_enabled=false;
      INSERT INTO public.teacher_advances(id,teacher_id,month,amount,date_given) VALUES('${advance}','${teacher}','2026-10',5000,'2026-10-31');
      UPDATE public.teacher_salary_settings SET advance_recovery_enabled=true;
      SET ROLE authenticated; SELECT set_config('test.user_id','${teacher}',false);`);
    try { await expect(db.exec(`UPDATE public.teacher_advances SET deduction_month='2026-11' WHERE id='${advance}'`)).rejects.toThrow(/administrator SQL review/); }
    finally { await db.exec("RESET ROLE; SELECT set_config('test.user_id','',false)"); }
    await db.exec(`UPDATE public.teacher_advances SET deduction_month='2026-11' WHERE id='${advance}'`);
    expect((await rows("SELECT deduction_month FROM public.teacher_advances"))[0].deduction_month).toBe("2026-11");
  });
  it("refuses destructive removal after use, and can remove a genuinely unused installation",async()=>{
    await issue();
    const rollback=readFileSync("docs/rollback/advance-recovery-remove-unused.sql","utf8");
    await expect(db.exec(rollback)).rejects.toThrow(/has been used/);
    await db.exec("ROLLBACK");
    expect(await rows("SELECT * FROM public.teacher_advances")).toHaveLength(1);
    await db.exec("TRUNCATE public.teacher_salaries,public.teacher_advances CASCADE; TRUNCATE public.teacher_advance_recovery_audit");
    await db.exec(rollback);
    expect(await rows("SELECT * FROM public.teachers")).toHaveLength(1);
    await db.exec(sql);
  });
});
