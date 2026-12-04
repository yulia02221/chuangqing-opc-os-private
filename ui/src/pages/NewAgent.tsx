import { useEffect } from "react";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { NewAgentSetup } from "../components/new-agent/NewAgentSetup";

export function NewAgent() {
  const { setBreadcrumbs } = useBreadcrumbs();
  useEffect(() => {
    setBreadcrumbs([
      { label: "AI 员工", href: "/agents" },
      { label: "新建员工" },
    ]);
  }, [setBreadcrumbs]);
  return <NewAgentSetup />;
}
