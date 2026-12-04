"use strict";

const form = document.getElementById("intent");
const result = document.getElementById("result");
const details = document.getElementById("details");
const feedback = document.getElementById("feedback");
const dateField = form.elements.date;
const offers = {
  portrait: "个人写真 · 1 人 / 30 分钟 / 5 张精修 · 参考价 99 元",
  friends: "好友合影 · 2–4 人 / 45 分钟 / 8 张精修 · 参考价 159 元",
};

function minimumDate() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}
dateField.min = minimumDate();
for (const field of [form.elements.nickname, form.elements.location]) {
  field.addEventListener("input", () => field.setCustomValidity(""));
}

let draft = null;
form.addEventListener("submit", (event) => {
  event.preventDefault();
  dateField.min = minimumDate();
  for (const field of [form.elements.nickname, form.elements.location]) {
    field.setCustomValidity(field.value.trim() ? "" : "请填写有效内容。");
  }
  if (!form.reportValidity()) return;
  const fields = new FormData(form);
  draft = {
    date: fields.get("date"),
    rows: [
      ["称呼", fields.get("nickname").trim()],
      ["拍摄形式", offers[fields.get("package")]],
      ["地点", fields.get("location").trim()],
      ["意向日期", fields.get("date")],
      ["意向时段", fields.get("time")],
      ["其他想法", fields.get("notes").trim() || "未填写"],
    ],
  };
  details.replaceChildren();
  for (const [label, value] of draft.rows) {
    const key = document.createElement("dt");
    const text = document.createElement("dd");
    key.textContent = label;
    text.textContent = value;
    details.append(key, text);
  }
  form.hidden = true;
  result.hidden = false;
  feedback.textContent = "你可以下载文本留存，或返回修改。";
  result.focus();
});

document.getElementById("edit").addEventListener("click", () => {
  result.hidden = true;
  form.hidden = false;
  draft = null;
  form.elements.nickname.focus();
});

document.getElementById("save").addEventListener("click", () => {
  if (!draft) return;
  const text = [
    "校园照相室 · 拍摄意向草稿",
    "演示文件。价格待验证，日期和服务需双方另行确认。文件未发送给摄影师。",
    "",
    ...draft.rows.map(([key, value]) => key + "：" + value),
    "",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }));
  const download = document.createElement("a");
  download.href = url;
  download.download = "校园照相室-拍摄意向-" + draft.date + ".txt";
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  feedback.textContent = "已请求下载，草稿可在浏览器的下载列表中查看。";
});
