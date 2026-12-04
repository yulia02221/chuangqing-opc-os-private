import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Project } from "@paperclipai/shared";
import { projectsApi } from "@/api/projects";
import { Button } from "./ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";
import { cn } from "@/lib/utils";

export function ProjectGitAuthorization({ project }: { project: Project }) {
  const client = useQueryClient();
  const key = ["project-git-authorization", project.companyId, project.id];
  const authorization = useQuery({
    queryKey: key,
    queryFn: () => projectsApi.gitAuthorization(project.id),
  });
  const [selected, setSelected] = useState<string>("");
  const save = useMutation({
    mutationFn: (grantId: string | null) => projectsApi.setGitAuthorization(project.id, grantId),
    onSuccess: (data) => {
      client.setQueryData(key, data);
      setSelected("");
    },
  });
  const data = authorization.data;
  return (
    <section aria-label="背景 GitHub 授权" className="flex flex-col gap-3 py-4">
      <h3 className="text-sm font-medium">背景 GitHub 授权</h3>
      <p className="text-sm text-muted-foreground">
        允许此工程的工作空间提供者使用您的 GitHub 连接器进行寄存器提供和维护，直至撤销。这样可以使用已有的 GitHub 权限与提供者共享连接器证书。项目寄存器编辑器可以添加此连接覆盖的寄存器。在 GitHub 连接中管理寄存器访问。 任务运行继续使用自己的身份。
      </p>
      {data?.grantId && (
        <p role="status" className={cn("text-sm", ANALYTICS_MASK_CLASS)}>
          授权：{" "}
          {data.options.find((option) => option.grantId === data.grantId)?.login ??
            "选定赠款(另一成员无法获取或拥有)"}
        </p>
      )}
      {data && (
        <div className="flex flex-wrap gap-2">
          <Select value={selected} onValueChange={setSelected} disabled={save.isPending}>
            <SelectTrigger aria-label="您的 GitHub 授权" className={ANALYTICS_MASK_CLASS}>
              <SelectValue placeholder="选择您的 GitHub 账户" />
            </SelectTrigger>
            <SelectContent>
              {data.options.map((option) => (
                <SelectItem key={option.grantId} value={option.grantId} className={ANALYTICS_MASK_CLASS}>
                  {option.login} · {option.connectionName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button disabled={!selected || save.isPending} onClick={() => save.mutate(selected)}>
            授权项目
          </Button>
          {data.grantId && (
            <Button variant="outline" disabled={save.isPending} onClick={() => save.mutate(null)}>
              撤销授权
            </Button>
          )}
        </div>
      )}
      {data && !data.options.length && (
        <p className="text-sm text-muted-foreground">
          连接您的 GitHub 账户，并为这家公司安装连接器以授权它。
        </p>
      )}
      {(authorization.error || save.error) && (
        <p role="alert" className="text-sm text-destructive">
          {(authorization.error || save.error)?.message}
        </p>
      )}
    </section>
  );
}
