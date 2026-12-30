// Render the current WebView content at multiple CSS viewport sizes without
// changing the user's display resolution or depending on monitor orientation.
export async function checkLayout(browser, page) {
  const preview = !!process.env.RUSTCLOCK_PORTRAIT;
  const results = await browser.execute(
    async (name, preview) => {
      const frame = document.createElement("iframe");
      frame.style.cssText = "position:fixed;inset:0;border:0;pointer-events:none;opacity:0";
      document.body.append(frame);
      try {
        const doc = frame.contentDocument;
        doc.documentElement.lang = document.documentElement.lang;
        const sheet = doc.createElement("style");
        sheet.textContent =
          Array.from(document.styleSheets, (s) =>
            Array.from(s.cssRules, (rule) => rule.cssText).join("\n")
          ).join("\n") + "\n* { transition:none !important; animation:none !important }";
        doc.head.append(sheet);
        doc.body.append(document.getElementById("root").cloneNode(true));
        const selects = document.querySelectorAll("select");
        doc.querySelectorAll("select").forEach((el, i) => {
          el.value = selects[i].value;
        });
        const stage = doc.querySelector(".clock-stage");
        stage.classList.add("expanded");
        // Use the expanded geometry without stealing keyboard focus from the app.
        stage.querySelector(".face")?.style.setProperty("transform", "none");
        doc.body.getBoundingClientRect();
        await doc.fonts.ready;
        doc.querySelector(".feedback")?.remove();
        // Stress the paused layout with a long break, a full task line and
        // the maximum supported duration. Keep the real app untouched.
        if (name.startsWith("paused-stress")) {
          const dial = doc.querySelector(".pomodoro");
          dial.querySelector("strong").textContent =
            doc.documentElement.lang === "es" ? "Descanso largo · En pausa" : "Long break · Paused";
          const timer = dial.querySelector("[role=timer]");
          timer.textContent = "180:00";
          const task = doc.createElement("small");
          task.className = "task";
          task.textContent = "A".repeat(80);
          timer.after(task);
        }
        const failures = [];
        for (const [width, height] of [
          [800, 600],
          [1080, 1920],
          [720, 1280],
          [540, 960],
          [390, 844],
          [360, 640],
          [320, 460],
          [430, 500],
          [580, 460],
          [640, 460],
          [320, 540],
        ]) {
          frame.width = width;
          frame.height = height;
          frame.getBoundingClientRect();
          // Recalculate size containers before sampling descendants.
          doc.querySelector(".clock-container")?.getBoundingClientRect();
          const fail = (text) => failures.push(name + " " + width + "×" + height + " " + text);
          if (doc.documentElement.scrollWidth > width || doc.documentElement.scrollHeight > height)
            fail("page overflow");
          const rect = (el) => el.getBoundingClientRect();
          const nav = rect(doc.querySelector("nav"));
          for (const el of doc.querySelectorAll(
            "nav, nav button, .close-button button, .panel:not([hidden]), .clock-container .clock-widget__dot, .pomodoro, .alerts"
          )) {
            const r = rect(el);
            if (r.left < -1 || r.top < -1 || r.right > width + 1 || r.bottom > height + 1) {
              fail(el.className + " outside viewport");
              break;
            }
            if (
              !el.closest("nav") &&
              r.bottom > nav.top + 1 &&
              r.top < nav.bottom &&
              r.right > nav.left &&
              r.left < nav.right
            ) {
              fail(el.className + " overlaps navigation " + JSON.stringify([r, nav, rect(stage)]));
              break;
            }
          }
          const dial = doc.querySelector(".pomodoro");
          if (dial) {
            const bounds = rect(dial);
            const cx = bounds.left + bounds.width / 2;
            const cy = bounds.top + bounds.height / 2;
            for (const control of dial.querySelectorAll("button, strong, small, [role=timer]")) {
              const box = rect(control);
              const dx = Math.max(cx - box.left, box.right - cx);
              const dy = Math.max(cy - box.top, box.bottom - cy);
              // The inner edge of the progress stroke is at radius 46.8.
              if (Math.hypot(dx, dy) > bounds.width * 0.468)
                fail(control.innerText + " crosses the dial");
            }
          }
          for (const card of doc.querySelectorAll(".face-card")) {
            const face = rect(card.querySelector(".clock-widget"));
            const title = rect(card.querySelector(".face-caption"));
            if (
              width === 800 &&
              height === 600 &&
              title.bottom > rect(doc.querySelector(".sticky")).top + 1
            )
              fail("Face name behind the footer");
            if (
              face.width < 110 ||
              Math.abs(face.width - face.height) > 1 ||
              face.bottom > title.top + 1
            )
              fail("Incorrect face preview geometry");
          }
          const panel = doc.querySelector(".panel:not([hidden])");
          if (panel) {
            panel.scrollTop = panel.scrollHeight;
            const fields = panel.querySelectorAll("button:not(.sticky button), input, select");
            const last = fields[fields.length - 1];
            const bottom =
              panel.querySelector(".sticky")?.getBoundingClientRect().top ?? rect(panel).bottom;
            if (last && rect(last).bottom > bottom + 1) fail("last control covered");
            panel.scrollTop = 0;
          }
          for (const el of doc.querySelectorAll(
            ".panel:not([hidden]), .alerts, button, .row, .tools"
          )) {
            if (el.scrollWidth > el.clientWidth + 1) {
              fail(
                (el.className || el.tagName) + " overflow by " + (el.scrollWidth - el.clientWidth)
              );
              break;
            }
          }
        }
        // Enable the actual styles for one portrait resize after measuring
        // settled geometry. Keep the surrounding test window untouched.
        if (name === "settings") {
          sheet.sheet.deleteRule(sheet.sheet.cssRules.length - 1);
          const panel = doc.querySelector(".panel:not([hidden])");
          const before = panel.getBoundingClientRect();
          frame.width = 540;
          frame.height = 960;
          frame.getBoundingClientRect();
          const transitions = panel.getAnimations().map((a) => a.transitionProperty);
          const animated = frame.contentWindow.matchMedia(
            "(prefers-reduced-motion: no-preference)"
          ).matches;
          if (["width", "height"].some((property) => transitions.includes(property) !== animated))
            failures.push("Incorrect panel resize transitions: " + transitions.join(", "));
          await Promise.allSettled(panel.getAnimations().map((a) => a.finished));
          if (panel.clientWidth <= before.width || panel.clientHeight <= before.height)
            failures.push("Panel did not expand after portrait resize");
          frame.width = 320;
          frame.height = 540;
          frame.getBoundingClientRect();
          panel.getBoundingClientRect();
          await Promise.allSettled(panel.getAnimations().map((a) => a.finished));
        }
        if (preview) {
          frame.id = "portrait-check";
          frame.style.cssText =
            "position:fixed;inset:0;margin:auto;border:0;z-index:100;background:#18202a;box-shadow:0 0 0 2000px #080c12";
        }
        return failures;
      } finally {
        if (!frame.id) frame.remove();
      }
    },
    page,
    preview
  );
  if (preview) {
    try {
      await browser.saveScreenshot("src-tauri/target/portrait-" + page + ".png");
    } finally {
      await browser.execute(() => document.getElementById("portrait-check")?.remove());
    }
  }
  return results;
}
