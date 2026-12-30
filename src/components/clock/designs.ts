import type { FacePalette, Settings } from "../../desktop";

export type FaceDesign = {
  version: 1;
  id: string;
  name: string;
  origin: "builtin" | "user";
  dial: "rings" | "cardinal" | "segments" | "arcs";
  font: "rounded" | "system" | "mono";
  background: string;
  palette: FacePalette;
};

export const builtinFaces: readonly FaceDesign[] = [
  {
    version: 1,
    id: "classic",
    name: "Clásico",
    origin: "builtin",
    dial: "rings",
    font: "rounded",
    background: "#000000",
    palette: { accent: "#2fa46a", ink: "#ffffff", secondColor: "#fb2c36" },
  },
  {
    version: 1,
    id: "quiet",
    name: "Calma",
    origin: "builtin",
    dial: "cardinal",
    font: "system",
    background: "#211c17",
    palette: { accent: "#e3b878", ink: "#fff1d5", secondColor: "#f9ae75" },
  },
  {
    version: 1,
    id: "terminal",
    name: "Terminal",
    origin: "builtin",
    dial: "segments",
    font: "mono",
    background: "#021512",
    palette: { accent: "#42ecac", ink: "#acffdf", secondColor: "#f1ff86" },
  },
  {
    version: 1,
    id: "orbit",
    name: "Órbita",
    origin: "builtin",
    dial: "arcs",
    font: "rounded",
    background: "#100e28",
    palette: { accent: "#64dfff", ink: "#efeaff", secondColor: "#b089ff" },
  },
];

export function activeFace(settings: Settings, faces = builtinFaces) {
  return faces.find((face) => face.id === settings.faceId) ?? builtinFaces[0];
}

// Classic keeps the original color fields so existing clocks survive upgrades.
export function facePalette(settings: Settings, face: FaceDesign): FacePalette {
  if (face.id === "classic") {
    const { accent, ink, secondColor } = settings;
    return { accent, ink, secondColor };
  }
  return settings.facePalettes[face.id] ?? face.palette;
}

export function changePalette(settings: Settings, palette: FacePalette): Partial<Settings> {
  const { id } = activeFace(settings);
  return id === "classic"
    ? palette
    : {
        facePalettes: { ...settings.facePalettes, [id]: palette },
      };
}
