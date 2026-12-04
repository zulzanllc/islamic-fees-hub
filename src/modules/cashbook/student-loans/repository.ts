import { supabase } from "@/integrations/supabase/client";
import type { LoanData, LoanStudent, StudentLoan, StudentRepayment } from "./model";
// Types for the new register stay local until Supabase types are regenerated.
const client = supabase as any;
function check(error: {
    code?: string;
    message: string;
} | null) {
    if (!error)
        return;
    if (["42P01", "PGRST202", "PGRST205"].includes(error.code ?? "")) {
        throw new Error("Student Loans setup is required. Apply 20261126120000_independent_student_loans.sql in Supabase.");
    }
    throw new Error(error.message);
}
async function readAll<T>(query: () => any): Promise<T[]> {
    const rows: T[] = [];
    while (true) {
        const result = await query().order("id").range(rows.length, rows.length + 499);
        check(result.error);
        const page = result.data ?? [];
        if (!page.length) {
            if (result.count !== null && result.count !== undefined && rows.length < result.count)
                throw new Error("Loan records changed while loading. Please refresh.");
            return rows;
        }
        rows.push(...page);
        if (result.count !== null && result.count !== undefined && rows.length >= result.count)
            return rows;
    }
}
export async function loadStudentLoans(): Promise<LoanData> {
    const [students, loans, repayments] = await Promise.all([
        readAll<LoanStudent>(() => client.rpc("student_loan_directory", {}, { count: "exact" })),
        readAll<StudentLoan>(() => client.from("cashbook_student_loans").select("*", { count: "exact" })),
        readAll<StudentRepayment>(() => client.from("cashbook_student_loan_repayments").select("*", { count: "exact" })),
    ]);
    return { students, loans: loans.map(loan => ({ ...loan, amount: Number(loan.amount) })), repayments: repayments.map(repayment => ({ ...repayment, amount: Number(repayment.amount) })) };
}
export interface IssueLoanInput {
    studentId: string;
    amount: number;
    date: string;
    notes: string;
}
export interface RepaymentInput {
    loanId: string;
    amount: number;
    date: string;
    notes: string;
}
export async function issueStudentLoan(input: IssueLoanInput, requestId: string) {
    const result = await client.rpc("record_student_loan", {
        request_id: requestId, selected_student: input.studentId,
        loan_amount: input.amount, loan_date: input.date, loan_notes: input.notes,
    });
    check(result.error);
    if (!result.data)
        throw new Error("Loan save could not be confirmed. Check history before issuing it again.");
}
export async function repayStudentLoan(input: RepaymentInput, requestId: string) {
    const result = await client.rpc("record_student_loan_repayment", {
        request_id: requestId, selected_loan: input.loanId,
        repayment_amount: input.amount, repayment_date: input.date, repayment_notes: input.notes,
    });
    check(result.error);
    if (!result.data)
        throw new Error("Repayment save could not be confirmed. Check history before recording it again.");
}
