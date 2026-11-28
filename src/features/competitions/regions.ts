// Region families published in the translations of EA's Clubs frontend.
// Numbered variants keep EA's suffix; unknown families keep their original code.
const regionNames: Record<string, string> = {
  EUS: 'Costa este de Estados Unidos', WUS: 'Costa oeste de Estados Unidos', WEU: 'Europa occidental',
  EEU: 'Europa oriental', NEU: 'Norte de Europa', SEU: 'Sur de Europa', BIS: 'Islas británicas',
  SAM: 'Sudamérica', CAM: 'Centroamérica', ASA: 'Asia', AUS: 'Australia y Nueva Zelanda',
};
export function formatEaRegion(code: string, translate: (key: string) => string): string {
  const match = /^([A-Z]{3})([0-9]*)$/.exec(code);
  const key = match?.[1] ? regionNames[match[1]] : undefined;
  if (!key) return code;
  return `${translate(key)}${match?.[2] ? ` ${match[2]}` : ''} (${code})`;
}
