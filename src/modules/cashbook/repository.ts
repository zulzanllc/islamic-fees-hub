import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { CashBookDatabase, CashBookData, CashBookSettings, CustomerInput, TransactionInput } from "./types";

// This is the existing authenticated client, with types confined to this module.
const client = supabase as unknown as SupabaseClient<CashBookDatabase>;
export const cashBookTables = ["cashbook_customers", "cashbook_transactions", "cashbook_categories", "cashbook_payment_modes", "cashbook_settings"] as const;
type TableName = typeof cashBookTables[number];

function checkError(error: { message: string; code?: string } | null) {
  if (!error) return;
  if (["42P01", "PGRST205"].includes(error.code ?? "")) {
    throw new Error("Cash Book database setup is required. Apply the Cash Book migration in Supabase SQL Editor.");
  }
  if (error.code === "23505") throw new Error("This name already exists in Cash Book.");
  throw new Error(error.message);
}

async function readAll<Name extends Exclude<TableName, "cashbook_settings">>(table: Name) {
  type Row = CashBookDatabase["public"]["Tables"][Name]["Row"];
  const rows: Row[] = [];
  let total = Infinity;
  // Supabase caps responses; advancing by the returned count avoids lost rows.
  while (rows.length < total) {
    const result = await client.from(table).select("*", { count: "exact" }).order("id").range(rows.length, rows.length + 999);
    checkError(result.error);
    const page = (result.data ?? []) as unknown as Row[];
    total = result.count ?? Infinity;
    if (!page.length) {
      if (rows.length < total && total !== Infinity) throw new Error("Cash Book records changed while loading. Please refresh.");
      break;
    }
    rows.push(...page);
  }
  return rows;
}

export async function loadCashBook(): Promise<CashBookData> {
  const [customers, transactions, categories, paymentModes, settingsResult] = await Promise.all([
    readAll("cashbook_customers"), readAll("cashbook_transactions"), readAll("cashbook_categories"),
    readAll("cashbook_payment_modes"), client.from("cashbook_settings").select("*").eq("id", 1).single<CashBookSettings>(),
  ]);
  checkError(settingsResult.error);
  if (!settingsResult.data) throw new Error("Cash Book settings are missing.");
  return {
    customers: customers.sort((a, b) => a.name.localeCompare(b.name)),
    transactions: transactions.map((entry) => ({ ...entry, amount: Number(entry.amount) })),
    categories: categories.sort((a, b) => a.name.localeCompare(b.name)),
    paymentModes: paymentModes.sort((a, b) => a.name.localeCompare(b.name)), settings: settingsResult.data,
  };
}

export async function saveCashBookCustomer(input: CustomerInput, id?: string) {
  const data = { ...input, name: input.name.trim(), phone: input.phone.trim(), email: input.email.trim(), address: input.address.trim(), notes: input.notes.trim() };
  if (!data.name || data.name.length > 200) throw new Error("Enter a customer name of up to 200 characters.");
  const result = id ? await client.from("cashbook_customers").update(data).eq("id", id).select("id").single()
    : await client.from("cashbook_customers").insert(data).select("id").single();
  checkError(result.error);
}

export async function saveCashBookTransaction(input: TransactionInput, id?: string) {
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount >= 1e13) throw new Error("Enter a valid positive amount below 10 trillion.");
  if (input.customer_id && !input.customer_name.trim()) throw new Error("Select a valid Cash Book customer.");
  if (!["cash_in", "cash_out"].includes(input.type) || !/^\d{4}-\d{2}-\d{2}$/.test(input.transaction_date)
    || !/^\d{2}:\d{2}(:\d{2})?$/.test(input.transaction_time) || !input.category.trim() || !input.payment_mode.trim()) {
    throw new Error("Complete the entry date, time, category, and payment mode.");
  }
  const data = {
    ...input, amount: Math.round(input.amount * 100) / 100,
    customer_id: input.customer_id || null,
    customer_name: input.customer_name.trim() || "No customer",
  };
  const result = id ? await client.from("cashbook_transactions").update(data).eq("id", id).select("id").single()
    : await client.from("cashbook_transactions").insert(data).select("id").single();
  checkError(result.error);
}

export async function deleteCashBookRecord(table: "cashbook_customers" | "cashbook_transactions", id: string) {
  const result = await client.from(table).delete().eq("id", id).select("id").single();
  checkError(result.error);
}

export async function addCashBookOption(table: "cashbook_categories" | "cashbook_payment_modes", name: string) {
  if (!name.trim() || name.trim().length > 100) throw new Error("Enter a name of up to 100 characters.");
  const result = await client.from(table).insert({ name: name.trim() }).select("id").single();
  checkError(result.error);
}

export async function saveCashBookSettings(input: Pick<CashBookSettings, "business_name" | "currency">) {
  const data = { business_name: input.business_name.trim(), currency: input.currency.trim().toUpperCase() };
  if (!data.business_name || data.business_name.length > 200 || !/^[A-Z]{3}$/.test(data.currency)) {
    throw new Error("Enter a business name and a three-letter currency code.");
  }
  const result = await client.from("cashbook_settings").update(data).eq("id", 1).select("id").single();
  checkError(result.error);
}
