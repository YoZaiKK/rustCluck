import { changeView } from "../motion";
import { useLanguage } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import type { Send } from "../desktop";

export function Backup({ send, restored }: { send: Send; restored: () => void }) {
  const { t } = useLanguage();
  const [file, select] = useState<File>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  async function run(action: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await action();
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  async function download() {
    const { backup } = await invoke<{ backup: string }>("dispatch", { action: { type: "export" } });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([backup], { type: "application/json" }));
    link.download = "rustclock-" + new Date().toISOString().slice(0, 10) + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  return (
    <>
      <h2>{t("Copia de seguridad")}</h2>
      <p>
        {t(
          "Guarda preferencias, alarmas, tareas, sesiones, temporizadores e historial en un archivo JSON local."
        )}
      </p>
      <button disabled={busy} onClick={() => run(download)}>
        {t("Descargar copia")}
      </button>
      <article>
        <label>
          {t("Restaurar desde archivo")}
          <input
            type="file"
            accept=".json"
            disabled={busy}
            onChange={(e) => {
              const picked = e.target.files?.[0];
              changeView(() => select(picked));
              e.target.value = "";
            }}
          />
        </label>
        {file && (
          <>
            <p>
              {t("¿Reemplazar todos los datos y borradores con")} {file.name}
              {t("? Guarda una copia antes de continuar.")}
            </p>
            <div className="row">
              <button disabled={busy} onClick={() => changeView(() => select(undefined))}>
                {t("Cancelar")}
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    if (await send({ type: "restore", content: await file.text() })) restored();
                  })
                }
              >
                {t("Confirmar reemplazo")}
              </button>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </article>
    </>
  );
}
