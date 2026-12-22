import { remote } from "webdriverio";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { accessSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const tauriDriver = resolve(
  process.env.TAURI_DRIVER ?? "src-tauri/target/driver/bin/tauri-driver.exe"
);
const edgeDriver = resolve(
  process.env.EDGE_DRIVER ?? "src-tauri/target/driver/edge/msedgedriver.exe"
);
accessSync(tauriDriver);
accessSync(edgeDriver);
const driver = spawn(tauriDriver, ["--native-driver", edgeDriver], {
  windowsHide: true,
  stdio: "inherit",
});
let browser;
try {
  await delay(1000);
  assert.equal(driver.exitCode, null, "Tauri driver exited");
  browser = await remote({
    hostname: "127.0.0.1",
    port: 4444,
    path: "/",
    logLevel: "error",
    connectionRetryCount: 0,
    connectionRetryTimeout: 30000,
    capabilities: {
      "tauri:options": { application: resolve("src-tauri/target/debug/rustclock.exe") },
    },
  });
  const find = (selector) => browser.$(selector);
  const click = async (name) => {
    const button = await find("button=" + name);
    await button.waitForDisplayed({ timeout: 4500 });
    await button.click();
  };
  await (await find("time")).waitForExist({ timeout: 6000 });
  await (await find("nav")).waitForExist({ timeout: 6000 });
  await browser.keys("Tab");
  await browser.waitUntil(
    () =>
      browser.execute(
        () =>
          document.activeElement?.getAttribute("aria-label") === "Cerrar reloj" &&
          getComputedStyle(document.querySelector(".close-button")).opacity === "1"
      ),
    { timeout: 3500 }
  );
  await click("Pomodoro");
  await click("Detener");
  await click("Iniciar");
  const timer = await find(".pomodoro [role=timer]");
  const initial = await timer.getText();
  await click("Reloj");
  await delay(2100);
  await click("Pomodoro");
  assert.notEqual(await (await find(".pomodoro [role=timer]")).getText(), initial);
  await click("Pausar");
  await click("Continuar");
  await click("Detener");
  await click("Alarmas");
  await click("+ Nueva alarma");
  const name = "Prueba " + Date.now();
  await (await find("form input[maxlength]")).setValue(name);
  await click("Guardar alarma");
  const label = await find("strong=" + name);
  await label.waitForExist();
  const row = await label.parentElement();
  const entry = await row.parentElement();
  await (await entry.$("button=Eliminar")).click();
  await (await entry.$("button=Confirmar eliminación")).click();
  await (await find("strong=" + name)).waitForExist({ reverse: true });
  await click("Ajustes");
  await (await find("form input[type=range]")).waitForExist();
  await click("Reloj");
  assert.equal(
    await browser.execute(() =>
      performance.getEntriesByType("resource").some((e) => e.name.includes("googleapis.com"))
    ),
    false
  );
  console.log("Desktop smoke test passed");
} catch (error) {
  if (browser)
    console.error(await browser.execute(() => document.body.innerText).catch(() => null));
  throw error;
} finally {
  try {
    await browser?.deleteSession();
  } finally {
    driver.kill();
  }
}
