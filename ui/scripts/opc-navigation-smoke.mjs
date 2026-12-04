// Run against a local OPC workspace in an isolated browser profile.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";

const base = process.env.OPC_URL || "http://127.0.0.1:3188";
const screenshots = process.env.OPC_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ channel: process.env.OPC_BROWSER_CHANNEL || undefined });
const nav = page => page.getByRole("navigation", { name: "业务导航" });
const group = (page, name) => nav(page).getByRole("button", { name, exact: true });
const link = (page, name) => nav(page).getByRole("link", { name, exact: true });
const sidebar = page => page.getByRole("complementary", { name: "工作台侧栏" });
const heading = page => page.locator(".opc-main .opc-heading h1");
const particles = page => page.locator(".opc-atmosphere canvas");
const beam = page => page.locator(".opc-atmosphere-light");
const errors = [];

async function setup(options) {
  const context = await browser.newContext({ serviceWorkers: "block", ...options });
  await context.route("**/api/**", route =>
    ["GET", "HEAD", "OPTIONS"].includes(route.request().method()) ? route.continue() : route.abort());
  // Verify the workbench's iframe placement independently of the optional canvas backend.
  await context.route(/\/canvas(?:[/?]|$)/, route => {
    const request = route.request();
    return request.isNavigationRequest() && request.frame().parentFrame()
      ? route.fulfill({ contentType: "text/html", body: "<!doctype html><title>画布</title>" })
      : route.continue();
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  return page;
}
async function shot(page, name) {
  if (screenshots) await page.screenshot({ path: join(screenshots, name + ".png"), animations: "disabled" });
}
async function navigate(page, path) {
  await page.goto(base + path);
  await expect(page.locator(".opc-main h1")).toBeVisible();
}
async function checkViewport(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const main = await page.locator(".opc-main").boundingBox();
  assert.ok(main && main.width > 0 && main.height > 0);
}

try {
  const page = await setup({ viewport: { width: 1440, height: 930 } });
  await navigate(page, "/workbench/growth?tab=2");
  await expect(heading(page)).toHaveText("内容创作");
  await expect(group(page, "营销增长")).toHaveAttribute("aria-expanded", "true");
  await expect(link(page, "内容创作")).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".opc-main a").filter({ hasText: /^内容创作$/ })).toHaveCount(0);
  await expect(page.locator('iframe[title^="无限画布"]')).toBeVisible();
  await group(page, "营销增长").click();
  await expect(group(page, "营销增长")).toHaveAttribute("aria-expanded", "false");
  await expect(link(page, "内容创作")).toHaveCount(0);
  await expect(page).toHaveURL(/\/workbench\/growth\?tab=2$/);
  await group(page, "营销增长").press("Enter");
  await expect(link(page, "内容创作")).toBeVisible();
  await link(page, "商机发现").click();
  await expect(link(page, "商机发现")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect(page.locator(".opp")).toBeVisible();
  await expect(page.getByText(/正在读取线索/)).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(() => particles(page).evaluate(canvas => {
    const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    return pixels.some((pixel, index) => index % 4 === 3 && pixel > 30);
  })).toBe(true);
  const firstFrame = await particles(page).evaluate(canvas => canvas.toDataURL());
  const firstBeam = await beam(page).evaluate(node => getComputedStyle(node).transform);
  await expect.poll(() => particles(page).evaluate(canvas => canvas.toDataURL())).not.toBe(firstFrame);
  await expect.poll(() => beam(page).evaluate(node => getComputedStyle(node).transform)).not.toBe(firstBeam);
  const risingShare = await particles(page).evaluate(async canvas => {
    const drawing = canvas.getContext("2d");
    const sampleHeights = () => new Promise(resolve => {
      const heights = [];
      const { arc, clearRect } = drawing;
      drawing.arc = function (...args) {
        heights.push(args[1]);
        arc.apply(this, args);
      };
      drawing.clearRect = function (...args) {
        if (heights.length) {
          drawing.arc = arc;
          drawing.clearRect = clearRect;
          resolve(heights);
        }
        clearRect.apply(this, args);
      };
    });
    const before = await sampleHeights();
    await new Promise(resolve => window.setTimeout(resolve, 460));
    const after = await sampleHeights();
    return before.filter((height, index) => height - after[index] > 4).length / before.length;
  });
  assert.ok(risingShare > .75, "Most particles should measurably rise over consecutive frames.");
  await shot(page, "workbench-dark");

  const railGroup = group(page, "营销增长");
  const chevron = railGroup.locator(".opc-nav-chevron");
  await page.locator(".opc-heading h1").hover();
  const restingChevron = await chevron.boundingBox();
  await railGroup.hover();
  assert.equal((await chevron.boundingBox()).x, restingChevron.x);
  const selectedList = railGroup.locator("xpath=../following-sibling::div").locator("ul");
  await selectedList.evaluate(list => {
    list.addEventListener("transitionrun", event => {
      if (event.pseudoElement === "::before" && event.propertyName === "translate") list.dataset.selectionMoved = "true";
    });
  });
  await link(page, "智能获客").click();
  await expect(link(page, "智能获客")).toHaveAttribute("aria-current", "page");
  await expect(heading(page)).toHaveText("智能获客");
  await expect(page.locator(".opc-top-title")).toHaveText("智能获客");
  await expect(selectedList).toHaveAttribute("data-selection-moved", "true");
  await link(page, "商机发现").click();
  await expect(link(page, "商机发现")).toHaveAttribute("aria-current", "page");

  await sidebar(page).getByRole("button", { name: "切换到浅色主题" }).click();
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  await expect(sidebar(page).getByRole("button", { name: "切换到深色主题" })).toBeVisible();
  await expect(page.locator(".opc-atmosphere")).toHaveAttribute("data-theme", "light");
  await shot(page, "workbench-light");
  await page.reload();
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  await expect(link(page, "商机发现")).toBeVisible();
  await group(page, "产品工坊").click();
  await expect(page).toHaveURL(/\/workbench\/team\/messages/);
  await expect(group(page, "营销增长")).toHaveAttribute("aria-expanded", "false");
  await expect(group(page, "产品工坊")).toHaveAttribute("aria-expanded", "true");
  await expect(nav(page).locator(".opc-nav-children[data-open=true] a")).toHaveText(["协作消息", "团队画布", "员工管理", "技能管理"]);
  await link(page, "员工管理").click();
  await expect(page).toHaveURL(/\/workbench\/team\/agents\/all/);
  await expect(link(page, "员工管理")).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(link(page, "协作消息")).toHaveAttribute("aria-current", "page");
  await expect(heading(page)).toHaveText("协作消息");
  await sidebar(page).getByRole("button", { name: "切换到深色主题" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await shot(page, "workbench-team-dark");

  const titles = () => nav(page).locator(".opc-nav-group").allTextContents();
  const first = (await titles())[0];
  const sort = nav(page).getByRole("button", { name: "调整顺序：" + first, exact: true });
  await sort.focus();
  await page.keyboard.press("Space", { delay: 80 });
  await expect(page.locator(".opc-nav-section[data-dragging]")).toHaveCount(1);
  await page.keyboard.press("ArrowDown", { delay: 80 });
  await expect(page.locator("[aria-live]").filter({ hasText: "当前位置，第2项" })).toBeAttached();
  await page.keyboard.press("Space");
  await expect.poll(async () => (await titles()).indexOf(first)).toBe(1);
  await page.reload();
  await expect.poll(async () => (await titles()).indexOf(first)).toBe(1);

  for (const [title, currentPage, count] of [
    ["创业总览", "创业进度", 4],
    ["热点雷达", "全球热点", 3],
    ["营销增长", "商机发现", 5],
    ["经营管理", "客户管理", 5],
    ["产品工坊", "协作消息", 4],
  ]) {
    await group(page, title).click();
    await expect(heading(page)).toHaveText(currentPage);
    await expect(page.locator(".opc-top-title")).toHaveText(currentPage);
    await expect(page.locator(".opc-top")).not.toContainText(title);
    await expect(page).toHaveTitle(currentPage + " · 创擎 OPC OS");
    await expect(nav(page).locator(".opc-nav-children[data-open=true] a")).toHaveCount(count);
  }

  await navigate(page, "/workbench/product?tab=5");
  await expect(page).toHaveURL(new RegExp("/workbench/team/messages$"));
  await expect(group(page, "产品工坊")).toHaveAttribute("aria-expanded", "true");
  await expect(nav(page).locator(".opc-nav-children[data-open=true] a")).toHaveText(["协作消息", "团队画布", "员工管理", "技能管理"]);
  await expect(page.getByRole("region", { name: "产品工坊内容" })).toBeVisible();

  await navigate(page, "/workbench/team/org");
  await expect(page).toHaveURL(/\/workbench\/team\/agents\/all$/);
  await expect(heading(page)).toHaveText("员工管理");
  await navigate(page, "/workbench/team/issues");
  await expect(page).toHaveURL(/\/workbench\/overview\?tab=1$/);
  await expect(heading(page)).toHaveText("今日任务");
  const firstTask = page.locator(".opc-task-list a").first();
  await expect(firstTask).toHaveAttribute("href", /\/workbench\/team\/issues\//);
  await firstTask.click();
  await expect(page.getByRole("button", { name: "执行记录", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "执行记录", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("任务执行记录")).toBeVisible();
  await page.keyboard.press("Escape");

  for (const width of [1440, 1024, 800, 681, 680, 480, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await checkViewport(page);
  }
  const phone = await setup({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  await navigate(phone, "/workbench/growth");
  await expect(beam(phone)).toHaveCSS("animation-name", "none");
  await expect.poll(() => particles(phone).evaluate(canvas => canvas.width)).toBeGreaterThan(300);
  const staticFrame = await particles(phone).evaluate(canvas => canvas.toDataURL());
  await expect(sidebar(phone)).toHaveCount(0);
  await phone.getByRole("button", { name: "打开导航" }).click();
  await expect(group(phone, "营销增长")).toHaveAttribute("aria-expanded", "true");
  await group(phone, "经营管理").click();
  await expect(phone).toHaveURL(/\/workbench\/growth$/);
  await expect(link(phone, "订单管理")).toBeVisible();
  await expect(group(phone, "营销增长")).toHaveAttribute("aria-expanded", "false");
  await expect(group(phone, "产品工坊")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await shot(phone, "workbench-mobile-navigation");
  await link(phone, "订单管理").click();
  await expect(phone).toHaveURL(/\/workbench\/business\?tab=1$/);
  await expect(heading(phone)).toHaveText("订单管理");
  await expect(phone.locator(".opc-top-title")).toHaveText("订单管理");
  await expect(phone.locator(".opc-top")).not.toContainText("经营管理");
  await expect(sidebar(phone)).toHaveCount(0);
  await checkViewport(phone);
  assert.equal(await particles(phone).evaluate(canvas => canvas.toDataURL()), staticFrame);
  assert.equal(await phone.locator(".opc-main").evaluate(node => node.getAnimations().length), 0);
  assert.deepEqual(errors, []);
  console.log("PASS workbench accordion, sliding selection, deep links, browser history, theme persistence, mobile drawer, eight viewport widths, rising particles and reduced motion.");
} finally {
  await browser.close();
}
