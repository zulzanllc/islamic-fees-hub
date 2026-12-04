import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, beforeEach, describe, it, expect } from "vitest";
import { personNameKey } from "../../src/lib/personNames";

const migration=readFileSync("supabase/migrations/20261203120000_future_person_name_uniqueness.sql","utf8");
let db:PGlite;
const query=async(sql:string)=>(await db.query(sql)).rows as any[];
const oldStudent="00000000-0000-4000-8000-000000000001";
const oldStudent2="00000000-0000-4000-8000-000000000002";
const oldTeacher="00000000-0000-4000-8000-000000000003";
beforeAll(async()=>{db=new PGlite();await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
 CREATE TABLE public.students(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,status text DEFAULT 'active',monthly_fee numeric DEFAULT 5000);
 CREATE TABLE public.teachers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,status text DEFAULT 'active',monthly_salary numeric DEFAULT 43000);
 INSERT INTO public.students(id,name) VALUES('${oldStudent}','Ali Hassan'),('${oldStudent2}',' ali  hassan ');
 INSERT INTO public.teachers(id,name) VALUES('${oldTeacher}','Iqbal');
 GRANT USAGE ON SCHEMA public TO authenticated;
 GRANT SELECT,INSERT,UPDATE,DELETE ON public.students,public.teachers TO authenticated;`);await db.exec(migration);},60000);
beforeEach(async()=>{
 await db.exec(`RESET ROLE; DELETE FROM public.students WHERE id NOT IN ('${oldStudent}','${oldStudent2}'); DELETE FROM public.teachers WHERE id<>'${oldTeacher}';
 UPDATE public.students SET name=CASE WHEN id='${oldStudent}' THEN 'Ali Hassan' ELSE ' ali  hassan ' END,status='active',monthly_fee=5000;
 UPDATE public.teachers SET name='Iqbal',status='active',monthly_salary=43000;`);
});
afterAll(async()=>{await db?.close();});
describe("future-only student and teacher name protection",()=>{
 it("installs with existing duplicates and preserves their names, values and legacy status",async()=>{
  expect(await query("SELECT name,monthly_fee,name_uniqueness_enforced FROM public.students ORDER BY id")).toEqual([
   {name:"Ali Hassan",monthly_fee:"5000",name_uniqueness_enforced:false},{name:" ali  hassan ",monthly_fee:"5000",name_uniqueness_enforced:false}]);
 });
 it("blocks future names matching legacy students, including inactive records",async()=>{
  await db.exec(`UPDATE public.students SET status='inactive' WHERE id='${oldStudent}'`);
  await expect(db.query("INSERT INTO public.students(name) VALUES($1)",["\u00a0ALI\t HASSAN\u00a0"])).rejects.toMatchObject({code:"23505"});
 });
 it("blocks future names matching teachers but allows a student and teacher to share a name",async()=>{
  await expect(db.exec("INSERT INTO public.teachers(name) VALUES(' IQBAL ')")).rejects.toMatchObject({code:"23505"});
  await db.exec("INSERT INTO public.students(name) VALUES('Iqbal'); INSERT INTO public.teachers(name) VALUES('Ali Hassan')");
 });
 it("protects future registrations and future name edits without restricting legacy edits",async()=>{
  const [{id}]=await query("INSERT INTO public.students(name) VALUES('New Student') RETURNING id");
  expect((await query(`SELECT name_uniqueness_enforced FROM public.students WHERE id='${id}'`))[0].name_uniqueness_enforced).toBe(true);
  await expect(db.exec(`UPDATE public.students SET name='Ali Hassan' WHERE id='${id}'`)).rejects.toMatchObject({code:"23505"});
  await db.exec(`UPDATE public.students SET name=' ALI   HASSAN ',monthly_fee=6000 WHERE id='${oldStudent}'`);
  expect((await query(`SELECT monthly_fee FROM public.students WHERE id='${oldStudent}'`))[0].monthly_fee).toBe("6000");
 });
 it("keeps all legacy teacher edits exempt and reserves renamed legacy names for future registrations",async()=>{
  await db.exec(`UPDATE public.teachers SET name='Another Name',monthly_salary=45000 WHERE id='${oldTeacher}'`);
  await expect(db.exec("INSERT INTO public.teachers(name) VALUES('another name')")).rejects.toMatchObject({code:"23505"});
  await db.exec("INSERT INTO public.teachers(name) VALUES('Iqbal')");
 });
 it("allows case/spacing corrections and unrelated updates to a future record",async()=>{
  const [{id}]=await query("INSERT INTO public.teachers(name) VALUES('New Teacher') RETURNING id");
  await db.exec(`UPDATE public.teachers SET name=' NEW   TEACHER ',monthly_salary=48000 WHERE id='${id}'`);
  expect((await query(`SELECT monthly_salary FROM public.teachers WHERE id='${id}'`))[0].monthly_salary).toBe("48000");
 });
 it("does not allow API callers to mark a future record as exempt",async()=>{
  await db.exec("SET ROLE authenticated");
  await expect(db.exec("INSERT INTO public.teachers(name,name_uniqueness_enforced) VALUES('Iqbal',false)")).rejects.toMatchObject({code:"23505"});
  const [{id}]=await query("INSERT INTO public.teachers(name,name_uniqueness_enforced) VALUES('New Teacher',false) RETURNING id");
  await db.exec(`UPDATE public.teachers SET name_uniqueness_enforced=false WHERE id='${id}'`);
  await expect(db.exec(`UPDATE public.teachers SET name='Iqbal' WHERE id='${id}'`)).rejects.toMatchObject({code:"23505"});
 });
 it("rejects duplicates within a bulk import atomically",async()=>{
  await expect(db.exec("INSERT INTO public.students(name) VALUES('Batch Student'),(' batch  student ')")).rejects.toMatchObject({code:"23505"});
  expect(await query("SELECT * FROM public.students WHERE name='Batch Student'")).toHaveLength(0);
  await db.exec("INSERT INTO public.students(name) VALUES('Batch Student')");
 });
 it("permits only one of two competing future registrations",async()=>{
  const result=await Promise.allSettled([db.exec("INSERT INTO public.teachers(name) VALUES('Concurrent Name')"),db.exec("INSERT INTO public.teachers(name) VALUES(' concurrent  name ')")]);
  expect(result.filter(r=>r.status==='fulfilled')).toHaveLength(1);
 });
 it("keeps a name reserved until the last legacy duplicate has changed or been deleted",async()=>{
  await db.exec(`UPDATE public.students SET name='Other Legacy Student' WHERE id='${oldStudent2}'`);
  await expect(db.exec("INSERT INTO public.students(name) VALUES('Ali Hassan')")).rejects.toMatchObject({code:"23505"});
  await db.exec(`UPDATE public.students SET name='Unoccupied' WHERE id='${oldStudent}'`);
  await db.exec("INSERT INTO public.students(name) VALUES('Ali Hassan')");
 });
 it("releases a deleted future name and rejects blank future names",async()=>{
  const [{id}]=await query("INSERT INTO public.teachers(name) VALUES('Temporary Teacher') RETURNING id");
  await db.exec(`DELETE FROM public.teachers WHERE id='${id}'`);
  await db.exec("INSERT INTO public.teachers(name) VALUES('Temporary Teacher')");
  await expect(db.exec("INSERT INTO public.students(name) VALUES('   ')")).rejects.toThrow(/Name is required/);
 });
 it("normalizes English/Urdu whitespace and Unicode canonical spelling consistently",async()=>{
  for(const value of [" Ali\t Hassan ","Ali\u2003Hassan","Ali\u202fHassan","Ali\ufeffHassan","Iqbal","اقبال\u00a0صاحب","Jose\u0301"]){
   expect((await db.query("SELECT public.person_name_key($1) AS key",[value])).rows[0]).toEqual({key:personNameKey(value)});
  }
  await db.query("INSERT INTO public.teachers(name) VALUES($1)",["اقبال صاحب"]);
  await expect(db.query("INSERT INTO public.teachers(name) VALUES($1)",[" اقبال\u00a0صاحب "])).rejects.toMatchObject({code:"23505"});
 });
 it("denies direct access to the private occupancy register",async()=>{
  await db.exec("SET ROLE authenticated");
  await expect(db.exec("SELECT * FROM public.person_name_occupancy")).rejects.toThrow(/permission denied/);
  await expect(db.exec("UPDATE public.person_name_occupancy SET occupants=0")).rejects.toThrow(/permission denied/);
 });
 it("pauses and resumes without removing records, rebuilding counts for names added while paused",async()=>{
  await db.exec(readFileSync("docs/rollback/future-person-names-disable.sql","utf8"));
  try {
   await db.exec("INSERT INTO public.teachers(name) VALUES('Paused Name'),(' paused name ')");
  } finally { await db.exec(readFileSync("docs/rollback/future-person-names-enable.sql","utf8")); }
  expect(await query("SELECT * FROM public.teachers WHERE lower(btrim(name))='paused name'")).toHaveLength(2);
  await expect(db.exec("INSERT INTO public.teachers(name) VALUES('Paused Name')")).rejects.toMatchObject({code:"23505"});
  expect((await query(`SELECT name,monthly_salary FROM public.teachers WHERE id='${oldTeacher}'`))[0]).toEqual({name:"Iqbal",monthly_salary:"43000"});
 });
});
