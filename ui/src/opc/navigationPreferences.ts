import { useCallback, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { authApi } from "@/api/auth";
import { queryKeys } from "@/lib/queryKeys";
import { sections, type SectionId } from "./model";

const sectionIds: SectionId[] = sections.map(section => section.id);
const localChange = "opc-navigation-preference";
const memory = new Map<string, string>();

function read(key: string) {
  if (memory.has(key)) return memory.get(key)!;
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function usePreference(key: string) {
  const subscribe = useCallback((notify: () => void) => {
    function update(event: Event) {
      if (event instanceof StorageEvent && event.key !== null && event.key !== key) return;
      if (event instanceof CustomEvent && event.detail !== key) return;
      notify();
    }
    window.addEventListener("storage", update);
    window.addEventListener(localChange, update);
    return () => {
      window.removeEventListener("storage", update);
      window.removeEventListener(localChange, update);
    };
  }, [key]);
  const value = useSyncExternalStore(subscribe, () => read(key), () => "");
  function save(next: string) {
    try {
      localStorage.setItem(key, next);
      memory.delete(key);
    } catch {
      memory.set(key, next);
    }
    window.dispatchEvent(new CustomEvent(localChange, { detail: key }));
  }
  return [value, save] as const;
}

function restoreOrder(value: string): SectionId[] {
  try {
    const stored: unknown = JSON.parse(value || "[]");
    if (Array.isArray(stored)) {
      const known = stored.map((id) => id === "plan" ? "radar" : id).filter((id): id is SectionId => sectionIds.includes(id));
      return [...new Set([...known, ...sectionIds])];
    }
  } catch { /* Fall back to the product order for invalid saved values. */ }
  return sectionIds;
}

export function useNavigationPreferences() {
  const { data: session } = useQuery({ queryKey: queryKeys.auth.session, queryFn: () => authApi.getSession() });
  const prefix = "opc.navigation." + (session?.user?.id ?? session?.session?.userId ?? "local");
  const [storedOrder, saveOrder] = usePreference(prefix + ".order");
  return {
    ordered: restoreOrder(storedOrder).map(id => sections.find(section => section.id === id)!),
    saveOrder: (ids: SectionId[]) => saveOrder(JSON.stringify(ids)),
  };
}
