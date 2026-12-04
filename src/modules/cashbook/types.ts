export type EntryType = "cash_in" | "cash_out";

export interface CashBookCustomer {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface CashBookTransaction {
  source_loan_id?: string | null;
  source_advance_id?: string | null;
  source_salary_id?: string | null;
  id: string;
  type: EntryType;
  transaction_date: string;
  transaction_time: string;
  amount: number;
  customer_id: string | null;
  customer_name: string;
  category: string;
  payment_mode: string;
  remarks: string;
  created_at: string;
  updated_at: string;
}

export interface CashBookOption {
  id: string;
  name: string;
  created_at: string;
}

export interface CashBookSettings {
  id: number;
  business_name: string;
  currency: string;
  updated_at: string;
}

export type CustomerInput = Pick<CashBookCustomer, "name" | "phone" | "email" | "address" | "notes">;
export type TransactionInput = Pick<CashBookTransaction, "type" | "transaction_date" | "transaction_time" | "amount" | "customer_id" | "customer_name" | "category" | "payment_mode" | "remarks">;

type TableDefinition<Row, Insert> = { Row: { [Key in keyof Row]: Row[Key] }; Insert: Insert; Update: Partial<Insert>; Relationships: [] };
export type CashBookDatabase = {
  public: {
    Tables: {
      cashbook_customers: TableDefinition<CashBookCustomer, CustomerInput>;
      cashbook_transactions: TableDefinition<CashBookTransaction, TransactionInput>;
      cashbook_categories: TableDefinition<CashBookOption, { name: string }>;
      cashbook_payment_modes: TableDefinition<CashBookOption, { name: string }>;
      cashbook_settings: TableDefinition<CashBookSettings, Pick<CashBookSettings, "business_name" | "currency">>;
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export interface CashBookData {
  customers: CashBookCustomer[];
  transactions: CashBookTransaction[];
  categories: CashBookOption[];
  paymentModes: CashBookOption[];
  settings: CashBookSettings;
}
