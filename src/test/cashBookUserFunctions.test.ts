import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

function makeHandler(name: "create-user" | "update-user-access", callerIsAdmin = true) {
  const permissionRows = new Map<string, Record<string, unknown>>([["target", { user_id: "target", can_manage_cashbook: true }]]);
  const roleRows = new Map<string, string>([["target", "admin"]]);
  const upsert = vi.fn(async (row: Record<string, unknown>, options: { onConflict: string }) => {
    expect(options.onConflict).toBe("user_id");
    permissionRows.set(String(row.user_id), { ...permissionRows.get(String(row.user_id)), ...row });
    return { error: null };
  });
  const createUser = vi.fn(async () => { roleRows.set("target", "user"); return { data: { user: { id: "target" } }, error: null }; });
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: "caller" } }, error: null }), admin: { createUser } },
    from: (table: string) => {
      if (table === "user_permissions") return { upsert };
      let userId = "";
      let nextRole: string | undefined;
      const query = {
        select: () => query,
        eq: (key: string, value: string) => { if (key === "user_id") userId = value; return query; },
        update: (payload: { role: string }) => { nextRole = payload.role; return query; },
        insert: async (payload: { user_id: string; role: string }) => { roleRows.set(payload.user_id, payload.role); return { error: null }; },
        maybeSingle: async () => ({ data: callerIsAdmin ? { role: "admin" } : null }),
        then: (resolve: (value: unknown) => unknown) => {
          if (nextRole) roleRows.set(userId, nextRole);
          return Promise.resolve(resolve({ data: roleRows.has(userId) ? [{ id: "role-row" }] : [], error: null }));
        },
      };
      return query;
    },
  };
  let handler: (request: Request) => Promise<Response>;
  const source = readFileSync(new NodeURL(`../../supabase/functions/${name}/index.ts`, import.meta.url), "utf8").replace(/^import .*;\r?\n/gm, "");
  runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText, {
    serve: (callback: typeof handler) => { handler = callback; }, createClient: () => client,
    Deno: { env: { get: () => "test-value" } }, Request, Response, console,
  });
  return { request: (accessLevel: string) => handler!(new Request("https://example.test/function", { method: "POST", headers: { Authorization: "Bearer user-token", "Content-Type": "application/json" }, body: JSON.stringify({ userId: "target", email: "cashbook@example.com", password: "test-password", accessLevel, role: "admin" }) })), permissionRows, roleRows, upsert, createUser };
}

describe("Cashbook-only Edge Function permissions", () => {
  it.each(["create-user", "update-user-access"] as const)("grants only Cash Book operations through %s, even with a legacy admin field", async (name) => {
    const test = makeHandler(name);
    expect((await test.request("cashbook_only")).status).toBe(200);
    expect(test.roleRows.get("target")).toBe("user");
    expect(test.permissionRows.get("target")).toMatchObject({
      can_manage_cashbook: true, can_manage_roles: false, can_view_students: false, can_edit_students: false,
      can_edit_fees: false, can_view_teachers: false, can_edit_teachers: false, can_edit_salaries: false,
    });
  });

  it.each(["students_only", "students_view", "teachers_only", "both_view", "both_edit", "admin"])("revokes dedicated Cash Book access when switching to %s", async (profile) => {
    const test = makeHandler("update-user-access");
    expect((await test.request(profile)).status).toBe(200);
    expect(test.permissionRows.get("target")?.can_manage_cashbook).toBe(false);
    expect(test.permissionRows.get("target")?.can_manage_roles).toBe(profile === "admin");
  });

  it.each(["create-user", "update-user-access"] as const)("does not let a Cashbook-only caller use %s", async (name) => {
    const test = makeHandler(name, false);
    expect((await test.request("admin")).status).toBe(403);
    expect(test.upsert).not.toHaveBeenCalled();
    expect(test.createUser).not.toHaveBeenCalled();
  });
});
