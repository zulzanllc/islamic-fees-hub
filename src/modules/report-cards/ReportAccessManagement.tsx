import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { manageReport } from "./repository";
export function ReportAccessManagement() {
    const { isAdmin, user } = useAuth();
    const [enabled, setEnabled] = useState(false);
    const [saving, setSaving] = useState(false);
    const saveLock = useRef(false);
    const query = useQuery({ queryKey: ["report-access", user?.id], enabled: isAdmin && enabled, queryFn: async () => {
            const { data: users, error } = await (supabase as any).rpc("rc_access_users");
            if (error)
                throw error;
            return users as Array<{
                id: string;
                email: string;
                hasProfile: boolean;
                view: boolean;
                edit: boolean;
                publish: boolean;
                settings: boolean;
            }>;
        } });
    if (!isAdmin)
        return null;
    return <Card>
    <CardHeader>
    <CardTitle>Report Card Permissions</CardTitle>
    </CardHeader>
    <CardContent className="space-y-3">
    <p className="text-sm text-muted-foreground">Administrators have full report access. Grant other users report permissions independently of their portal access profile.</p>
    <Button variant="outline" onClick={() => setEnabled(!enabled)}>{enabled ? "Hide" : "Manage Report Access"}</Button>{query.error && <p role="alert">{query.error.message}</p>}{enabled && query.isFetching && <p>Loading…</p>}{enabled && query.data?.map(item => <div key={item.id} className="flex flex-wrap items-center gap-4 rounded border p-3">
        <span className="min-w-60 break-all">{item.email}</span>{(["view", "edit", "publish", "settings"] as const).map(key => <label key={key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={item[key]} disabled={saving || !item.hasProfile} onChange={event => {
                    if (saveLock.current)
                        return;
                    saveLock.current = true;
                    setSaving(true);
                    void manageReport("set_access", { user_id: item.id, [key]: event.target.checked })
                        .then(() => query.refetch()).then(() => toast.success("Report access updated. User should reload access."))
                        .catch(error => toast.error(error.message)).finally(() => {
                        saveLock.current = false;
                        setSaving(false);
                    });
                }}/>{key === "settings" ? "Manage settings" : key.charAt(0).toUpperCase() + key.slice(1)}</label>)}{!item.hasProfile && <span className="text-sm">Assign portal access first</span>}</div>)}</CardContent>
    </Card>;
}
