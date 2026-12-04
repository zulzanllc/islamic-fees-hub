import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

let db: PGlite;
const teacher = "00000000-0000-4000-8000-000000000001";
const first = "20000000-0000-4000-8000-000000000001";
const second = "20000000-0000-4000-8000-000000000002";
const refund = "30000000-0000-4000-8000-000000000001";
const rows = async (sql: string) => (await db.query(sql)).rows as any[];
const pay = (net = 29000, security = 1000, id = first, loan = 0, month = "2099-12", rate = 1000) => db.exec(`INSERT INTO public.teacher_salaries(id,teacher_id,month,base_salary,loan_deduction,net_paid,date_paid,advance_deduction_snapshot,advance_recovery_amount,security_deposit_deduction,security_deposit_rate) VALUES('${id}','${teacher}','${month}',30000,${loan},${net},'2099-12-05',${loan},${loan},${security},${rate})`);
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`SET TIME ZONE 'Asia/Karachi'; CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.user_id',true),'')::uuid$$;
    CREATE FUNCTION public.has_permission(uuid,text) RETURNS boolean LANGUAGE sql AS $$SELECT coalesce(nullif(current_setting('test.allowed',true),''),'yes')='yes'$$;
    CREATE TABLE public.teachers(id uuid PRIMARY KEY,name text); INSERT INTO public.teachers VALUES('${teacher}','Teacher');
    CREATE TABLE public.teacher_salary_settings(id integer PRIMARY KEY,annual_increment_percentage numeric); INSERT INTO public.teacher_salary_settings VALUES(1,0);
    CREATE TABLE public.teacher_advances(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),teacher_id uuid REFERENCES public.teachers(id),month text NOT NULL,amount numeric NOT NULL DEFAULT 0,date_given date NOT NULL,payment_mode text DEFAULT 'cash',notes text DEFAULT '',proof_image_url text DEFAULT '',created_at timestamptz DEFAULT now());
    CREATE TABLE public.teacher_salaries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),teacher_id uuid REFERENCES public.teachers(id),month text NOT NULL,base_salary numeric DEFAULT 30000,loan_deduction numeric DEFAULT 0,net_paid numeric DEFAULT 0,other_deduction numeric DEFAULT 0,bonus_amount numeric DEFAULT 0,attendance_deduction numeric DEFAULT 0,payment_mode text DEFAULT 'cash',notes text DEFAULT '',date_paid date);
    GRANT USAGE ON SCHEMA public,auth TO authenticated;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.teacher_advances,public.teacher_salaries TO authenticated;
  `);
  for (const file of ["20261014120000_create_isolated_cashbook.sql", "20261015130000_cashbook_optional_customer.sql", "20261030120000_salary_cashbook_future_only.sql", "20261103120000_teacher_advance_recovery.sql", "20261202120000_teacher_security_deposits.sql"]) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
}, 60000);
beforeEach(async () => {
  await db.exec(`RESET ROLE; SELECT set_config('test.user_id','${teacher}',false); SELECT set_config('test.allowed','yes',false);
    UPDATE public.salary_cashbook_integration SET enabled=false;
    TRUNCATE public.teacher_security_refunds,public.teacher_security_audit,public.teacher_security_months,public.teacher_security_overrides;
    TRUNCATE public.teacher_salaries,public.teacher_advances CASCADE;
    UPDATE public.teacher_salary_settings SET advance_recovery_enabled=true;
    UPDATE public.teacher_security_settings SET enabled=true,monthly_amount=1000,start_month='2099-12';`);
});
afterAll(async () => { await db?.close(); });
describe("teacher salary security deposits", () => {
  it("collects exactly one separate deduction and posts only net salary to Cashbook", async () => {
    await db.exec("UPDATE public.salary_cashbook_integration SET enabled=true");
    await pay();
    expect((await rows("SELECT amount FROM public.teacher_security_collections"))[0].amount).toBe("1000.00");
    expect(await rows("SELECT amount,type FROM public.cashbook_transactions")).toEqual([{amount:"29000.00",type:"cash_out"}]);
    expect((await rows(`SELECT public.teacher_salary_month_settled('${teacher}','2099-12') AS settled`))[0].settled).toBe(true);
  });
  it("keeps a monthly rate fixed through partial payments and changes only new months", async () => {
    await pay(5000);
    await db.exec("UPDATE public.teacher_security_settings SET monthly_amount=1500");
    await pay(24000,0,second);
    expect((await rows("SELECT sum(amount)::text AS total FROM public.teacher_security_collections"))[0].total).toBe("1000.00");
    await pay(28500,1500,"20000000-0000-4000-8000-000000000003",0,"2100-01",1500);
    expect((await rows("SELECT sum(amount)::text AS total FROM public.teacher_security_collections"))[0].total).toBe("2500.00");
  });
  it("preserves tracked advance allocation and accounts for deposits on salary top-ups", async () => {
    await db.exec(`INSERT INTO public.teacher_advances(teacher_id,month,amount,date_given,deduction_month) VALUES('${teacher}','2099-12',5000,'2099-12-01','2099-12')`);
    await pay(5000,1000,first,5000);
    await pay(19000,0,second);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("5000.00");
    expect((await rows(`SELECT public.teacher_salary_month_settled('${teacher}','2099-12') AS settled`))[0].settled).toBe(true);
  });
  it("rejects stale, missing or duplicate monthly deductions and duplicate request IDs atomically", async () => {
    await expect(pay(30000,0)).rejects.toThrow(/Security deposit changed/);
    await pay();
    await expect(pay()).rejects.toThrow(/duplicate key/);
    await expect(pay(0,1000,second)).rejects.toThrow(/Security deposit changed/);
    expect(await rows("SELECT * FROM public.teacher_security_collections")).toHaveLength(1);
  });
  it("caps deductions when salary capacity is insufficient without creating negative cash", async () => {
    await db.exec("UPDATE public.teacher_security_settings SET monthly_amount=40000");
    await pay(0,30000,first,0,"2099-12",40000);
    expect((await rows("SELECT amount FROM public.teacher_security_collections"))[0].amount).toBe("30000.00");
    expect((await rows("SELECT monthly_amount FROM public.teacher_security_months"))[0].monthly_amount).toBe("40000.00");
  });
  it("honors teacher exemptions and leaves pre-start or disabled salaries unchanged", async () => {
    await db.exec(`INSERT INTO public.teacher_security_overrides VALUES('${teacher}',0)`);
    await pay(30000,0,first,0,"2099-12",0);
    expect(await rows("SELECT * FROM public.teacher_security_collections")).toHaveLength(0);
    await db.exec(`UPDATE public.teacher_security_settings SET enabled=false; INSERT INTO public.teacher_salaries(teacher_id,month,net_paid,date_paid) VALUES('${teacher}','2100-01',30000,'2100-01-05')`);
    expect((await rows("SELECT security_deposit_rate FROM public.teacher_salaries WHERE month='2100-01'"))[0].security_deposit_rate).toBeNull();
  });
  it("preserves history on setting changes and rejects retroactive enrollment", async () => {
    await db.exec(`INSERT INTO public.teacher_salaries(id,teacher_id,month,net_paid,date_paid) VALUES('${first}','${teacher}','2099-11',30000,'2099-11-05')`);
    await expect(db.exec(`UPDATE public.teacher_salaries SET security_deposit_deduction=1000,security_deposit_rate=1000 WHERE id='${first}'`)).rejects.toThrow(/Historical|Saved security/);
  });
  it("updates collections and Cashbook together on corrections and reverses deletions", async () => {
    await db.exec("UPDATE public.salary_cashbook_integration SET enabled=true"); await pay();
    await db.exec(`UPDATE public.teacher_salaries SET security_deposit_deduction=500,net_paid=29500 WHERE id='${first}'`);
    expect((await rows("SELECT amount FROM public.teacher_security_collections"))[0].amount).toBe("500.00");
    expect((await rows("SELECT amount FROM public.cashbook_transactions"))[0].amount).toBe("29500.00");
    await db.exec(`DELETE FROM public.teacher_salaries WHERE id='${first}'`);
    expect(await rows("SELECT * FROM public.teacher_security_collections")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    expect((await rows("SELECT action FROM public.teacher_security_audit ORDER BY id" )).map(x=>x.action)).toEqual(["INSERT","UPDATE","DELETE"]);
  });
  it("records idempotent refunds without touching Cashbook and rejects over-refunds", async () => {
    await pay(); await db.exec("UPDATE public.teacher_security_collections SET date_paid=current_date");
    const sql=`SELECT public.refund_teacher_security('${refund}','${teacher}',400,current_date,'cash','Leaving refund')`;
    await db.exec(sql); await db.exec(sql);
    expect(await rows("SELECT * FROM public.teacher_security_refunds")).toHaveLength(1);
    await expect(db.exec(`SELECT public.refund_teacher_security('${second}','${teacher}',700,current_date,'cash','Refund')`)).rejects.toThrow(/exceeds/);
    await expect(db.exec(`DELETE FROM public.teacher_salaries WHERE id='${first}'`)).rejects.toThrow(/negative/);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
  });
  it("restricts configuration, refunds and direct ledger writes", async () => {
    await db.exec("SET ROLE authenticated; SELECT set_config('test.allowed','no',false)");
    await expect(db.exec("SELECT public.configure_teacher_security(true,1000,'2099-12')")).rejects.toThrow(/permission/);
    await expect(db.exec("SELECT public.teacher_security_schedule()")).rejects.toThrow(/access/);
    await expect(db.exec("DELETE FROM public.teacher_security_collections")).rejects.toThrow(/permission denied/);
    expect(await rows("SELECT * FROM public.teacher_security_settings")).toHaveLength(0);
  });
  it("rolls back salary, advance recovery and Cashbook together if security audit fails", async () => {
    await db.exec("UPDATE public.salary_cashbook_integration SET enabled=true");
    await db.exec(`INSERT INTO public.teacher_advances(teacher_id,month,amount,date_given,deduction_month) VALUES('${teacher}','2099-12',5000,'2099-12-01','2099-12')`);
    await db.exec(`CREATE FUNCTION fail_security_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Audit failed'; END$$; CREATE TRIGGER fail_audit BEFORE INSERT ON public.teacher_security_audit FOR EACH ROW EXECUTE FUNCTION fail_security_audit()`);
    try { await expect(pay(24000,1000,first,5000)).rejects.toThrow(/Audit failed/); }
    finally { await db.exec("DROP TRIGGER fail_audit ON public.teacher_security_audit; DROP FUNCTION fail_security_audit()"); }
    expect(await rows("SELECT * FROM public.teacher_salaries")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.cashbook_transactions")).toHaveLength(0);
    expect(await rows("SELECT * FROM public.teacher_security_collections")).toHaveLength(0);
    expect((await rows("SELECT recovered_amount FROM public.teacher_advances"))[0].recovered_amount).toBe("0.00");
  });
  it("serializes competing partial payments without collecting the monthly rate twice", async () => {
    const results=await Promise.allSettled([pay(5000),pay(5000,1000,second)]);
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect((await rows("SELECT sum(amount)::text AS total FROM public.teacher_security_collections"))[0].total).toBe("1000.00");
  });
  it("pauses deductions and refunds with the rollback and restores them without erasing history", async () => {
    await pay(5000);
    await db.exec(readFileSync("docs/rollback/teacher-security-deposits-disable.sql","utf8"));
    await pay(24000,0,second);
    expect((await rows("SELECT sum(amount)::text AS total FROM public.teacher_security_collections"))[0].total).toBe("1000.00");
    expect((await rows("SELECT has_function_privilege('authenticated','public.refund_teacher_security(uuid,uuid,numeric,date,text,text)','execute') AS allowed"))[0].allowed).toBe(false);
    await db.exec(readFileSync("docs/rollback/teacher-security-deposits-enable.sql","utf8"));
    await pay(29000,1000,"20000000-0000-4000-8000-000000000003",0,"2100-01");
    expect((await rows("SELECT sum(amount)::text AS total FROM public.teacher_security_collections"))[0].total).toBe("2000.00");
  });
  it("audits configuration changes, accepts exemptions and rejects invalid amounts", async () => {
    await db.exec("SELECT public.configure_teacher_security(true,1500,'2099-12')");
    await db.exec(`SELECT public.configure_teacher_security(true,0,'2099-12','${teacher}')`);
    expect((await rows("SELECT count(*)::integer AS n FROM public.teacher_security_audit WHERE action='CONFIGURE'"))[0].n).toBe(2);
    await expect(db.exec("SELECT public.configure_teacher_security(true,1.001,'2099-12')")).rejects.toThrow(/valid security amount/);
    await expect(db.exec("SELECT public.configure_teacher_security(true,-1,'2099-12')")).rejects.toThrow(/valid security amount/);
  });
});
