import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { SecuritySchedule } from "@/lib/teacherSecurityDeposit";

export function useTeacherSecurity() {
  const [schedule, setSchedule] = useState<SecuritySchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const { data, error } = await (supabase as any).rpc("teacher_security_schedule");
      if (error) throw error;
      setSchedule(data);
      setError("");
    } catch (e: any) {
      setError(e?.message || "Security deposit setup is unavailable");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return { schedule, loading, error, refresh };
}
