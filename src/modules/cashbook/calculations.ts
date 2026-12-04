import type { CashBookTransaction } from "./types";

// Retains the ZIP application's recursive-descent calculator and cent rounding.
export function evaluateAmount(input: string): number | null {
  const compact = input.replace(/\s+/g, "");
  if (!compact || compact.length > 250 || !/^[\d.+\-*/()]+$/.test(compact)) return null;
  let index = 0;
  function parseNumber(): number {
    if (compact[index] === "(") {
      index += 1;
      const value = parseExpression();
      if (compact[index] !== ")") throw new Error("Missing closing parenthesis");
      index += 1;
      return value;
    }
    const start = index;
    while (/[\d.]/.test(compact[index] ?? "")) index += 1;
    const raw = compact.slice(start, index);
    const value = Number(raw);
    if (!raw || Number.isNaN(value)) throw new Error("Invalid number");
    return value;
  }
  function parseFactor(): number {
    if (compact[index] === "-") { index += 1; return -parseFactor(); }
    return parseNumber();
  }
  function parseTerm(): number {
    let value = parseFactor();
    while (compact[index] === "*" || compact[index] === "/") {
      const operator = compact[index++];
      const next = parseFactor();
      if (operator === "/" && next === 0) throw new Error("Divide by zero");
      value = operator === "*" ? value * next : value / next;
    }
    return value;
  }
  function parseExpression(): number {
    let value = parseTerm();
    while (compact[index] === "+" || compact[index] === "-") {
      const operator = compact[index++];
      const next = parseTerm();
      value = operator === "+" ? value + next : value - next;
    }
    return value;
  }
  try {
    const value = parseExpression();
    if (index !== compact.length || value < 0 || !Number.isFinite(value)) return null;
    return Math.round(value * 100) / 100;
  } catch { return null; }
}

export function getCashBookTotals(entries: CashBookTransaction[]) {
  let cashIn = 0;
  let cashOut = 0;
  for (const entry of entries) {
    if (entry.type === "cash_in") cashIn += Math.round(entry.amount * 100);
    else cashOut += Math.round(entry.amount * 100);
  }
  return { cashIn: cashIn / 100, cashOut: cashOut / 100, balance: (cashIn - cashOut) / 100, count: entries.length };
}

export function compareEntries(a: CashBookTransaction, b: CashBookTransaction) {
  return `${a.transaction_date} ${a.transaction_time}`.localeCompare(`${b.transaction_date} ${b.transaction_time}`)
    || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}

// As in the original app, the running balance is scoped to the filtered rows.
export function getCashBookRunningBalances(entries: CashBookTransaction[]) {
  let balance = 0;
  return [...entries].sort(compareEntries).map((entry) => {
    balance += (entry.type === "cash_in" ? 1 : -1) * Math.round(entry.amount * 100);
    return { ...entry, runningBalance: balance / 100 };
  }).reverse();
}

export function formatCashBookAmount(amount: number, currency = "PKR") {
  return `${currency === "PKR" ? "Rs." : currency} ${amount.toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;
}

export function cashBookDateTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const part = (name: string) => parts.find((item) => item.type === name)?.value ?? "";
  return { date: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}` };
}
