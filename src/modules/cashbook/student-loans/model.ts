export interface LoanStudent {
    id: string;
    name: string;
    student_code: string;
    class_name: string;
    status: string;
}
export interface StudentLoan {
    id: string;
    student_id: string | null;
    student_reference: string;
    student_name: string;
    student_code: string;
    class_name: string;
    amount: number;
    issued_on: string;
    notes: string;
    recorded_by: string;
    created_at: string;
}
export interface StudentRepayment {
    id: string;
    loan_id: string;
    amount: number;
    paid_on: string;
    notes: string;
    recorded_by: string;
    created_at: string;
}
export interface LoanData {
    students: LoanStudent[];
    loans: StudentLoan[];
    repayments: StudentRepayment[];
}
export function cents(amount: number) {
    const value = Math.round(amount * 100);
    if (!Number.isSafeInteger(value))
        throw new Error("Loan amount exceeds the supported display range.");
    return BigInt(value);
}
export function loanTotals(loan: StudentLoan, repayments: StudentRepayment[]) {
    const borrowed = cents(loan.amount);
    const repaid = repayments.filter(item => item.loan_id === loan.id).reduce((sum, item) => sum + cents(item.amount), 0n);
    return { borrowed, repaid, outstanding: borrowed - repaid };
}
export function loanStatus(borrowed: bigint, repaid: bigint) {
    if (!borrowed)
        return "No loans";
    if (repaid === borrowed)
        return "Fully repaid";
    return repaid > 0 ? "Partially repaid" : "Not repaid";
}
export function studentBalances(data: LoanData) {
    const directory = new Map(data.students.map(student => [student.id, { ...student, available: true }]));
    for (const loan of data.loans) {
        if (!directory.has(loan.student_reference)) {
            directory.set(loan.student_reference, {
                id: loan.student_reference, name: loan.student_name, student_code: loan.student_code, class_name: loan.class_name, status: "Archived", available: false
            });
        }
    }
    return [...directory.values()].map(student => {
        const loans = data.loans.filter(loan => loan.student_reference === student.id);
        const totals = loans.reduce((total, loan) => {
            const value = loanTotals(loan, data.repayments);
            return { borrowed: total.borrowed + value.borrowed, repaid: total.repaid + value.repaid, outstanding: total.outstanding + value.outstanding };
        }, { borrowed: 0n, repaid: 0n, outstanding: 0n });
        return { ...student, ...totals, loanCount: loans.length };
    }).sort((a, b) => a.name.localeCompare(b.name));
}
