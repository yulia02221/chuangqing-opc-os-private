import assert from "node:assert/strict";
import { readFile, mkdtemp, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const out = process.argv[2] ? path.resolve(process.argv[2]) : await mkdtemp(path.join(os.tmpdir(), "opc-studio-"));
await mkdir(out, { recursive: true });
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const options = executablePath ? { executablePath } : process.platform === "win32" ? { channel: "msedge" } : {};
const browser = await chromium.launch(options);
try {
  for (const [name, width, height] of [["desktop", 1440, 960], ["mobile", 390, 844]]) {
    const context = await browser.newContext({ viewport: { width, height }, locale: "zh-CN", acceptDownloads: true });
    const page = await context.newPage();
    const errors = [];
    const network = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (request.url().startsWith("http")) network.push(request.url());
    });
    await page.goto(new URL("./index.html", import.meta.url).href);
    assert.equal(await page.locator("img").evaluate((image) => image.naturalWidth), 1300);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(out, name + ".png"), fullPage: true });
    const submit = page.getByRole("button", { name: "生成意向草稿" });
    await submit.click();
    assert.equal(await page.locator("#result").isVisible(), false);
    await page.getByLabel("怎么称呼你").fill("    ");
    await page.getByLabel("拍摄地点").fill("演示地点");
    await page.getByLabel("意向日期").fill("2099-05-20");
    await page.getByLabel("意向时段").selectOption("下午");
    await submit.click();
    assert.equal(await page.getByLabel("怎么称呼你").evaluate((input) => input.validity.customError), true);
    await page.getByLabel("怎么称呼你").fill("演示同学");
    await page.getByLabel("意向日期").fill("2000-01-01");
    await submit.click();
    assert.equal(await page.getByLabel("意向日期").evaluate((input) => input.validity.rangeUnderflow), true);
    await page.getByLabel("意向日期").fill("2099-05-20");
    await page.getByRole("radio", { name: /好友合影/ }).check();
    await page.getByLabel("其他想法").fill("在图书馆前合影 <b>仅为文字</b>");
    await submit.click();
    await page.getByRole("heading", { name: "你的拍摄意向" }).waitFor();
    assert.match(await page.locator("#details").innerText(), /159 元/);
    assert.equal(await page.locator("#details b").count(), 0);
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出文本草稿" }).click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), "校园照相室-拍摄意向-2099-05-20.txt");
    assert.match(await readFile(await download.path(), "utf8"), /演示同学[\s\S]*好友合影[\s\S]*159 元/);
    await page.getByRole("button", { name: "继续修改" }).click();
    assert.equal(await page.getByLabel("拍摄地点").inputValue(), "演示地点");
    await page.getByRole("radio", { name: /个人写真/ }).check();
    await submit.click();
    assert.match(await page.locator("#details").innerText(), /99 元/);
    await page.reload();
    assert.equal(await page.locator("#result").isVisible(), false);
    assert.equal(await page.getByLabel("怎么称呼你").inputValue(), "");
    assert.deepEqual(network, []);
    assert.deepEqual(errors, []);
    console.log(name + " " + width + "×" + height + ": layout, validation, edit, download, reload, offline checks passed");
    await context.close();
  }
} finally {
  await browser.close();
}
console.log("Screenshots: " + out);
