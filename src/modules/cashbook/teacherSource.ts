import type { CashBookTransaction } from "./types";

export function getCashBookTeacherSource(entry: CashBookTransaction) {
  if (entry.source_salary_id) return { label: "Salary", id: entry.source_salary_id };
  if (entry.source_loan_id) return { label: "Loan", id: entry.source_loan_id };
  if (entry.source_advance_id) return { label: "Advance", id: entry.source_advance_id };
  return null;
}
