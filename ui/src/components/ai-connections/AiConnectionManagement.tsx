import { Button } from "@/components/ui/button";

export function AiConnectionLegacyNotice({
  onAdopt,
  readOnly = false,
}: {
  onAdopt: () => void;
  readOnly?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <h3 className="text-sm font-semibold">
        沿用当前身份凭据
      </h3>
      <p className="text-sm text-muted-foreground">
        选择并测试托管连接前，员工会继续使用当前凭据。切换前请确认账号及获准使用该账号的人员。
      </p>
      {!readOnly && (
        <Button variant="outline" className="self-start" onClick={onAdopt}>
          选择托管连接
        </Button>
      )}
    </div>
  );
}
