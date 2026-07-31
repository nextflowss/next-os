import { nextOsKeys } from "@/hooks/next-os/queryKeys";

export function cycleCascadeInvalidationKeys(operation) {
  const keys = [nextOsKeys.ciclos(), nextOsKeys.tarefas(), nextOsKeys.pecas(), ["hoje-data"]];
  if (operation === "cycle_cascade_purge") {
    keys.push(nextOsKeys.financeiro(), nextOsKeys.conversasRoot());
  }
  return keys;
}
