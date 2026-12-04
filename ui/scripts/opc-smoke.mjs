// Exercise a running founder workspace. Creates and removes one explicitly named QA customer.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";

const base = process.env.OPC_URL || "http://127.0.0.1:3188";
const out = process.env.OPC_SCREENSHOTS;
if (out) await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.OPC_BROWSER_CHANNEL
    ? { channel: process.env.OPC_BROWSER_CHANNEL }
    : {}),
});
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(45000);
const shot = async (name) => {
  if (out)
    await page.screenshot({
      path: resolve(out, name + ".png"),
      animations: "disabled",
    });
};
try {
  await page.goto(base);
  await page
    .getByRole("button", { name: "查看当前阶段", exact: true })
    .waitFor();
  await shot("工作台-桌面");
  await page.getByRole("button", { name: "查看当前阶段", exact: true }).click();
  const taskHref = await page
    .getByRole("dialog")
    .getByRole("link", { name: "查看阶段任务与成果" })
    .getAttribute("href");
  assert.match(taskHref, /\/issues\//);
  const native = await browser.newPage();
  await native.goto(new URL(taskHref, base).href);
  const issueId = taskHref.split("/").pop();
  const issue = await (
    await native.request.get(new URL("/api/issues/" + issueId, base).href)
  ).json();
  await expect(native.locator("body")).toContainText(issue.title, {
    timeout: 90000,
  });
  await native.close();
  await page.keyboard.press("Escape");
  const businessNavigation = page.getByRole("navigation", { name: "业务导航" });
  const overview = businessNavigation.getByRole("button", { name: "创业总览", exact: true });
  await overview.click();
  await expect(overview).toHaveAttribute("aria-expanded", "false");
  await overview.click();
  await expect(overview).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Control+k");
  await page.getByLabel("关键词").fill("产品工坊");
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "协作消息 · 产品工坊", exact: true })
    .click();
  await expect(page.getByRole("region", { name: "产品工坊内容" })).toBeVisible();
  await expect(page.locator(".opc-nav-children[data-open=true] a")).toHaveCount(4);
  const expected = [
    ["创业总览", 4],
    ["热点雷达", 3],
    ["营销增长", 5],
    ["经营管理", 5],
    ["产品工坊", 4],
  ];
  let tabCount = 0;
  for (const [title, num] of expected) {
    await page
      .getByRole("navigation", { name: "业务导航" })
      .getByRole("button", { name: title, exact: true })
      .click();
    const tabs = page.locator(".opc-nav-children[data-open=true] a");
    await expect(tabs).toHaveCount(num);
    for (let i = 0; i < num; i++) {
      const tabName = await tabs.nth(i).innerText();
      await tabs.nth(i).click();
      await expect(tabs.nth(i)).toHaveAttribute("aria-current", "page");
      await expect(page.locator(".opc-main .opc-heading h1")).toHaveText(tabName);
      assert.equal(await page.locator(".opc-error-banner").count(), 0);
      tabCount++;
    }
  }
  await expect(businessNavigation.getByRole("button", { name: "创业规划", exact: true })).toHaveCount(0);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "经营管理", exact: true })
    .click();
  const customerName = "界面验收临时记录-" + Date.now();
  await page.getByRole("button", { name: "新增客户" }).click();
  await page.getByLabel("客户名称", { exact: true }).fill(customerName);
  await page.getByRole("button", { name: "保存记录" }).click();
  const row = page.getByRole("row").filter({ hasText: customerName });
  try {
    await row.getByRole("button", { name: "跟进", exact: true }).click();
    await page.getByLabel("本次沟通情况").fill("界面验收，没有实际客户往来。");
    await page.getByRole("button", { name: "保存记录" }).click();
    await page.reload();
    await row.getByRole("button", { name: "跟进", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByText("界面验收，没有实际客户往来。", { exact: true })
      .waitFor();
    await page.keyboard.press("Escape");
  } finally {
    if (await page.getByRole("dialog").count())
      await page.keyboard.press("Escape");
    await row.getByRole("button", { name: "删除", exact: true }).click();
    await page.getByRole("button", { name: "确认删除", exact: true }).click();
    await row.waitFor({ state: "detached" });
  }
  await page.getByRole("button", { name: "新建任务", exact: true }).click();
  await page.getByLabel("执行员工").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "切换公司" }).click();
  await page.getByRole("button", { name: "创建创业工作区" }).click();
  await page.getByRole("dialog").getByText("我已经有创业想法").click();
  await page.getByRole("button", { name: "下一步" }).click();
  await page.getByLabel("创业者称呼", { exact: true }).fill("验收");
  await page.getByRole("button", { name: "下一步" }).click();
  await page.getByLabel("公司名称", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.goto(base);
  await page
    .getByRole("button", { name: "查看当前阶段", exact: true })
    .waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("工作台-手机");
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.getByRole("button", { name: "打开导航" }).click();
  await businessNavigation.getByRole("button", { name: "产品工坊", exact: true }).click();
  await businessNavigation.getByRole("link", { name: "协作消息", exact: true }).click();
  await expect(page).toHaveURL(/\/workbench\/team\/messages/);
  await page.getByRole("button", { name: "打开导航" }).click();
  await businessNavigation.getByRole("button", { name: "热点雷达", exact: true }).click();
  await businessNavigation.getByRole("link", { name: "GitHub排行", exact: true }).click();
  await expect(page.locator(".opc-main .opc-heading h1")).toHaveText("GitHub排行");
  assert.equal(await page.locator(".opc-app.mobile-open").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: " + expected.length + " sections, " +
      tabCount +
      " views, native task link, search, stage panel, customer follow-up + reload + removal, onboarding, new task dialog, mobile navigation and overflow.",
  );
} finally {
  await browser.close();
}
