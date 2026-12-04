import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

let db:PGlite;
const actor='00000000-0000-4000-8000-000000000001';
const student='00000000-0000-4000-8000-000000000002';
const loan='10000000-0000-4000-8000-000000000001';
const repayment='20000000-0000-4000-8000-000000000001';
const second='20000000-0000-4000-8000-000000000002';
async function rows(sql:string){return (await db.query(sql)).rows as any[];}
const issue=(id=loan,amount='1000.50')=>db.query('SELECT public.record_student_loan($1,$2,$3,$4,$5)',[id,student,amount,'2026-01-01','School supplies']);
const repay=(id=repayment,amount='200.25',date='2026-01-02')=>db.query('SELECT public.record_student_loan_repayment($1,$2,$3,$4,$5)',[id,loan,amount,date,'Repayment']);

beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.actor',true),'')::uuid $$;
    CREATE FUNCTION public.can_access_cashbook() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.access',true)='yes' $$;
    CREATE TABLE public.students(id uuid PRIMARY KEY,name text,student_code text,class_grade text,status text,contact text);
    ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA public,auth TO authenticated;
    GRANT SELECT ON public.students TO authenticated;
    INSERT INTO public.students VALUES('${student}','أحمد','S1','Class A','active','private phone');
    CREATE TABLE public.cashbook_transactions(id int PRIMARY KEY,type text,amount numeric);
    INSERT INTO public.cashbook_transactions VALUES(1,'cash_in',5000),(2,'cash_out',1000);
    CREATE FUNCTION public.reject_financial_write() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Student loans must never write financial entries'; END $$;
    CREATE TRIGGER reject_financial_write BEFORE INSERT OR UPDATE OR DELETE ON public.cashbook_transactions FOR EACH ROW EXECUTE FUNCTION public.reject_financial_write();`);
  await db.exec(readFileSync('supabase/migrations/20261126120000_independent_student_loans.sql','utf8'));
},60000);
beforeEach(async()=>{
  await db.exec(`RESET ROLE; SELECT set_config('test.actor','${actor}',false); SELECT set_config('test.access','yes',false);
    TRUNCATE public.cashbook_student_loan_audit,public.cashbook_student_loan_repayments,public.cashbook_student_loans;
    INSERT INTO public.students(id,name,student_code,class_grade,status,contact) VALUES('${student}','أحمد','S1','Class A','active','private phone') ON CONFLICT(id) DO NOTHING;`);
});
afterAll(async()=>{await db?.close();});

describe('Independent student loan register',()=>{
  it('records loans and partial/full repayments without modifying financial transactions',async()=>{
    const before=await rows('SELECT * FROM public.cashbook_transactions ORDER BY id');
    await issue();await repay();
    expect((await rows('SELECT sum(amount) AS repaid FROM public.cashbook_student_loan_repayments'))[0].repaid).toBe('200.25');
    await repay(second,'800.25');
    expect((await rows('SELECT l.amount-sum(r.amount) AS remaining FROM public.cashbook_student_loans l JOIN public.cashbook_student_loan_repayments r ON r.loan_id=l.id GROUP BY l.amount'))[0].remaining).toBe('0.00');
    expect(await rows('SELECT * FROM public.cashbook_transactions ORDER BY id')).toEqual(before);
    expect(await rows('SELECT * FROM public.cashbook_student_loan_audit')).toHaveLength(3);
  });
  it('replays the same requests once and rejects a reused ID with changed details',async()=>{
    await issue();await issue();await repay();await repay();
    expect(await rows('SELECT * FROM public.cashbook_student_loans')).toHaveLength(1);
    expect(await rows('SELECT * FROM public.cashbook_student_loan_repayments')).toHaveLength(1);
    expect(await rows('SELECT * FROM public.cashbook_student_loan_audit')).toHaveLength(2);
    await expect(issue(loan,'500')).rejects.toThrow(/different loan/);
    await expect(repay(repayment,'300')).rejects.toThrow(/different repayment/);
  });
  it('rejects overpayments, invalid amounts and repayments before the loan date atomically',async()=>{
    await issue();
    await expect(repay(repayment,'1000.51')).rejects.toThrow(/exceeds/);
    await expect(repay(repayment,'10','2025-12-31')).rejects.toThrow(/before/);
    await expect(repay(repayment,'0')).rejects.toThrow(/positive/);
    await expect(repay(repayment,'1.001')).rejects.toThrow(/decimal/);
    await expect(issue(second,'NaN')).rejects.toThrow(/positive/);
    expect(await rows('SELECT * FROM public.cashbook_student_loan_repayments')).toHaveLength(0);
    expect(await rows('SELECT * FROM public.cashbook_student_loan_audit')).toHaveLength(1);
  });
  it('serializes competing repayments against the remaining balance',async()=>{
    await issue();
    const results=await Promise.allSettled([repay(repayment,'700'),repay(second,'700')]);
    expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1);
    expect((await rows('SELECT sum(amount) AS amount FROM public.cashbook_student_loan_repayments'))[0].amount).toBe('700.00');
  });
  it('allows Cashbook staff to select students without exposing private student fields or write access',async()=>{
    await db.exec('SET ROLE authenticated');
    expect(await rows('SELECT * FROM public.students')).toHaveLength(0);
    const directory=await rows('SELECT * FROM public.student_loan_directory()');
    expect(directory).toHaveLength(1);
    expect(Object.keys(directory[0]).sort()).toEqual(['class_name','id','name','status','student_code']);
    await issue();
    await expect(db.exec('UPDATE public.cashbook_student_loans SET amount=5')).rejects.toThrow(/permission/);
    await expect(db.exec('DELETE FROM public.cashbook_student_loan_repayments')).rejects.toThrow(/permission/);
    await db.exec("SELECT set_config('test.access','no',false)");
    expect(await rows('SELECT * FROM public.cashbook_student_loans')).toHaveLength(0);
    await expect(issue(second)).rejects.toThrow(/access/);
    await expect(db.exec('SELECT * FROM public.student_loan_directory()')).rejects.toThrow(/access/);
  });
  it('retains loan/repayment history and the original student identity after deletion',async()=>{
    await issue();await repay();
    await db.exec(`DELETE FROM public.students WHERE id='${student}'`);
    expect((await rows('SELECT * FROM public.cashbook_student_loans'))[0]).toMatchObject({student_id:null,student_reference:student,student_name:'أحمد'});
    expect(await rows('SELECT * FROM public.cashbook_student_loan_repayments')).toHaveLength(1);
    await repay(second,'800.25');
    expect(await rows('SELECT * FROM public.cashbook_student_loan_audit')).toHaveLength(3);
  });
  it('rolls back a loan if its audit write fails',async()=>{
    await db.exec(`CREATE FUNCTION public.reject_loan_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Audit unavailable'; END $$;
      CREATE TRIGGER reject_loan_audit BEFORE INSERT ON public.cashbook_student_loan_audit FOR EACH ROW EXECUTE FUNCTION public.reject_loan_audit();`);
    await expect(issue()).rejects.toThrow(/Audit unavailable/);
    expect(await rows('SELECT * FROM public.cashbook_student_loans')).toHaveLength(0);
    await db.exec('DROP TRIGGER reject_loan_audit ON public.cashbook_student_loan_audit; DROP FUNCTION public.reject_loan_audit()');
  });
  it('disables and re-enables this register while keeping financial data and history intact',async()=>{
    await issue();await repay();
    await db.exec(readFileSync('docs/rollback/student-loan-register-disable.sql','utf8'));
    await db.exec('SET ROLE authenticated');
    await expect(db.exec('SELECT * FROM public.cashbook_student_loans')).rejects.toThrow(/permission/);
    await expect(repay(second,'10')).rejects.toThrow(/permission/);
    await db.exec('RESET ROLE');
    expect(await rows('SELECT * FROM public.cashbook_student_loans')).toHaveLength(1);
    await db.exec(readFileSync('docs/rollback/student-loan-register-enable.sql','utf8'));
    await db.exec('SET ROLE authenticated');await repay(second,'10');
    expect(await rows('SELECT * FROM public.cashbook_student_loan_repayments')).toHaveLength(2);
    await db.exec('RESET ROLE');
    expect((await rows('SELECT sum(CASE WHEN type=\'cash_in\' THEN amount ELSE -amount END) AS balance FROM public.cashbook_transactions'))[0].balance).toBe('4000');
  });
});
