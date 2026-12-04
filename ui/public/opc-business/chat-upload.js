const uploadForm = document.querySelector("#uploadForm");
const uploadStatus = document.querySelector("#uploadStatus");
const [transferId, uploadToken, transferKey] = location.hash.slice(1).split(".");
history.replaceState(null, "", location.pathname);
const valid = /^[a-f0-9-]{36}$/.test(transferId) && /^[A-Za-z0-9_-]{32}$/.test(uploadToken) &&
  /^[A-Za-z0-9_-]{43}$/.test(transferKey) && Boolean(window.crypto?.subtle);

if (!valid) {
  uploadForm.hidden = true;
  uploadForm.style.display = "none";
  uploadStatus.textContent = "这个链接不可用。请从电脑重新扫码，并使用可访问的 HTTPS 地址。";
}

document.querySelector("#chatExport").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 1_048_576) {
    uploadStatus.textContent = "请选择小于 1 MB 的聊天记录文本文件。";
    return;
  }
  try {
    let text = await file.text();
    if (/\.html?$/i.test(file.name)) text = text.replace(/<[^>]+>/g, " ");
    uploadForm.elements.text.value = text.slice(-60000);
    const name = uploadForm.elements.conversation;
    if (!name.value) name.value = file.name.replace(/\.[^.]+$/, "").slice(0, 160);
    uploadStatus.textContent = text.length > 60000 ? "文件较长，已保留末尾 6 万字，可编辑后发送。" : "文件已选定。";
  } catch {
    uploadStatus.textContent = "无法读取这个文件，请尝试粘贴聊天文本。";
  }
});

uploadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!valid) return;
  const button = uploadForm.querySelector("button");
  if (button.disabled) return;
  const text = uploadForm.elements.text.value.trim();
  if (!text) return;
  button.disabled = true;
  uploadStatus.textContent = "正在加密并发送…";
  try {
    const payload = { src: uploadForm.elements.source.value, name: uploadForm.elements.conversation.value.trim(), text };
    const packet = await OpcChatTransfer.encrypt(payload, transferKey, transferId);
    await OpcChatTransfer.json("/api/opc/business-chat/transfers/" + transferId, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-OPC-Chat-Upload-Token": uploadToken },
      body: JSON.stringify(packet),
      signal: AbortSignal.timeout(15000),
    });
    uploadForm.reset();
    uploadForm.style.display = "none";
    uploadStatus.textContent = "已发送。请回到电脑预览并确认导入。";
  } catch (error) {
    uploadStatus.textContent = error.message;
    button.disabled = false;
  }
});
