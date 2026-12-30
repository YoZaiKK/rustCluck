import { checkLayout } from "./layout.mjs";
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
      "tauri:options": {
        application: resolve(
          process.env.CARGO_TARGET_DIR ?? "src-tauri/target",
          "debug/rustclock.exe"
        ),
      },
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
  // Emulate viewport and accessibility changes in this WebView only.
  async function emulate(cmd, params) {
    const response = await fetch(
      `http://127.0.0.1:4444/session/${browser.sessionId}/ms/cdp/execute`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cmd: "Emulation." + cmd, params }),
      }
    );
    assert.ok(response.ok, await response.text());
    await browser.execute(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
  }
  if (process.env.RUSTCLOCK_REDUCED_MOTION) {
    await emulate("setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
  }
  const motion = await browser.execute(() => {
    const track = (window.__motion = { animations: [], transitions: [] });
    document.addEventListener("animationstart", (e) => {
      track.animations.push(e.animationName + " " + e.pseudoElement);
    });
    document.addEventListener("transitionrun", (e) => {
      track.transitions.push(e.propertyName);
    });
    return {
      enabled: matchMedia("(prefers-reduced-motion: no-preference)").matches,
      supported:
        !!document.startViewTransition &&
        CSS.supports("selector(:active-view-transition-type(screen))"),
    };
  });
  if (process.env.RUSTCLOCK_REDUCED_MOTION) {
    assert.equal(motion.enabled, false, "WebView2 did not enable reduced motion");
  }
  const issues = [];
  const measure = async (page) => issues.push(...(await checkLayout(browser, page)));
  const capture = async (screen) => {
    await measure(screen);
    if (process.env.RUSTCLOCK_SCREENSHOTS)
      await browser.saveScreenshot(resolve("src-tauri/target", "test-" + screen + ".png"));
  };
  await capture("clock");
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
  await browser.execute(() => document.activeViewTransition?.finished);
  await click("Detener");
  await click("Iniciar");
  const timer = await find(".pomodoro [role=timer]");
  await measure("pomodoro");
  const initial = await timer.getText();
  await click("Reloj");
  await delay(2100);
  await click("Pomodoro");
  assert.notEqual(await (await find(".pomodoro [role=timer]")).getText(), initial);
  await click("Pausar");
  await (await find("button=Reanudar")).waitForDisplayed();
  await capture("paused");
  await measure("paused-stress");
  await click("Reanudar");
  await click("Detener");
  await click("Alarmas");
  await click("+ Nueva alarma");
  await (await find("form input[maxlength]")).waitForDisplayed();
  await browser.execute(() => document.activeViewTransition?.finished);
  const name = "Prueba " + Date.now();
  await (await find("form input[maxlength]")).setValue(name);
  const sound = await find("select[name=sound]");
  assert.equal(await sound.getValue(), "digital");
  await sound.selectByVisibleText("Cascada");
  await capture("alarm");
  await click("Guardar alarma");
  const alarmEntry = async () => {
    const label = await find("strong=" + name);
    await label.waitForExist();
    const row = await label.parentElement();
    return row.parentElement();
  };
  const entry = await alarmEntry();
  await measure("alarms");
  await (await entry.$("button=Editar")).click();
  const savedSound = await find("select[name=sound]");
  await savedSound.waitForExist();
  assert.equal(await savedSound.getValue(), "cascade");
  await click("Cancelar");
  const saved = await alarmEntry();
  await (await saved.$("button=Eliminar")).click();
  await measure("delete");
  await (await saved.$("button=Confirmar eliminación")).click();
  await (await find("strong=" + name)).waitForExist({ reverse: true });
  await click("Más");
  await click("Esferas del reloj");
  await (await find(".face-library")).waitForDisplayed();
  await browser.execute(() => document.activeViewTransition?.finished);
  if (process.env.RUSTCLOCK_SCREENSHOTS)
    await (await find(".feedback")).waitForExist({ reverse: true });
  await capture("faces");
  const original = await (await find(".face-card input:checked")).getValue();
  const choice = original === "orbit" ? "quiet" : "orbit";
  async function applyFace(id) {
    const radio = await find(`.face-card input[value="${id}"]`);
    await radio.waitForExist();
    await radio.click();
    await click("Aplicar esfera");
    await (await find(`.clock-container [data-design="${id}"]`)).waitForDisplayed();
  }
  await applyFace(choice);
  await measure("applied");
  await click("Ajustes");
  await click("Esferas del reloj");
  await applyFace(original);
  await click("Más");
  await click("Estadísticas");
  await (await find("progress")).waitForDisplayed();
  await capture("stats");
  await click("Más");
  await click("Reloj mundial");
  await measure("world");
  const zone = await find("section select");
  await zone.selectByVisibleText("Asia/Tokyo");
  await (await find("strong=Asia/Tokyo")).waitForDisplayed();
  await measure("saved-zone");
  await click("Quitar");
  await (await find("strong=Asia/Tokyo")).waitForExist({ reverse: true });
  await click("Más");
  await click("Tareas");
  await (await find("input[name=label]")).waitForDisplayed();
  await measure("tasks");
  await click("Más");
  await measure("tools");
  await click("Copia de seguridad");
  await (await find("input[type=file]")).waitForDisplayed();
  await measure("backup");
  await click("Más");
  await click("Temporizadores");
  await measure("countdowns");
  await click("1 min");
  await click("Iniciar temporizador");
  await (await find("article [role=timer]")).waitForDisplayed();
  await click("Pausar");
  await measure("running-countdown");
  await click("Eliminar");
  await (await find("article [role=timer]")).waitForExist({ reverse: true });
  await click("Más");
  await click("Cronómetro");
  await click("Iniciar");
  await delay(300);
  await click("Vuelta");
  await measure("stopwatch");
  await click("Pausar");
  await click("Reiniciar");
  await click("Ajustes");
  await (await find("form input[type=range]")).waitForExist();
  await capture("settings");
  const language = await find("form select");
  try {
    await language.selectByVisibleText("English");
    await click("Guardar cambios");
    await (await find("button=Settings")).waitForDisplayed();
    await capture("english");
    await click("Pomodoro");
    await click("Start");
    await click("Pause");
    await (await find("button=Resume")).waitForDisplayed();
    await measure("paused-english");
    await measure("paused-stress-english");
    await click("Stop");
    await click("More");
    await click("Clock faces");
    await (await find(".face-library")).waitForDisplayed();
    await measure("faces-english");
  } finally {
    await click("Settings");
    const restoredLanguage = await find("form select");
    await restoredLanguage.waitForDisplayed();
    await restoredLanguage.selectByVisibleText("Español");
    if (await (await find("button=Save changes")).isExisting()) await click("Save changes");
  }
  await click("Reloj");
  assert.equal(
    await browser.execute(() =>
      performance.getEntriesByType("resource").some((e) => e.name.includes("googleapis.com"))
    ),
    false
  );
  // Cross the actual layout breakpoint so the React resize observer runs.
  await browser.execute(() => document.activeViewTransition?.finished);
  try {
    for (const [width, height] of [
      [800, 600],
      [540, 960],
    ]) {
      await emulate("setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await browser.execute(async () => {
        const stage = document.querySelector(".clock-stage");
        await Promise.allSettled(
          stage
            .getAnimations({ subtree: true })
            .filter((a) => a.effect.getTiming().iterations !== Infinity)
            .map((a) => a.finished)
        );
      });
    }
    assert.equal(
      await browser.execute(
        () =>
          document.querySelector(".close-button").offsetTop >=
          document.querySelector(".clock-container").offsetHeight
      ),
      true
    );
  } finally {
    await emulate("clearDeviceMetricsOverride", {});
  }
  const recorded = await browser.execute(() => window.__motion);
  if (motion.enabled) {
    assert.ok(recorded.animations.some((name) => name.startsWith("relocate ")));
    assert.ok(recorded.transitions.includes("transform"));
    assert.ok(recorded.transitions.includes("stroke-dasharray"));
  }
  if (motion.enabled && motion.supported) {
    assert.ok(recorded.animations.includes("appear ::view-transition-new(surface)"));
    assert.ok(recorded.animations.includes("crossfade ::view-transition-new(editor)"));
  }
  if (!motion.enabled) {
    assert.deepEqual(recorded.animations, []);
    assert.deepEqual(recorded.transitions, []);
  }
  assert.deepEqual(issues, []);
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
