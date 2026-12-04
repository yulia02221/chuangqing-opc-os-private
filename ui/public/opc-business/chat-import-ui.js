(() => {
  let current;
  const transferApi = () => workspaceBridge + "/transfers";
  const message = (op, text) => { if (!op.signal.aborted) op.status.textContent = text; };
  const deadline = (op, ms = 15000) => AbortSignal.any([op.signal, AbortSignal.timeout(ms)]);
  const request = (op, path, options = {}) => OpcChatTransfer.json(path, { ...options, signal: deadline(op) });

  window.addEventListener("opc-modal-change", () => {
    if (!current) return;
    current.controller.abort();
    clearTimeout(current.timer);
    if (current.transferId) {
      void fetch(transferApi() + "/" + current.transferId, { method: "DELETE", keepalive: true }).catch(() => {});
    }
    current = null;
  });

  function dialog(cid, label, body) {
    const record = customer(cid);
    if (!record) return null;
    openModal(label + " · " + esc(record.name),
      '<div class="chat-import-flow"><p id="chatFlowStatus" role="status"></p>' + body + "</div>",
      "确认存入档案", () => false,
    );
    const controller = new AbortController();
    current = {
      controller, signal: controller.signal, cid,
      status: $("#chatFlowStatus"),
      confirm: document.querySelector('#modal [data-act="modal-ok"]'),
    };
    current.confirm.disabled = true;
    return current;
  }

  function allowSave(op, draft) {
    if (op.signal.aborted) return;
    const text = typeof draft.text === "string" ? draft.text.trim().slice(-60000) : "";
    if (!text) { message(op, "这段会话没有可导入的文本。"); return; }
    const name = typeof draft.name === "string" ? draft.name.trim().slice(0, 160) : "";
    const src = ["飞书", "微信", "其他"].includes(draft.src) ? draft.src : "其他";
    const preview = $("#chatFlowPreview");
    preview.hidden = false;
    preview.value = text;
    message(op, (name || "聊天记录") + " · " + src + " · " + text.length + " 字。确认后存入当前客户。");
    op.confirm.disabled = false;
    $("#modal")._onOk = () => {
      const record = customer(op.cid);
      if (!record) { message(op, "当前客户已经删除。"); return false; }
      const chats = record.chats || [];
      if (!chats.some(item => item.src === src && item.name === (name || "聊天记录") && item.text === text)) {
        record.chats = [{ src, name: name || "聊天记录", text, at: todayStr() }, ...chats];
        save();
      }
      toast("聊天记录已存入档案，可开始 AI 分析");
      drawerCustomer(op.cid);
      return true;
    };
  }

  async function phoneTransfer(cid) {
    const op = dialog(cid, "手机扫码导入",
      '<div id="chatFlowQr" class="chat-flow-qr" hidden><img alt="手机传输二维码"><a target="_blank" rel="noopener noreferrer">打开传输页</a></div>' +
      '<textarea id="chatFlowPreview" readonly hidden rows="8" aria-label="聊天记录预览"></textarea>',
    );
    if (!op) return;
    if (!window.crypto?.subtle || !window.qrcode) {
      message(op, "扫码传输需要 HTTPS。也可以返回选择文件或粘贴文本。");
      return;
    }
    message(op, "正在生成一次性二维码…");
    try {
      const session = await request(op, transferApi(), { method: "POST" });
      if (op.signal.aborted) return;
      op.transferId = session.id;
      const secret = OpcChatTransfer.makeKey();
      const url = new URL("/opc-business/chat-upload.html", location.origin);
      url.hash = [session.id, session.uploadToken, secret].join(".");
      const image = qrcode(0, "M");
      image.addData(url.href);
      image.make();
      const qr = $("#chatFlowQr");
      qr.querySelector("img").src = image.createDataURL(4, 16);
      qr.querySelector("a").href = url.href;
      qr.hidden = false;
      const local = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
      message(op, local
        ? "当前是本机地址。可在同一台电脑打开传输页试用，手机需从可访问的 HTTPS 部署地址扫码。"
        : "用手机扫码，选择要发送的会话文件或粘贴文本。二维码五分钟内有效。");
      const poll = async () => {
        try {
          if (Date.now() >= session.expiresAt) throw new Error("二维码已过期，请重新打开获取。");
          const { packet } = await request(op, transferApi() + "/" + session.id);
          if (packet) {
            const draft = await OpcChatTransfer.decrypt(packet, secret, session.id);
            if (op.signal.aborted) return;
            qr.hidden = true;
            allowSave(op, draft);
          } else if (!op.signal.aborted) {
            op.timer = setTimeout(poll, 1800);
          }
        } catch (error) {
          qr.hidden = true;
          message(op, error.message);
        }
      };
      op.timer = setTimeout(poll, 1800);
    } catch (error) {
      message(op, error.message);
    }
  }

  async function feishuChooser(cid) {
    const op = dialog(cid, "选择飞书群聊",
      '<a id="chatFeishuLogin" class="btn btn-accent" target="_blank" rel="noopener noreferrer" hidden>打开飞书授权</a>' +
      '<div id="chatFeishuControls" class="chat-feishu-controls" hidden>' +
      '<label>群聊<select id="chatFeishuGroup"><option value="">请选择群聊</option></select></label>' +
      '<label>时间范围<select id="chatFeishuDays"><option value="7">近 7 天</option><option value="30" selected>近 30 天</option><option value="90">近 90 天</option></select></label>' +
      '<button type="button" class="btn" id="chatFeishuPreview">预览消息</button>' +
      '<button type="button" class="btn" id="chatFeishuMore" hidden>加载更多群聊</button></div>' +
      '<textarea id="chatFlowPreview" readonly hidden rows="8" aria-label="聊天记录预览"></textarea>',
    );
    if (!op) return;
    message(op, "正在检查飞书授权…");
    const group = $("#chatFeishuGroup");
    const days = $("#chatFeishuDays");
    const previewButton = $("#chatFeishuPreview");
    const more = $("#chatFeishuMore");
    let cursor = "";
    function clearDraft() {
      op.confirm.disabled = true;
      const preview = $("#chatFlowPreview");
      if (preview) preview.hidden = true;
    }
    async function listGroups() {
      more.disabled = true;
      try {
        const result = await request(op, workspaceBridge + "/feishu/chats" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""));
        if (op.signal.aborted) return;
        result.chats.forEach(chat => {
          if (![...group.options].some(option => option.value === chat.id)) group.add(new Option(chat.name, chat.id));
        });
        cursor = result.nextCursor;
        more.hidden = !cursor;
        $("#chatFeishuControls").hidden = false;
        message(op, group.options.length > 1 ? "请选择一个群聊和时间范围，再预览消息。" : "未找到可访问的群聊。");
      } catch (error) {
        message(op, error.message);
      } finally {
        more.disabled = false;
      }
    }
    more.addEventListener("click", listGroups);
    group.addEventListener("change", clearDraft);
    days.addEventListener("change", clearDraft);
    previewButton.addEventListener("click", async () => {
      clearDraft();
      if (!group.value) { message(op, "请先选择群聊。"); return; }
      const selected = group.selectedOptions[0];
      const range = days.value;
      previewButton.disabled = true;
      message(op, "正在读取所选群聊的消息…");
      try {
        const result = await request(op, workspaceBridge + "/feishu/chats/" + encodeURIComponent(selected.value) + "/messages?days=" + range);
        if (!op.signal.aborted && group.value === selected.value && days.value === range) {
          allowSave(op, { src: "飞书", name: selected.text, text: result.text });
        }
      } catch (error) {
        message(op, error.message);
      } finally {
        previewButton.disabled = false;
      }
    });
    try {
      const { feishu } = await request(op, workspaceBridge + "/status");
      if (op.signal.aborted) return;
      if (!feishu.configured) {
        message(op, "此部署尚未配置飞书应用。请联系管理员配置，或返回使用手机扫码、手动导入。");
        return;
      }
      if (feishu.authorized) { await listGroups(); return; }
      const login = await request(op, workspaceBridge + "/feishu/login?json=1");
      if (op.signal.aborted) return;
      const url = new URL(login.url);
      if (url.origin !== "https://accounts.feishu.cn") throw new Error("飞书授权地址无效。");
      const link = $("#chatFeishuLogin");
      link.href = url.href;
      link.hidden = false;
      message(op, "请在飞书完成授权，返回后即可选择群聊。");
      link.addEventListener("click", () => {
        const expires = Date.now() + 9 * 60_000;
        const check = async () => {
          if (op.signal.aborted) return;
          try {
            const status = await request(op, workspaceBridge + "/status");
            if (op.signal.aborted) return;
            if (status.feishu.authorized) {
              link.hidden = true;
              await listGroups();
              return;
            }
          } catch { /* Authorization may still be in progress. */ }
          if (op.signal.aborted) return;
          if (Date.now() < expires) op.timer = setTimeout(check, 2500);
          else message(op, "授权等待已结束，请关闭后重新发起。");
        };
        clearTimeout(op.timer);
        op.timer = setTimeout(check, 1500);
      });
    } catch (error) {
      message(op, error.message);
    }
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-act]");
    if (button?.dataset.act === "phone-chat-transfer") void phoneTransfer(button.dataset.id);
    if (button?.dataset.act === "feishu-chat-chooser") void feishuChooser(button.dataset.id);
  });
})();
