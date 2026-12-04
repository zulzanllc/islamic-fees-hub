export interface Student {
  nameUniquenessEnforced?: boolean;
  id: string;
  createdAt?: string | null;
  importedAt?: string | null;
  studentCode: string;
  name: string;
  guardianName: string;
  contact: string;
  classGrade: string;
  enrollmentDate: string;
  leavingDate?: string | null;
  monthlyFee: number;
  openingDueAmount?: number;
  status: "active" | "inactive";
}

export interface FeeStructure {
  id: string;
  classGrade: string;
  feeType: "tuition" | "registration";
  amount: number;
}

export interface Payment {
  id: string;
  createdAt?: string | null;
  studentId: string;
  feeType: "tuition" | "registration";
  amountPaid: number;
  pendingFeePaid?: number;
  date: string;
  feeMonth: string;
  receiptNumber: string;
  notes: string;
  collectedBy: string | null;
  collectedByEmail?: string | null;
  paymentMode: string;
  receiptPrinted: boolean;
  proofImageUrl: string;
}

export interface StudentPaymentSubmission {
  id: string;
  feeMonth: string;
  classGrade: string | null;
  classGrades: string[] | null;
  amountSubmitted: number;
  totalCollectedAtSubmission: number;
  previouslySubmittedAmount: number;
  remainingAfterSubmission: number;
  submissionDate: string;
  paymentMode: string;
  notes: string;
  collectedBy: string | null;
  collectedByEmail?: string | null;
  submittedBy: string | null;
  submittedByEmail?: string | null;
  createdAt: string;
}

export interface Teacher {
  nameUniquenessEnforced?: boolean;
  id: string;
  name: string;
  contact: string;
  cnic: string;
  joiningDate: string;
  status: "active" | "inactive";
  monthlySalary: number;
  perMinuteSalary: number;
}

export interface TeacherLoan {
  paymentMode?: "cash" | "online" | "bank_transfer" | null;
  proofImageUrl?: string;
  id: string;
  teacherId: string;
  amount: number;
  remaining: number;
  dateIssued: string;
  notes: string;
  status: "active" | "paid";
  repaymentType: "specific_month" | "percentage" | "custom_amount" | "manual";
  repaymentMonth: string | null;
  repaymentPercentage: number | null;
  repaymentAmount: number | null;
  deductionStartMonth: string | null;
}

export interface TeacherSalary {
  securityDepositDeduction?: number;
  securityDepositRate?: number | null;
  advanceDeductionSnapshot?: number | null;
  advanceRecoveryAmount?: number | null;
  id: string;
  teacherId: string;
  month: string;
  baseSalary: number;
  loanDeduction: number;
  otherDeduction: number;
  shortMinutes: number;
  attendanceDeduction: number;
  bonusAmount: number;
  netPaid: number;
  datePaid: string;
  notes: string;
  paymentMode: "cash" | "online" | "bank_transfer";
  receiptUrl: string;
  proofImageUrl: string;
  customAmount: number;
}

export interface TeacherAttendance {
  id: string;
  teacherId: string;
  date: string;
  timeIn: string | null;
  timeOut: string | null;
  notes: string;
}

export interface TeacherShortHours {
  id: string;
  teacherId: string;
  month: string;
  shortMinutes: number;
  deductionAmount: number;
  notes: string;
}

export interface TeacherSalarySettings {
  advanceRecoveryEnabled?: boolean;
  annualIncrementPercentage: number;
}

export const CLASS_GRADES = [
  "Grade 1",
  "Grade 2",
  "Grade 3",
  "Grade 4",
  "Grade 5",
  "Grade 6",
  "Grade 7",
  "Grade 8",
  "Grade 9",
  "Grade 10",
  "Hifz Program",
  "Alim Course",
];
