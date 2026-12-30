import { useState } from "react";
import type { Schedule, Send, Snapshot } from "../../desktop";
import { useLanguage } from "../../i18n";
import { ClockFace } from "./clock.component";
import { activeFace, builtinFaces } from "./designs";
import "./library.css";

export function FaceLibrary({
  state,
  next,
  send,
  applied,
  cancel,
}: {
  state: Snapshot & { receivedAt: number };
  next?: Schedule;
  send: Send;
  applied: () => void;
  cancel: () => void;
}) {
  const { t } = useLanguage();
  const faces = builtinFaces;
  const current = activeFace(state.settings, faces);
  const [selected, select] = useState(current.id);
  const [saving, setSaving] = useState(false);
  const [sample] = useState(() => {
    const now = new Date();
    now.setHours(10, 8, 36, 0);
    return now;
  });

  return (
    <>
      <h2>{t("Esferas del reloj")}</h2>
      <div className="face-library" role="radiogroup" aria-label={t("Esferas del reloj")}>
        {faces.map((face) => {
          const name = face.origin === "builtin" ? t(face.name) : face.name;
          return (
            <div key={face.id} className="face-card">
              <input
                type="radio"
                name="face"
                value={face.id}
                aria-label={name}
                aria-current={face.id === current.id}
                checked={selected === face.id}
                disabled={saving}
                onChange={() => select(face.id)}
              />
              <div className="face-preview" aria-hidden="true">
                <ClockFace
                  design={face}
                  now={sample}
                  settings={state.settings}
                  next={next}
                  state={state}
                />
              </div>
              <div className="face-caption">
                <b>{name}</b>
                {face.id === current.id && <small>{t("En uso")}</small>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="row sticky">
        <button disabled={saving} onClick={cancel}>
          {t("Cancelar")}
        </button>
        <button
          className="accent"
          disabled={saving || selected === current.id}
          onClick={async () => {
            setSaving(true);
            const ok = await send({
              type: "settings",
              settings: { ...state.settings, faceId: selected },
            });
            setSaving(false);
            if (ok) applied();
          }}
        >
          {t("Aplicar esfera")}
        </button>
      </div>
    </>
  );
}
