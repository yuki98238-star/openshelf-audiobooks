// Only six-digit sRGB colors are accepted from settings or portable backups.
export const themes = {
  obsidian: { name: 'Obsidian Dark', seed: '#5799ff', surface: '#1e3050' },
  light: { name: 'Crisp Light', seed: '#2361cf', surface: '#d8e0ee' },
  sepia: { name: 'Warm Sepia', seed: '#974832', surface: '#dfd3c2' },
};
export const swatches = [
  ['Ocean', '#387bf5'],
  ['Iris', '#9964f7'],
  ['Orchid', '#d85eb2'],
  ['Coral', '#ed6562'],
  ['Copper', '#db7934'],
  ['Lagoon', '#159990'],
];
export function defaultAppearance() {
  return {
    accents: {},
    textSize: 'standard',
    sansTitles: false,
    highContrast: false,
    quietBackgrounds: false,
    reduceMotion: false,
  };
}
export function parseColor(value) {
  const hex = String(value).trim().replace(/^#/, '');
  return /^[a-f0-9]{6}$/i.test(hex) ? '#' + hex.toLowerCase() : null;
}
function rgb(hex) {
  return hex
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16));
}
export function mix(a, b, amount) {
  const end = rgb(b);
  return (
    '#' +
    rgb(a)
      .map((start, i) =>
        Math.round(start + amount * (end[i] - start))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
function luminance(hex) {
  const [r, g, b] = rgb(hex).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
export function contrast(a, b) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function readable(seed, on, target) {
  if (contrast(seed, on) >= target) return seed;
  const limit = luminance(on) > 0.179 ? '#000000' : '#ffffff';
  let low = 0,
    high = 1;
  for (let i = 0; i < 12; i++) {
    const center = (low + high) / 2;
    if (contrast(mix(seed, limit, center), on) >= target) high = center;
    else low = center;
  }
  return mix(seed, limit, high);
}
// Preserve the chosen hue. Adapt text, controls and focus rings independently.
export function accentTokens(theme, appearance) {
  const { seed, surface } = themes[theme];
  const chosen = parseColor(appearance.accents[theme]);
  if (!chosen && !appearance.highContrast) return {};
  const base = chosen || seed;
  const text = readable(base, surface, appearance.highContrast ? 7 : 4.8);
  const button = readable(base, '#ffffff', appearance.highContrast ? 7.1 : 5.2);
  const indicator = readable(base, surface, appearance.highContrast ? 5 : 3.2);
  return {
    accent: text,
    blue: indicator,
    button,
    'button-end': mix(button, '#000000', 0.16),
    tint: text + '12',
    ring: text,
    'hero-accent': readable(base, '#223456', 7),
    'accent-wash': indicator + '22',
  };
}
