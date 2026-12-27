export const COLORS: { id: string; label: string; hex: string }[] = [
  { id: "biru", label: "Biru", hex: "#2f6bde" },
  { id: "hijau", label: "Hijau", hex: "#16875f" },
  { id: "kuning", label: "Kuning", hex: "#d99a00" },
  { id: "merah", label: "Merah muda", hex: "#d6457a" },
  { id: "ungu", label: "Ungu", hex: "#7a55c7" },
  { id: "abu", label: "Abu", hex: "#6b7688" },
];
export const COLOR_IDS = COLORS.map((c) => c.id);
export const colorHex = (id: string) => COLORS.find((c) => c.id === id)?.hex ?? COLORS[0].hex;
