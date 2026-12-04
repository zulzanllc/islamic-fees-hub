export type PersonGroup = "student" | "teacher";
type Person = { id?: string; name: string; nameUniquenessEnforced?: boolean };
export function cleanPersonName(name: string) {
  return name.normalize("NFC").replace(/\s+/gu, " ").trim();
}
export function personNameKey(name: string) {
  return cleanPersonName(name).toLowerCase();
}
export function duplicatePersonNameError(group: PersonGroup) {
  return new Error(`A ${group} with this name already exists. Please verify the existing record or use a distinct, verified full name.`);
}
export function validatePersonName(name: string, existing: Person[], group: PersonGroup, editingId?: string) {
  const current = editingId ? existing.find(person => person.id === editingId) : undefined;
  if (editingId && !current?.nameUniquenessEnforced) return null;
  const key = personNameKey(name);
  if (!key) return new Error("Name is required");
  if (current && key === personNameKey(current.name)) return null;
  return existing.some(person => (!editingId || person.id !== editingId) && personNameKey(person.name) === key)
    ? duplicatePersonNameError(group) : null;
}
export function validateNewPersonBatch(rows: Person[], existing: Person[], group: PersonGroup) {
  const seen = new Set(existing.map(person => personNameKey(person.name)));
  for (const row of rows) {
    const key = personNameKey(row.name);
    if (!key) return new Error("Name is required");
    if (seen.has(key)) return duplicatePersonNameError(group);
    seen.add(key);
  }
  return null;
}
export function personWriteError(error: unknown, group: PersonGroup): Error {
  const e = error as { code?: string; message?: string; details?: string; constraint?: string };
  if (e?.code === "23505" && [e.message, e.details, e.constraint].some(value => value?.includes("future_name_unique") || value?.includes(`A ${group} with this name already exists`))) return duplicatePersonNameError(group);
  return new Error(e?.message || "The record could not be saved. Please try again.");
}
