
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, CircleCheck, Plus, RefreshCw, Settings2, Unplug } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { authApi } from "@/api/auth";
import { queryKeys } from "@/lib/queryKeys";
import { Action, Field, Modal, Problem } from "../Forms";
import { errorText } from "../model";
import { Empty, Panel, Status } from "./parts";
import { readLocal, storeMedia, useLocal, type Media } from "./storage";
import { matrixMediaApi, type LoginSession, type PublishAccount, type PublishJob, type PublishPlatform, type PublishTarget } from "./matrixmedia-api";
import { creativeStatements, cropForPublication, emptyDraft, imageTypes, ratios, readAsset, videoCover, videoTypes,
  type MatrixDraft, type MatrixMode, type MatrixRatio } from "./matrixmedia-media";
import { MatrixComposer } from "./MatrixComposer";
import { MatrixPreview, matrixPlatforms } from "./MatrixPreview";
import "./matrix-publishing.css";

const timeFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" });
const targetText: Record<PublishTarget["status"], string> = {
  waiting: "等待发送", sending: "发送中", submitted: "已提交平台", failed: "提交失败",
  expired: "需要重新登录", uncertain: "结果待核实",
};

export function AccountLogin({ id, platform, account, purpose, onClose, onConnected }: {
  id: string; platform: PublishPlatform; account?: PublishAccount; onClose: () => void; onConnected: () => void;
  purpose?: "analytics";
}) {
  const [label, setLabel] = useState(account?.label ?? platform.name);
  const [login, setLogin] = useState<LoginSession>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const state = useQuery({
    queryKey: ["matrixmedia-login", id, login?.id],
    queryFn: () => matrixMediaApi.loginStatus(id, login!.id),
    enabled: Boolean(login),
    refetchInterval: (query) => !query.state.data || query.state.data.state === "waiting" ? 1500 : false,
    retry: false,
  });
  useEffect(() => {
    if (state.data?.state === "connected") onConnected();
  }, [state.data?.state, onConnected]);
  async function start(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setLogin(await matrixMediaApi.connect(id, { platform: platform.id, label, accountId: account?.id, purpose }));
    } catch (e) {
      setError(errorText(e));
    } finally { setBusy(false); }
  }
  function close() {
    if (busy) return;
    if (login && (!state.data || state.data.state === "waiting")) void matrixMediaApi.closeLogin(id, login.id).catch(() => {});
    onClose();
  }
  const failed = state.data?.state === "failed" || state.isError;
  return <Modal title={account ? "重新登录 " + platform.name : "连接 " + platform.name}
    description="请用自己的平台账号扫码，完成手机上的确认。" onClose={close}>
    {!login || failed ? <form className="opc-form" onSubmit={start}>
      <Field label="账号备注"><input required maxLength={40} value={label} disabled={Boolean(account)} onChange={(event) => setLabel(event.target.value)} /></Field>
      <Problem text={error || (failed ? "扫码已失效或登录未完成，请重新获取二维码。" : "")} />
      <Action type="submit" busy={busy}>获取登录二维码</Action>
    </form> : <div className="matrix-qr" aria-live="polite">
      {state.data?.image
        ? <img src={state.data.image} alt={platform.name + "登录二维码"} />
        : <p role="status">正在向平台获取二维码…</p>}
      <span>请扫码并在手机上确认登录</span>
      <button type="button" className="growth-link" onClick={close}>取消扫码</button>
    </div>}
  </Modal>;
}

function JobRows({ jobs, platformNames, onCancel }: { jobs: PublishJob[]; platformNames: Map<string, string>; onCancel: (job: PublishJob) => void }) {
  if (!jobs.length) return <Empty icon={CalendarClock} title="暂无发布记录" detail="发布或排期后，可在这里查看每个平台的提交结果。" />;
  return <div className="matrix-jobs">
    {jobs.map((job) => <article key={job.id} className="matrix-job">
      <header>
        <div><strong>{job.title}</strong><small>{job.draft ? "视频草稿" : job.kind === "video" ? "视频" : "图文"} · {timeFormat.format(job.publishAt)}</small></div>
        {job.status === "queued" && <button className="growth-link" type="button" onClick={() => onCancel(job)}>取消排期</button>}
        {job.status === "cancelled" && <Status>已取消</Status>}
      </header>
      {job.status !== "cancelled" && <ul aria-label="各平台状态">{job.targets.map((target) =>
        <li key={target.id}><span>{platformNames.get(target.platform) ?? target.platform} · {target.label}</span>
          <Status active={target.status === "submitted"}>{job.draft && target.status === "submitted" ? "已提交平台草稿箱" : targetText[target.status]}</Status></li>)}</ul>}
      {job.targets.some((target) => target.status === "uncertain") && <p className="growth-muted">请到平台创作者中心核对作品后再决定是否重发。</p>}
      {job.creativeStatement && job.creativeStatement !== "none" && <small>创作声明 · {creativeStatements[job.creativeStatement]}（待在平台设置）</small>}
    </article>)}
  </div>;
}

export function MatrixPublishing({ id, notify }: { id: string; notify: (message: string) => void }) {
  const session = useQuery({ queryKey: queryKeys.auth.session, queryFn: () => authApi.getSession() });
  if (session.isPending) return <p className="growth-muted" role="status">正在读取发布身份…</p>;
  if (session.isError) return <Problem text={errorText(session.error)} />;
  const localScope = id + ":" + (session.data?.user?.id ?? session.data?.session?.userId ?? "local-board");
  return <PublishingWorkspace key={localScope} id={id} localScope={localScope} notify={notify} />;
}

type SavedWorkspace = {
  mode: MatrixMode;
  ratios: Record<MatrixMode, MatrixRatio>;
  drafts: Record<MatrixMode, MatrixDraft>;
};

function initialWorkspace(scope: string): SavedWorkspace {
  const previous = readLocal("opc.matrixmedia.draft." + scope, emptyDraft);
  const mode = previous.media[0]?.kind === "image" ? "image" : "video";
  return {
    mode,
    ratios: { video: "9:16", image: mode === "image" ? "raw" : "9:16" },
    drafts: { video: mode === "video" ? previous : emptyDraft, image: mode === "image" ? previous : emptyDraft },
  };
}

function PublishingWorkspace({ id, localScope, notify }: { id: string; localScope: string; notify: (message: string) => void }) {
  const [initial] = useState(() => initialWorkspace(localScope));
  const [workspace, saveWorkspace, offline] = useLocal("opc.matrixmedia.workspace." + localScope, initial);
  const { mode } = workspace;
  const draft = workspace.drafts[mode];
  const ratio = workspace.ratios[mode];
  const scheduled = !draft.draftOnly && (draft.publishLater ?? Boolean(draft.date));
  const [selected, setSelected] = useState<string[]>([]);
  const [taskId, setTaskId] = useState<string>();
  const [settings, setSettings] = useState(false);
  const [login, setLogin] = useState<{ platform: PublishPlatform; account?: PublishAccount }>();
  const [remove, setRemove] = useState<PublishAccount>();
  const [cancel, setCancel] = useState<PublishJob>();
  const [confirm, setConfirm] = useState(false);
  const [reset, setReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const state = useQuery({
    queryKey: ["matrixmedia", localScope],
    queryFn: () => matrixMediaApi.overview(id),
    refetchInterval: (query) => query.state.data?.jobs.some((job) => job.status === "running") ? 3000
      : query.state.data?.jobs.some((job) => job.status === "queued") ? 6000 : false,
    retry: false,
  });
  const accounts = state.data?.accounts ?? [];
  const names = new Map<string, string>(matrixPlatforms.map((platform) => [platform.id, platform.name]));
  const chosen = accounts.filter((account) => selected.includes(account.id) && account.connected &&
    (mode === "video" || matrixPlatforms.some((platform) => platform.id === account.platform && platform.images)));
  const canSend = Boolean(state.data?.available && chosen.length &&
    (!draft.draftOnly || chosen.every((account) => account.platform === "tencent")));

  useEffect(() => {
    const transfer = location.state as { company?: string; growthMedia?: Media } | null;
    const asset = transfer?.growthMedia;
    if (transfer?.company !== id || !asset) return;
    const destination: MatrixMode = asset.kind === "video" ? "video" : "image";
    const current = workspace.drafts[destination];
    const exists = current.media.some((row) => (row.fileId && row.fileId === asset.fileId) || (row.url && row.url === asset.url));
    if (exists) {
      saveWorkspace({ ...workspace, mode: destination });
    } else if (current.media.length < (destination === "video" ? 1 : 9)) {
      saveWorkspace({ ...workspace, mode: destination, drafts: { ...workspace.drafts, [destination]: { ...current, media: [...current.media, asset] } } });
    } else {
      notify(destination === "video" ? "请先移除草稿中的视频，再从创作画布添加。" : "图文草稿已达 9 张，请先移除部分图片。");
    }
    setTaskId(undefined);
    void navigate(location.pathname + location.search, { replace: true, state: null });
  }, [id, location, navigate, notify, saveWorkspace, workspace]);

  function edit(next: MatrixDraft) {
    setTaskId(undefined);
    saveWorkspace({ ...workspace, drafts: { ...workspace.drafts, [mode]: next } });
  }

  async function perform(action: () => Promise<unknown>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function attach(files: File[], isCover = false) {
    if (!files.length) return;
    void perform(async () => {
      const allowed = (isCover || mode === "image" ? imageTypes : videoTypes).split(",");
      if (files.some((file) => !allowed.includes(file.type))) {
        throw new Error(isCover || mode === "image" ? "请选择 PNG、JPEG 或 WebP 图片。" : "请选择 MP4、MOV 或 WebM 视频。");
      }
      if (isCover || mode === "video") {
        if (files.length !== 1) throw new Error("一次请选择一个文件。");
        const file = files[0]!;
        const stored = await storeMedia(localScope, file, file.name);
        edit(isCover ? { ...draft, cover: stored } : { ...draft, media: [stored] });
      } else {
        if (draft.media.length + files.length > 9) throw new Error("每篇图文最多添加 9 张图片。");
        const media = await Promise.all(files.map((file) => storeMedia(localScope, file, file.name)));
        edit({ ...draft, media: [...draft.media, ...media] });
      }
    });
  }

  function extract() {
    const asset = draft.media[0];
    if (!asset) return;
    void perform(async () => {
      const frame = await videoCover(await readAsset(id, localScope, asset));
      edit({ ...draft, cover: await storeMedia(localScope, frame, "视频首帧.jpg") });
    });
  }

  function review(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    setError("");
    if (draft.draftOnly && !canSend) {
      if (!offline) notify("已保存到本机草稿");
      return;
    }
    if (!draft.title.trim() || !draft.media.length || !canSend) {
      setError("请填写标题、添加素材并勾选已连接的账号。");
      return;
    }
    const date = Date.parse(draft.date);
    if (scheduled && (!Number.isFinite(date) || date <= Date.now() || date > Date.now() + 90 * 86_400_000)) {
      setError("请选择未来 90 天内的发布时间。");
      return;
    }
    setConfirm(true);
  }

  function submit() {
    void perform(async () => {
      const requestId = taskId ?? crypto.randomUUID();
      setTaskId(requestId);
      const proportion = ratios.find((entry) => entry.id === ratio)?.proportion ?? 0;
      try {
        const files = [];
        for (const asset of draft.media) {
          const original = await readAsset(id, localScope, asset);
          const blob = mode === "image" ? await cropForPublication(original, proportion) : original;
          files.push({ name: asset.name, blob });
        }
        const cover = draft.cover && await readAsset(id, localScope, draft.cover);
        await matrixMediaApi.publish(id, {
          id: requestId, title: draft.title, description: draft.description, tags: draft.tags,
          accounts: chosen.map((account) => account.id),
          publishAt: scheduled ? new Date(draft.date).toISOString() : undefined,
          shortTitle: draft.shortTitle, draft: draft.draftOnly, creativeStatement: draft.statement,
        }, files, cover);
        notify(draft.draftOnly ? "已创建视频号草稿提交任务" : scheduled ? "已添加发布排期" : "已提交发布任务，可在记录查看结果");
        edit(emptyDraft);
      } finally {
        setConfirm(false);
        void state.refetch();
      }
    });
  }

  async function refreshAccounts() {
    const result = await state.refetch();
    if (result.isSuccess) notify("登录状态已刷新");
  }

  return <div className="matrix-publishing">
    <div className="matrix-channel-actions">
      <button type="button" className="matrix-secondary" onClick={() => void refreshAccounts()} disabled={state.isFetching}>
        <RefreshCw size={14} />刷新登录状态
      </button>
      <button type="button" className="matrix-secondary" onClick={() => { setSettings(true); void state.refetch(); }} disabled={busy}>
        <Settings2 size={15} />账号与设置
      </button>
    </div>
    {state.isError && <Problem text={errorText(state.error)} />}
    <div className="matrix-workbench">
      <MatrixComposer id={id} scope={localScope} mode={mode} draft={draft} ratio={ratio} previewRef={previewRef}
        connected={chosen.length} canSend={canSend} scheduled={scheduled} busy={busy} offline={offline} error={error}
        onMode={(next) => {
          if (next === mode) return;
          setError("");
          setTaskId(undefined);
          saveWorkspace({ ...workspace, mode: next });
        }}
        onEdit={edit} onRatio={(next) => { setTaskId(undefined); saveWorkspace({ ...workspace, ratios: { ...workspace.ratios, [mode]: next } }); }}
        onAttach={attach} onExtract={extract} onPublish={review} onReset={() => setReset(true)} />
      <MatrixPreview id={id} scope={localScope} mode={mode} draft={draft} ratio={ratio}
        selectedPlatforms={chosen.map((account) => account.platform)} previewRef={previewRef} />
    </div>
    <Panel title="发布记录" icon={CalendarClock} action={<button type="button" className="growth-link" onClick={() => void state.refetch()}><RefreshCw size={14} />刷新记录</button>}>
      <JobRows jobs={state.data?.jobs ?? []} platformNames={names} onCancel={setCancel} />
    </Panel>
    {settings && !login && !remove && <Modal title="账号与设置" description="扫码登录平台账号，再勾选要参与本次发布的账号。" onClose={() => setSettings(false)}>
      <div className="matrix-settings">
        <div className="matrix-settings-health"><Status active={state.data?.available}>{state.data?.available ? "发布服务就绪" : "服务暂不可用"}</Status>
          <button className="growth-link" type="button" disabled={state.isFetching} onClick={() => void refreshAccounts()}><RefreshCw size={14} />刷新登录状态</button>
        </div>
        {matrixPlatforms.map((platform) => {
          const status = state.data?.platforms.find((entry) => entry.id === platform.id);
          const linked = accounts.filter((account) => account.platform === platform.id);
          const supported = mode === "video" || platform.images;
          return <section className="matrix-platform" key={platform.id}>
            <header><span className="matrix-platform-icon"><img src={platform.icon} alt="" /></span>
              <div><strong>{platform.name}</strong><small>{status?.login === false ? "网页扫码暂不可用" : linked.length ? linked.length + " 个已登记账号" : "暂无账号"}</small></div>
              {status?.login && <button type="button" className="growth-link" disabled={!state.data?.available} onClick={() => setLogin({ platform: status })}><Plus size={14} />连接账号</button>}
            </header>
            {linked.map((account) => <div className="matrix-account" key={account.id}>
              <label title={account.label}>
                <input type="checkbox" checked={supported && account.connected && selected.includes(account.id)}
                  disabled={!supported || !account.connected || busy} onChange={(event) => {
                    const checked = event.target.checked;
                    setTaskId(undefined);
                    setSelected((current) => checked ? [...current, account.id] : current.filter((value) => value !== account.id));
                  }} />
                <span>{account.label}</span>
              </label>
              <Status active={account.connected && supported}>{!account.connected ? "待登录" : supported ? "已连接" : "仅支持视频"}</Status>
              {status?.login && !account.connected && <button type="button" className="growth-link" onClick={() => setLogin({ platform: status, account })}>重新登录</button>}
              <button type="button" className="growth-icon-button" aria-label={"断开 " + account.label} onClick={() => setRemove(account)}><Unplug size={14} /></button>
            </div>)}
          </section>;
        })}
        <Problem text={error} />
      </div>
    </Modal>}
    {login && <AccountLogin id={id} {...login} onClose={() => setLogin(undefined)} onConnected={() => {
      setLogin(undefined); notify("发布账号已连接"); void state.refetch();
    }} />}
    {reset && <Modal title="重置当前草稿" description={mode === "video" ? "将清空当前视频的素材与文案。" : "将清空当前图文的素材与文案。"} onClose={() => setReset(false)}>
      <Action onClick={() => { edit(emptyDraft); setReset(false); setError(""); }}>确认重置</Action>
    </Modal>}
    {remove && <Modal title="断开发布账号" description={"断开「" + remove.label + "」后，使用这个账号的待发布任务将无法提交。"} onClose={() => { if (!busy) setRemove(undefined); }}>
      <Action busy={busy} onClick={() => void perform(async () => {
        try { await matrixMediaApi.removeAccount(id, remove.id); await state.refetch(); }
        finally { setRemove(undefined); }
      })}>确认断开</Action>
    </Modal>}
    {cancel && <Modal title="取消发布排期" description={cancel.title} onClose={() => { if (!busy) setCancel(undefined); }}>
      <Action busy={busy} onClick={() => void perform(async () => {
        try { await matrixMediaApi.cancel(id, cancel.id); await state.refetch(); }
        finally { setCancel(undefined); }
      })}>确认取消</Action>
    </Modal>}
    {confirm && <Modal title={draft.draftOnly ? "确认提交视频号草稿" : scheduled ? "确认发布排期" : "确认发布作品"}
      description={draft.draftOnly ? "作品将提交至视频号草稿箱。" : "确认后，创擎会将素材和文案分别提交到以下账号。"}
      onClose={() => { if (!busy) setConfirm(false); }}>
      <div className="opc-form">
        <div className="growth-preview"><strong>{draft.title}</strong>{draft.description && <p>{draft.description}</p>}</div>
        <p>{draft.draftOnly ? "平台草稿" : scheduled ? timeFormat.format(new Date(draft.date)) : "立即"} · {draft.media.length} 份素材
          {mode === "image" && " · " + (ratio === "raw" ? "原始比例" : ratio)}</p>
        <ul className="matrix-review-accounts">{chosen.map((account) => <li key={account.id}>{names.get(account.platform)} · {account.label}</li>)}</ul>
        <Action busy={busy} onClick={submit}><CircleCheck size={16} />{draft.draftOnly ? "确认存草稿" : scheduled ? "确认排期" : "确认发布"}</Action>
      </div>
    </Modal>}
  </div>;
}
