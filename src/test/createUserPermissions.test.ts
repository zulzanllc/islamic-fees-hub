import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

describe("create-user permissions after signup trigger", () => {
  it.each([
    { name: "view-only profile updates the trigger-created row", accessLevel: "students_view", role: undefined, status: 200 },
    { name: "view-only profile takes precedence over a legacy role field", accessLevel: "students_view", role: "admin", status: 200 },
    { name: "unknown profiles cannot silently grant edit access", accessLevel: "students_view_typo", role: undefined, status: 400 },
  ])("$name", async ({ accessLevel, role, status }) => {
    const permissionRows = new Map<string, Record<string, unknown>>();
    const createUser = vi.fn(async () => {
      permissionRows.set("new-user", { user_id: "new-user", can_edit_students: true });
      return { data: { user: { id: "new-user" } }, error: null };
    });
    const upsert = vi.fn(async (row: Record<string, unknown>, options?: { onConflict: string }) => {
      const id = String(row.user_id);
      if (permissionRows.has(id) && options?.onConflict !== "user_id") {
        return { error: { message: 'duplicate key value violates unique constraint "user_permissions_user_id_key"' } };
      }
      permissionRows.set(id, { ...permissionRows.get(id), ...row });
      return { error: null };
    });
    const adminClient = {
      auth: {
        getUser: async () => ({ data: { user: { id: "admin" } }, error: null }),
        admin: { createUser },
      },
      from: (table: string) => {
        if (table === "user_permissions") return { upsert };
        const query = {
          select: () => query,
          eq: () => query,
          maybeSingle: async () => ({ data: { role: "admin" } }),
        };
        return query;
      },
    };
    let handler: (request: Request) => Promise<Response>;
    const source = readFileSync(new NodeURL("../../supabase/functions/create-user/index.ts", import.meta.url), "utf8")
      .replace(/^import .*;\r?\n/gm, "");
    const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    runInNewContext(compiled, {
      serve: (callback: typeof handler) => { handler = callback; },
      createClient: () => adminClient,
      Deno: { env: { get: () => "test-value" } },
      Request, Response, console,
    });
    const response = await handler!(new Request("https://example.test/create-user", {
      method: "POST",
      headers: { Authorization: "Bearer admin-token", "Content-Type": "application/json" },
      body: JSON.stringify({ email: "viewer@example.com", password: "test-password", accessLevel, role }),
    }));
    expect(response.status).toBe(status);
    if (status === 400) {
      expect(await response.json()).toEqual({ error: "Invalid access level" });
      expect(createUser).not.toHaveBeenCalled();
      expect(upsert).not.toHaveBeenCalled();
      return;
    }
    expect(await response.json()).toEqual({ user: { id: "new-user", email: "viewer@example.com" } });
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(permissionRows.size).toBe(1);
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "new-user" }), { onConflict: "user_id" });
    expect(permissionRows.get("new-user")).toMatchObject({
      can_view_students: true,
      can_edit_students: false,
      can_edit_fees: false,
      can_view_teachers: false,
      can_edit_teachers: false,
      can_edit_salaries: false,
      can_manage_roles: false,
    });
  });
});
