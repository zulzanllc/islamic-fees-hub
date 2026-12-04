export type SecuritySchedule = {
  enabled: boolean; monthly_amount: number; start_month: string;
  overrides: Array<{ teacher_id: string; monthly_amount: number }>;
  months: Array<{ teacher_id: string; month: string; monthly_amount: number }>;
};
export function securityMonthlyAmount(schedule: SecuritySchedule | null | undefined, teacherId: string, month: string, existingSalary = false) {
  const saved = schedule?.months.find(m => m.teacher_id === teacherId && m.month === month);
  if (saved) return Number(saved.monthly_amount);
  if (!schedule?.enabled || month < schedule.start_month || existingSalary) return 0;
  return Number(schedule.overrides.find(o => o.teacher_id === teacherId)?.monthly_amount ?? schedule.monthly_amount);
}
export function securityDue(target: number, collected: number, capacity: number) {
  return Math.min(Math.max(0, Math.round((target - collected) * 100)), Math.max(0, Math.round(capacity * 100))) / 100;
}
