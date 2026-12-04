import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  FileText,
  Paperclip,
  Send,
  X,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { Action, Field, Modal, Problem } from "../Forms";
import { errorText } from "../model";
import { growthApi, type Connections, type PostizMedia } from "./api";
import { Empty, Panel, SourceLink, Status } from "./parts";
import { getMedia, storeMedia, useLocal, type Media } from "./storage";
import { MatrixPublishing } from "./MatrixPublishing";

type Draft = {
  content: string;
  date: string;
  channels: string[];
  media: Media[];
  mode?: "domestic" | "postiz";
  domestic?: string;
  title?: string;
};
type Receipt = {
  id: string;
  excerpt: string;
  date: string;
  accounts: string[];
};
const blank: Draft = { content: "", date: "", channels: [], media: [] };

type PublishingProps = { id: string; config?: Connections; notify: (message: string) => void };

export function Publishing(props: PublishingProps) {
  const [source, setSource] = useState<"matrix" | "legacy">("matrix");
  const legacy = props.config?.postiz || Boolean(props.config?.domestic?.length);
  return <>
    {legacy && <div className="matrix-controls matrix-source" role="group" aria-label="发布渠道">
      <button type="button" aria-pressed={source === "matrix"} onClick={() => setSource("matrix")}>国内平台</button>
      <button type="button" aria-pressed={source === "legacy"} onClick={() => setSource("legacy")}>已配置渠道</button>
    </div>}
    {source === "legacy" && legacy ? <LegacyPublishing {...props} /> : <MatrixPublishing id={props.id} notify={props.notify} />}
  </>;
}

function LegacyPublishing({
  id,
  config,
  notify,
}: PublishingProps) {
  const [saved, saveDraft, failed] = useLocal<Draft>(
    "opc.growth.publish." + id,
    blank,
  );
  const [receipts, saveReceipts, receiptFailed] = useLocal<Receipt[]>(
    "opc.growth.receipts." + id,
    [],
  );
  const location = useLocation();
  const navigate = useNavigate();
  const transfer = location.state as {
    growthMedia?: Media;
    company?: string;
  } | null;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const channels = useQuery({
    queryKey: ["opc", id, "postiz-channels"],
    queryFn: () => growthApi.channels(id),
    enabled: !!config?.postiz,
    retry: false,
  });
  const domestic = config?.domestic ?? [];
  const mode =
    domestic.length && (saved.mode === "domestic" || !config?.postiz)
      ? "domestic"
      : "postiz";
  const selected =
    mode === "domestic"
      ? domestic.filter((row) => row.id === saved.domestic)
      : (channels.data ?? []).filter((row) => saved.channels.includes(row.id));
  useEffect(() => {
    const asset = transfer?.growthMedia;
    if (transfer?.company !== id || !asset) return;
    if (saved.media.length >= 10) {
      notify("草稿最多可附 10 个素材，移除一项后再添加。");
    } else if (
      !saved.media.some(
        (item) =>
          (asset.fileId && item.fileId === asset.fileId) ||
          (asset.url && item.url === asset.url),
      )
    ) {
      saveDraft({ ...saved, media: [...saved.media, asset] });
      notify("素材已加入发布草稿");
    }
    void navigate(location.pathname + location.search, {
      replace: true,
      state: null,
    });
  }, [
    transfer,
    id,
    saved,
    saveDraft,
    notify,
    navigate,
    location.pathname,
    location.search,
  ]);

  async function attach(file: File) {
    if (saved.media.length >= 10 || busy) return;
    setError("");
    setBusy(true);
    try {
      const entry = await storeMedia(id, file, file.name);
      saveDraft({ ...saved, media: [...saved.media, entry] });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function requestSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (
      !saved.content.trim() ||
      !selected.length ||
      !Number.isFinite(Date.parse(saved.date)) ||
      Date.parse(saved.date) <= Date.now()
    ) {
      setError("请填写发布文案、选择渠道，并指定未来的发布时间。");
      return;
    }
    if (
      mode === "domestic" &&
      (saved.media.length !== 1 || !saved.title?.trim())
    ) {
      setError("国内渠道需要一个标题和一份图片或视频。");
      return;
    }
    setConfirm(true);
  }

  async function schedule() {
    setBusy(true);
    setError("");
    let submitted = false;
    try {
      const date = new Date(saved.date).toISOString();
      if (mode === "domestic") {
        const file = await getMedia(id, saved.media[0]);
        submitted = true;
        await growthApi.scheduleDomestic(id, {
          channel: selected[0].id,
          date,
          title: saved.title!.trim(),
          content: saved.content.trim(),
          file,
        });
      } else {
        const media: PostizMedia[] = [];
        for (const entry of saved.media)
          media.push(await growthApi.upload(id, await getMedia(id, entry)));
        submitted = true;
        await growthApi.schedule(id, {
          channels: selected.map((row) => row.id),
          date,
          content: saved.content.trim(),
          media,
        });
      }
      saveReceipts(
        [
          {
            id: crypto.randomUUID(),
            excerpt: saved.content.trim().slice(0, 120),
            date,
            accounts: selected.map((row) => row.name),
          },
          ...receipts,
        ].slice(0, 50),
      );
      saveDraft({ ...blank, mode });
      setConfirm(false);
      notify("已提交发布排期");
    } catch (e) {
      setConfirm(false);
      setError(
        errorText(e) + (submitted ? " 重试前请检查渠道的发布记录。" : ""),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form className="growth-grid" onSubmit={requestSchedule}>
        <Panel
          title="发布草稿"
          icon={FileText}
          action={
            <Status active={!failed}>
              {failed ? "保存失败" : "本机自动保存"}
            </Status>
          }
        >
          <div className="opc-form">
            {mode === "domestic" && (
              <Field label="作品标题">
                <input
                  value={saved.title ?? ""}
                  maxLength={100}
                  required
                  onChange={(e) =>
                    saveDraft({ ...saved, title: e.target.value })
                  }
                />
              </Field>
            )}
            <Field label="发布文案">
              <textarea
                rows={5}
                maxLength={5000}
                required
                value={saved.content}
                placeholder="写下要发布的内容…"
                onChange={(e) =>
                  saveDraft({ ...saved, content: e.target.value })
                }
              />
            </Field>
            <div className="growth-attachments">
              {saved.media.map((asset, i) => (
                <span
                  className="growth-attachment"
                  key={asset.fileId ?? asset.url}
                >
                  <Paperclip size={14} />
                  {asset.name}
                  <button
                    type="button"
                    aria-label={"移除 " + asset.name}
                    disabled={busy}
                    onClick={() =>
                      saveDraft({
                        ...saved,
                        media: saved.media.filter((_, j) => i !== j),
                      })
                    }
                  >
                    <X size={14} />
                  </button>
                </span>
              ))}
            </div>
            {saved.media.length < 10 && (
              <label className="growth-link growth-file-button">
                <Paperclip size={16} />
                添加素材
                <input
                  aria-label="添加发布素材"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void attach(file);
                  }}
                />
              </label>
            )}
            <Problem
              text={
                error ||
                (receiptFailed
                  ? "浏览器无法保存排期记录。请到 Postiz 核对。"
                  : "")
              }
            />
          </div>
        </Panel>
        <Panel
          title="渠道与时间"
          icon={Send}
          action={
            <Status active={mode === "domestic" || config?.postiz}>
              {mode === "domestic" ? "social-auto-upload" : "Postiz"}
            </Status>
          }
        >
          <div className="opc-form">
            {domestic.length > 0 && config?.postiz && (
              <div className="growth-filter" aria-label="渠道类型">
                <button
                  type="button"
                  aria-pressed={mode === "domestic"}
                  onClick={() => saveDraft({ ...saved, mode: "domestic" })}
                >
                  国内渠道
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "postiz"}
                  onClick={() => saveDraft({ ...saved, mode: "postiz" })}
                >
                  Postiz 渠道
                </button>
              </div>
            )}
            {mode === "domestic" ? (
              <Field label="国内发布账号">
                <select
                  required
                  value={saved.domestic ?? ""}
                  onChange={(e) =>
                    saveDraft({ ...saved, domestic: e.target.value })
                  }
                >
                  <option value="">选择账号</option>
                  {domestic.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <>
                {config?.postizDashboard && (
                  <SourceLink href={config.postizDashboard}>
                    管理发布账号 <ArrowUpRight size={14} />
                  </SourceLink>
                )}
                <Problem
                  text={channels.isError ? errorText(channels.error) : ""}
                />
                {channels.data?.length ? (
                  <div
                    className="growth-channels"
                    role="group"
                    aria-label="发布渠道"
                  >
                    {channels.data.map((row) => (
                      <label className="growth-check" key={row.id}>
                        <input
                          type="checkbox"
                          aria-label={row.name}
                          disabled={busy}
                          checked={saved.channels.includes(row.id)}
                          onChange={(e) =>
                            saveDraft({
                              ...saved,
                              channels: e.target.checked
                                ? [...saved.channels, row.id]
                                : saved.channels.filter(
                                    (channel) => channel !== row.id,
                                  ),
                            })
                          }
                        />
                        <span>
                          {row.name}
                          <small>{row.identifier}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  !channels.isError && (
                    <p className="growth-muted">
                      {config?.postiz
                        ? channels.isPending
                          ? "正在读取发布账号…"
                          : "请先在 Postiz 连接发布账号。"
                        : "连接 Postiz 或国内账号后可提交排期。"}
                    </p>
                  )
                )}
              </>
            )}
            <Field label="发布时间（本地时间）">
              <input
                type="datetime-local"
                value={saved.date}
                onChange={(e) => saveDraft({ ...saved, date: e.target.value })}
              />
            </Field>
            <Action
              type="submit"
              busy={busy}
              disabled={
                !selected.length || !saved.content.trim() || !saved.date
              }
            >
              <CalendarDays size={16} />
              确认排期
            </Action>
          </div>
        </Panel>
      </form>
      <Panel
        title="排期记录"
        icon={CalendarDays}
        action={
          config?.postizDashboard && (
            <SourceLink href={config.postizDashboard}>
              查看发布状态 <ArrowUpRight size={14} />
            </SourceLink>
          )
        }
      >
        {receipts.length ? (
          <div className="growth-list">
            {receipts.map((item) => (
              <div key={item.id} className="growth-row">
                <span className="growth-row-main">
                  <b>{item.excerpt}</b>
                  <small>
                    {item.accounts.join("、")} ·{" "}
                    {new Date(item.date).toLocaleString("zh-CN")}
                  </small>
                </span>
                <Status active>
                  <Check size={13} />
                  已提交排期
                </Status>
              </div>
            ))}
          </div>
        ) : (
          <Empty icon={CalendarDays} title="暂无排期记录" />
        )}
      </Panel>
      {confirm && (
        <Modal
          title="确认发布排期"
          onClose={() => {
            if (!busy) setConfirm(false);
          }}
        >
          <div className="opc-form">
            <p>
              {new Date(saved.date).toLocaleString("zh-CN")} ·{" "}
              {selected.map((row) => row.name).join("、")}
            </p>
            <p className="growth-preview">{saved.content}</p>
            {!!saved.media.length && (
              <p className="growth-muted">
                将同时提交 {saved.media.length} 个素材。
              </p>
            )}
            <Action busy={busy} onClick={() => void schedule()}>
              确认提交给{mode === "domestic" ? "国内渠道" : " Postiz"}
            </Action>
          </div>
        </Modal>
      )}
    </>
  );
}
