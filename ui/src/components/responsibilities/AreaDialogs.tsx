import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ResponsibilityArea } from "@paperclipai/shared";
import { describeError } from "@/api/errors";
import { responsibilityAreasApi } from "@/api/responsibilities";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useResolvedViewerId } from "@/hooks/useResolvedViewerId";
import { Input } from "@/components/ui/input";
import { queryKeys } from "@/lib/queryKeys";

type AreaRef = Pick<ResponsibilityArea, "id" | "title" | "status">;

/** The viewer's areas that can take a responsibility (active and proposed). */
export function useResponsibilityAreas(companyId: string | null | undefined, enabled = true) {
  const { userId } = useResolvedViewerId({ enabled });
  return useQuery({
    queryKey: [...queryKeys.responsibilities.areas(companyId ?? "__none__"), userId],
    queryFn: () => responsibilityAreasApi.list(companyId!),
    enabled: enabled && !!companyId && !!userId,
  });
}

function useAreaMutationRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.responsibilities.all });
}

/** "Add an area": one name. An existing area with the same name is returned instead of a copy. */
export function AddAreaDialog({
  open,
  onOpenChange,
  companyId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  onCreated?: (area: ResponsibilityArea) => void;
}) {
  const refresh = useAreaMutationRefresh();
  const [title, setTitle] = useState("");
  const create = useMutation({
    mutationFn: () => responsibilityAreasApi.create(companyId, { title: title.trim() }),
    onSuccess: (area) => {
      void refresh();
      onCreated?.(area);
      onOpenChange(false);
    },
  });
  const reset = create.reset;
  useEffect(() => {
    if (!open) return;
    setTitle("");
    reset();
  }, [open, reset]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || create.isPending) return;
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form className="flex flex-col gap-5" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>添加区域</DialogTitle>
            <DialogDescription>
              你关心什么?一个领域是广阔的，如筹款或雇佣。没有人拥有它，也没有期限;你拥有的责任就落在它下面。
            </DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-foreground">名称</span>
            <Input
              autoFocus
              value={title}
              maxLength={200}
              placeholder="例如，筹资"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          {create.error ? (
            <p role="alert" className="text-sm text-destructive">
              无法增加面积。 {describeError(create.error).body}
            </p>
          ) : null}
          <DialogFooter className="items-center sm:justify-between">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={!title.trim() || create.isPending}>
              {create.isPending ? "正在添加…" : "添加区域"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Rename an area. Areas are company-wide, so everyone sees the new name. */
export function RenameAreaDialog({
  area,
  onOpenChange,
}: {
  /** The area to rename; null closes the dialog. */
  area: AreaRef | null;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useAreaMutationRefresh();
  const [title, setTitle] = useState("");
  const rename = useMutation({
    mutationFn: () => responsibilityAreasApi.update(area!.id, { title: title.trim() }),
    onSuccess: () => {
      void refresh();
      onOpenChange(false);
    },
  });
  const reset = rename.reset;
  useEffect(() => {
    if (!area) return;
    setTitle(area.title);
    reset();
  }, [area, reset]);

  const unchanged = !area || title.trim() === area.title;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || unchanged || rename.isPending) return;
    rename.mutate();
  };

  return (
    <Dialog open={area !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <form className="flex flex-col gap-5" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>重命名区域</DialogTitle>
            <DialogDescription>公司里每个人都看到这个新名字。</DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-foreground">名称</span>
            <Input autoFocus value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
          </label>
          {rename.error ? (
            <p role="alert" className="text-sm text-destructive">
              无法重新命名此区域。 Name {describeError(rename.error).body}
            </p>
          ) : null}
          <DialogFooter className="items-center sm:justify-between">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={!title.trim() || unchanged || rename.isPending}>
              {rename.isPending ? "正在保存…" : "保存名称"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Archive an area. Its responsibilities stay filed under it (the server keeps
 * them), so say so and point at moving them first.
 */
export function ArchiveAreaDialog({
  area,
  ownedHere,
  onOpenChange,
}: {
  area: AreaRef | null;
  /** How many of this person's responsibilities sit in it. */
  ownedHere: number;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useAreaMutationRefresh();
  const archive = useMutation({
    mutationFn: () => responsibilityAreasApi.update(area!.id, { status: "archived" }),
    onSuccess: () => {
      void refresh();
      onOpenChange(false);
    },
  });
  const reset = archive.reset;
  useEffect(() => {
    if (area) reset();
  }, [area, reset]);

  return (
    <AlertDialog open={area !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>归档 {area?.title}?</AlertDialogTitle>
          <AlertDialogDescription>
            公司里每个人都可以存档下不来新的文件
            {ownedHere > 0
              ? `您的 ${ownedHere === 1 ? "responsibility" : `${ownedHere} responsibilities`}在它中停留${ownedHere === 1 ? "s" : ""} 直至您移动${ownedHere === 1 ? "it" : "them"}到另一个区域。`
              : ""}{" "}
            你可以待会再还回去
          </AlertDialogDescription>
        </AlertDialogHeader>
        {archive.error ? (
          <p role="alert" className="text-sm text-destructive">
            无法将该地区存档。 {describeError(archive.error).body}
          </p>
        ) : null}
        <AlertDialogFooter className="items-center sm:justify-between">
          <AlertDialogCancel>留着吧</AlertDialogCancel>
          <Button disabled={archive.isPending} onClick={() => archive.mutate()}>
            {archive.isPending ? "存档…" : "存档区域"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Restore an archived area (one click; errors are returned to the caller). */
export function useRestoreArea() {
  const refresh = useAreaMutationRefresh();
  return useMutation({
    mutationFn: (areaId: string) => responsibilityAreasApi.update(areaId, { status: "active" }),
    onSuccess: () => void refresh(),
  });
}
