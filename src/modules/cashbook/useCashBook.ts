import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { loadCashBook } from "./repository";
import { canAccessCashBook } from "@/lib/cashBookAccess";

export function useCashBook() {
  const { user, permissions } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = ["cashbook", user?.id];
  const allowed = Boolean(user && canAccessCashBook(permissions));
  const query = useQuery({ queryKey, queryFn: loadCashBook, enabled: allowed, retry: false, staleTime: 0 });
  const mutation = useMutation({
    mutationFn: async (operation: () => Promise<void>) => {
      if (!allowed) throw new Error("Cash Book access is required.");
      await operation();
    },
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey }); },
  });
  return { ...query, allowed, saving: mutation.isPending, run: mutation.mutateAsync };
}
