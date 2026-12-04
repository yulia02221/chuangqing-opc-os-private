
import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { Action, Problem } from "../Forms";
import { errorText, type Business } from "../model";
import { Opportunities } from "./Opportunities";
import { growthApi } from "./api";
import { Publishing } from "./Publishing";
import "./growth.css";

const CreationCanvas = lazy(() => import("./CreationCanvas"));
const LeadWorkspace = lazy(() => import("./lead-workspace/LeadsApp"));
const MaitianAnalysis = lazy(() => import("./MaitianAnalysis"));

type Props = {
  id: string;
  data?: Business;
  notify: (message: string) => void;
  reload: () => Promise<unknown>;
  tab: number;
  projectId?: string;
};

export function GrowthWorkspace({ id, data, notify, reload, tab, projectId }: Props) {
  const connections = useQuery({
    queryKey: ["opc", id, "growth-connections"],
    queryFn: () => growthApi.connections(id),
    retry: false,
    enabled: tab === 2 || tab === 3,
    staleTime: 30_000,
  });
  const config = connections.data;
  const error = connections.error;
  const connectionError = error instanceof ApiError && error.status === 404 && error.code === "API route not found"
    ? "当前工作台服务缺少营销增长接口。更新服务后可重试连接，本地功能仍可使用。"
    : errorText(error);
  const props = { id, config, notify, reload, data };
  return (
    <div className="growth-workspace">
      {(tab === 2 || tab === 3) && connections.isError && (
        <div className="growth-load-error">
          <Problem text={connectionError} />
          <Action busy={connections.isFetching} onClick={() => void connections.refetch()}>重试连接</Action>
        </div>
      )}
      {tab === 0 && <Opportunities id={id} notify={notify} projectId={projectId} />}
      {tab === 1 && (
        <Suspense fallback={<p className="growth-muted" role="status">正在打开获客工作台…</p>}>
          <LeadWorkspace key={id} companyId={id} />
        </Suspense>
      )}
      {tab === 2 && (
        <Suspense fallback={<p className="growth-muted" role="status">正在打开创作画布…</p>}>
          <CreationCanvas {...props} />
        </Suspense>
      )}
      {tab === 3 && <Publishing {...props} />}
      {tab === 4 && (
        <Suspense fallback={<p className="growth-muted" role="status">正在打开增长大屏…</p>}>
          <MaitianAnalysis key={id} id={id} />
        </Suspense>
      )}
    </div>
  );
}
