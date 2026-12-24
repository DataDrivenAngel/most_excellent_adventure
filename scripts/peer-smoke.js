import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/usr/bin/chromium",
  args: [
    "--no-sandbox",
    "--enable-unsafe-swiftshader",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
  ],
});
const errors = [];
async function tab(name) {
  const page = await browser.newPage({
    viewport: { width: 640, height: 420 },
    deviceScaleFactor: 0.25,
  });
  page.on("pageerror", (e) => {
    errors.push(e);
    console.error(name, e);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.error(name, m.text());
  });
  page.setDefaultTimeout(45000);
  await page.goto("http://127.0.0.1:4173/");
  await page.locator("#voyage").dispatchEvent("click");
  await page.fill("#sailor", name);
  if (process.env.SIGNAL_URL)
    await page.locator("#service").evaluate((el, v) => {
      el.value = v;
    }, process.env.SIGNAL_URL);
  return page;
}
try {
  const host = await tab("Host");
  await host.click("#hostVoyage");
  await host.waitForSelector("#aboard");
  const code = await host.textContent("#room");
  console.log("room ready");
  await host.click("#sail");
  const guest = await tab("Guest");
  await guest.fill("#code", code);
  await guest.click("#joinVoyage");
  await guest.click("#board");
  await host.waitForFunction(() => document.querySelector("#roster").children.length === 2);
  console.log("2 aboard");
  await guest.waitForFunction(() => document.querySelector("#voyage").textContent === "Crew (2)");
  await guest.waitForTimeout(500);
  await guest.keyboard.press("e");
  await host.waitForFunction(() =>
    document.querySelector("#roster").textContent.includes("Guest · pilot"),
  );
  console.log("guest flying");
  await guest.keyboard.down("w");
  await host.waitForFunction(() => document.querySelector("#status").textContent !== "Moored");
  await guest.keyboard.up("w");
  await guest.waitForTimeout(500);
  await guest.keyboard.press("e");
  await host.waitForFunction(
    () => !document.querySelector("#roster").textContent.includes("pilot"),
  );
  await host.keyboard.press("e");
  await guest.waitForFunction(() =>
    document.querySelector("#roster").textContent.includes("Host · pilot"),
  );
  console.log("helm transferred");
  const profile = () => guest.evaluate(() => JSON.parse(localStorage.getItem("skylark:profile")));
  const saved = await profile();
  assert.match(saved.id, /^[a-f0-9]{32}$/);
  await guest.reload();
  assert.equal(await guest.inputValue("#sailor"), "Guest");
  assert.deepEqual(await profile(), saved);
  await guest.locator("#voyage").dispatchEvent("click");
  if (process.env.SIGNAL_URL)
    await guest.locator("#service").evaluate((el, v) => {
      el.value = v;
    }, process.env.SIGNAL_URL);
  await guest.fill("#code", code);
  await guest.click("#joinVoyage");
  await guest.waitForFunction(() => document.querySelector("#voyage").textContent === "Crew (2)");
  assert.equal(await host.locator("#roster li").count(), 2);
  console.log("rejoined");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
