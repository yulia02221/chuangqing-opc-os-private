import { useCompany } from "@/context/CompanyContext";
import { useCoordinatorWorkspaceEnabled } from "@/hooks/useCoordinatorWorkspaceEnabled";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ToggleSwitch } from "@/components/ui/toggle-switch";

export function ClassicWorkspaceSetting() {
  const { selectedCompany } = useCompany();
  const workspace = useCoordinatorWorkspaceEnabled();
  const error = workspace.error instanceof Error ? workspace.error.message : null;
  return (
    <Card className="block bg-transparent p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1.5">
          <h3 id="classic-workspace-title" className="text-sm font-medium">经典工作区</h3>
          <p id="classic-workspace-description" className="text-sm text-muted-foreground">
            使用旧版工作区代替标准协调工作区。此偏好适用于你在当前实例中的所有公司。
          </p>
          <p className="text-xs text-muted-foreground">
            默认关闭。关闭后将返回协调工作区。工作内容和同事的设置均予以保留。
          </p>
          {workspace.userId === "local-board" && (
            <p className="text-xs text-muted-foreground">此本地实例使用共享的本地董事会身份。</p>
          )}
        </div>
        <ToggleSwitch
          checked={workspace.loaded && !workspace.enabled}
          disabled={!workspace.loaded || workspace.isSaving || !workspace.userId || !selectedCompany || !!workspace.error}
          aria-label="启用经典工作区"
          aria-describedby="classic-workspace-description"
          onCheckedChange={(classicEnabled) => {
            if (!selectedCompany) return;
            void workspace.setEnabled(selectedCompany.id, !classicEnabled).catch(() => {});
          }}
        />
      </div>
      {workspace.isSaving && <p role="status" className="mt-3 text-sm text-muted-foreground">正在保存工作区…</p>}
      {!workspace.loaded && <p role="status" className="mt-3 text-sm text-muted-foreground">正在加载偏好设置…</p>}
      {error && (
        <div role="alert" className="mt-3 flex items-center gap-2 text-sm text-destructive">
          <span>{error}</span>
          <Button variant="ghost" size="sm" onClick={() => { void workspace.retry(); }}>重试</Button>
        </div>
      )}
    </Card>
  );
}
