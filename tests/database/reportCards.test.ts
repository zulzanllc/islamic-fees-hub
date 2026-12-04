import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, describe, it, expect } from "vitest";

let db:PGlite;
const admin="00000000-0000-4000-8000-000000000001";
const other="00000000-0000-4000-8000-000000000002";
const subject="00000000-0000-4000-8000-000000000003";
const classId="00000000-0000-4000-8000-000000000004";
const studentId="00000000-0000-4000-8000-000000000005";
const config={school_en:"School",school_ar:"مدرسة",template:"standard",language:"bilingual",overall_pass:40,require_subject_pass:true,absence:"zero",numerals:"western",grades:[{minimum:80,label_en:"A",label_ar:"ممتاز"},{minimum:0,label_en:"F",label_ar:"ضعيف"}],subjects:[{id:subject,name_en:"Arabic",name_ar:"العربية",maximum:100,pass_percent:40,required:true}]};
let examId:string, sessionId:string, rosterId:string;
async function rows(sql:string){return (await db.query(sql)).rows as any[];}
async function manage(action:string,input:Record<string,unknown>){return (await db.query<{result:{id:string}}>("SELECT public.rc_manage($1,$2::jsonb) AS result",[action,JSON.stringify(input)])).rows[0].result;}
beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.user',true),'')::uuid $$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);
    INSERT INTO auth.users VALUES('${admin}','admin@example.com'),('${other}','viewer@example.com');
    CREATE TABLE public.user_roles(user_id uuid,role text);
    CREATE TABLE public.user_permissions(user_id uuid PRIMARY KEY);
    CREATE TABLE public.classes(id uuid PRIMARY KEY,name text);
    CREATE TABLE public.students(id uuid PRIMARY KEY,name text,guardian_name text,student_code text,class_grade text,enrollment_date date,leaving_date date,status text);
    INSERT INTO public.user_roles VALUES('${admin}','admin'),('${other}','user');
    INSERT INTO public.user_permissions VALUES('${other}');
    INSERT INTO public.classes VALUES('${classId}','Class A');
    INSERT INTO public.students VALUES('${studentId}','Student','Guardian','A1','Class A','2026-01-01',NULL,'active');
    GRANT USAGE ON SCHEMA public,auth TO authenticated;
    SELECT set_config('test.user','${admin}',false);`);
  await db.exec(readFileSync('supabase/migrations/20261118120000_report_cards.sql','utf8'));
  await db.exec(readFileSync('supabase/migrations/20261118150000_report_cards_class_first.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});
describe("Report Card lifecycle and isolation",()=>{
  it("creates class defaults and a single snapshotted exam roster on retry",async()=>{
    const year=await manage('year',{name:'2026',starts_on:'2026-01-01',ends_on:'2026-12-31'});
    const exam=await manage('exam',{academic_year_id:year.id,name_en:'Annual',name_ar:'سنوي',exam_date:'2026-11-18'});examId=exam.id;
    await manage('profile',{class_id:classId,config,revision:0});
    sessionId=(await manage('prepare',{exam_id:examId,class_id:classId})).id;
    expect((await manage('prepare',{exam_id:examId,class_id:classId})).id).toBe(sessionId);
    const roster=await rows('SELECT * FROM public.rc_exam_students');
    expect(roster).toHaveLength(1);rosterId=roster[0].id;
    await expect(manage('publish',{id:sessionId,revision:0})).rejects.toThrow(/Incomplete/);
  });
  it("rejects excess marks and protects against concurrent edits",async()=>{
    const student={id:rosterId,name_en:'Student',name_ar:'طالب',guardian_en:'Guardian',guardian_ar:'ولي الأمر',marks:[{subject_id:subject,status:'entered',obtained:101}]};
    await expect(manage('save',{id:sessionId,revision:0,students:[student]})).rejects.toThrow(/exceed/);
    student.marks[0].obtained=80;
    await manage('save',{id:sessionId,revision:0,students:[student]});
    await expect(manage('save',{id:sessionId,revision:0,students:[student]})).rejects.toThrow(/another session/);
  });
  it("publishes immutable bilingual snapshots, retains history and rejects ordinary edits",async()=>{
    await manage('publish',{id:sessionId,revision:1});
    const [card]=await rows('SELECT * FROM public.rc_report_cards');
    expect(card.payload.result).toMatchObject({obtained:80,maximum:100,percentage:80,grade_en:'A',result:'pass'});
    await db.exec("UPDATE public.students SET name='Changed',class_grade='Class B'");
    expect((await rows('SELECT payload FROM public.rc_report_cards'))[0].payload.student.name_en).toBe('Student');
    await expect(manage('save',{id:sessionId,revision:2,students:[]})).rejects.toThrow(/draft/);
    await manage('reopen',{id:sessionId,revision:2,reason:'Correct reviewed mark'});
    await manage('save',{id:sessionId,revision:3,students:[{id:rosterId,name_en:'Student',name_ar:'طالب',marks:[{subject_id:subject,status:'entered',obtained:70}]}]});
    await manage('publish',{id:sessionId,revision:4});
    const cards=await rows('SELECT * FROM public.rc_report_cards ORDER BY issue');
    expect(cards).toHaveLength(2);expect(cards[0].payload.result.obtained).toBe(80);expect(cards[1].payload.result.obtained).toBe(70);
    await expect(manage('publish',{id:sessionId,revision:4})).rejects.toThrow(/another session/);
  });
  it("denies report access by default and prevents direct writes even with viewing access",async()=>{
    await db.exec(`SELECT set_config('test.user','${other}',false); SET ROLE authenticated;`);
    expect(await rows('SELECT * FROM public.rc_report_cards')).toHaveLength(0);
    await expect(manage('prepare',{exam_id:examId,class_id:classId})).rejects.toThrow(/permission/);
    await expect(db.exec("UPDATE public.rc_marks SET obtained=100")).rejects.toThrow(/permission denied/);
    await db.exec(`RESET ROLE; SELECT set_config('test.user','${admin}',false);`);
    await manage('set_access',{user_id:other,view:true});
    await db.exec(`SELECT set_config('test.user','${other}',false); SET ROLE authenticated;`);
    expect(await rows('SELECT * FROM public.rc_report_cards')).toHaveLength(2);
    await expect(manage('reopen',{id:sessionId,revision:5,reason:'A viewer cannot edit'})).rejects.toThrow(/permission/);
    await db.exec(`RESET ROLE; SELECT set_config('test.user','${admin}',false);`);
  });
  it("validates configurations and handles absent and exempt marks",async()=>{
    await expect(manage('profile',{class_id:classId,revision:0,config:{...config,grades:[{minimum:40,label_en:'D'}]}})).rejects.toThrow(/zero/);
    const calculate=async(c:unknown,marks:unknown)=>(await db.query<any>('SELECT public.rc_result($1::jsonb,$2::jsonb) AS result',[JSON.stringify(c),JSON.stringify(marks)])).rows[0].result;
    expect((await calculate(config,[{subject_id:subject,status:'absent'}])).result).toBe('fail');
    expect((await calculate(config,[{subject_id:subject,status:'exempt'}])).result).toBe('incomplete');
    expect((await calculate({...config,absence:'incomplete'},[{subject_id:subject,status:'absent'}])).result).toBe('incomplete');
  });
  it("refreshes draft settings explicitly while rejecting incompatible maximums",async()=>{
    await manage('reopen',{id:sessionId,revision:5,reason:'Review grading scheme'});
    await manage('profile',{class_id:classId,revision:0,config:{...config,subjects:[{...config.subjects[0],maximum:60}]}});
    await expect(manage('refresh_config',{id:sessionId,revision:6})).rejects.toThrow(/maximum/);
    await manage('profile',{class_id:classId,revision:1,config:{...config,template:'compact'}});
    await manage('refresh_config',{id:sessionId,revision:6});
    expect((await rows('SELECT config FROM public.rc_exam_classes'))[0].config.template).toBe('compact');
    expect((await rows('SELECT payload FROM public.rc_report_cards ORDER BY issue'))[0].payload.config.template).toBe('standard');
  });
  it("restricts account listing and backup snapshots to administrators",async()=>{
    const [accounts]=await rows('SELECT public.rc_access_users() AS items');
    expect(accounts.items).toHaveLength(2);
    expect((await rows('SELECT public.rc_backup_snapshot() AS backup'))[0].backup.rc_report_cards).toHaveLength(2);
    await db.exec(`SELECT set_config('test.user','${other}',false); SET ROLE authenticated;`);
    await expect(db.exec('SELECT public.rc_backup_snapshot()')).rejects.toThrow(/Admin/);
    await expect(db.exec('SELECT public.rc_access_users()')).rejects.toThrow(/Admin/);
    await expect(manage('set_access',{user_id:other,publish:true})).rejects.toThrow(/Admin/);
    await db.exec(`RESET ROLE; SELECT set_config('test.user','${admin}',false);`);
  });
  it("disables and re-enables report access without removing issued data",async()=>{
    await db.exec(readFileSync('docs/rollback/report-cards-disable.sql','utf8'));
    await db.exec('SET ROLE authenticated');
    await expect(db.exec('SELECT * FROM public.rc_report_cards')).rejects.toThrow(/permission/);
    await expect(db.exec(`SELECT public.rc_class_students('${classId}')`)).rejects.toThrow(/permission/);
    await expect(db.exec(`SELECT public.rc_start_class_report('${classId}')`)).rejects.toThrow(/permission/);
    await db.exec('RESET ROLE');
    expect(await rows('SELECT * FROM public.rc_report_cards')).toHaveLength(2);
    await db.exec(readFileSync('docs/rollback/report-cards-enable.sql','utf8'));
    await db.exec('SET ROLE authenticated');
    expect(await rows('SELECT * FROM public.rc_report_cards')).toHaveLength(2);
    await db.exec('RESET ROLE');
  });
  it("loads a current class and creates/resumes one monthly report without replacing marks",async()=>{
    await db.exec("UPDATE public.students SET class_grade='Class A'");
    const [preview]=await rows(`SELECT public.rc_class_students('${classId}') AS students`);
    expect(preview.students).toHaveLength(1);
    const start=async()=>(await rows(`SELECT public.rc_start_class_report('${classId}') AS report`))[0].report;
    const first=await start();
    const second=await start();
    expect(second).toEqual(first);
    const quickRoster=await rows(`SELECT * FROM public.rc_exam_students WHERE exam_class_id='${first.id}'`);
    expect(quickRoster).toHaveLength(1);
    await manage('save',{id:first.id,revision:0,students:[{id:quickRoster[0].id,name_en:'Student',name_ar:'طالب',marks:[{subject_id:subject,status:'entered',obtained:55}]}]});
    await start();
    expect((await rows(`SELECT obtained FROM public.rc_marks WHERE exam_class_id='${first.id}'`))[0].obtained).toBe('55.00');
    expect(await rows('SELECT * FROM public.rc_report_cards')).toHaveLength(2);
  });
  it("allows class preview to report viewers and rejects quick-start without edit permission",async()=>{
    await db.exec(`SELECT set_config('test.user','${other}',false); SET ROLE authenticated;`);
    expect((await rows(`SELECT public.rc_class_students('${classId}') AS students`))[0].students).toHaveLength(1);
    await expect(db.exec(`SELECT public.rc_start_class_report('${classId}')`)).rejects.toThrow(/editing permission/);
    await db.exec(`RESET ROLE; SELECT set_config('test.user','${admin}',false);`);
  });
});
