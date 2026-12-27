import rpgShop from "../../examples/rpg_shop.econ?raw";
import idleTycoon from "../../examples/idle_tycoon.econ?raw";
import gachaPity from "../../examples/gacha_pity.econ?raw";

export const presets = [
  { id: "rpg_shop", name: "RPG Shop", detail: "Intentional failure · 49.2% gold bankruptcy", file: "rpg_shop.econ", source: rpgShop },
  { id: "idle_tycoon", name: "Idle Tycoon", detail: "Balanced progression · all assertions pass", file: "idle_tycoon.econ", source: idleTycoon },
  { id: "gacha_pity", name: "Gacha Pity", detail: "Guaranteed pity · all assertions pass", file: "gacha_pity.econ", source: gachaPity },
] as const;
export type PresetId = typeof presets[number]["id"];
export type SelectedPreset = PresetId | "custom";

export function presetFor(source: string): SelectedPreset {
  return presets.find(preset => preset.source === source)?.id ?? "custom";
}
