import { TabFilters } from "@/components/TabBar";

export const CATALOG_SOURCES = ["all", "composio", "arcade", "installed"] as const;
export type CatalogSource = typeof CATALOG_SOURCES[number];
export const CATALOG_SOURCE_NAMES = { composio: "Composio", arcade: "Arcade", executor: "Executor", installed: "已安装", all: "全部" };

export function CatalogSourceFilters({ source, onChange }: { source: CatalogSource; onChange: (source: CatalogSource) => void }) {
  return <TabFilters label="应用筛选" size="standard" items={CATALOG_SOURCES.map(value => ({ value, label: CATALOG_SOURCE_NAMES[value] }))} value={source} onValueChange={onChange} />;
}
