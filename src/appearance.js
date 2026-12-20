// Only six-digit sRGB colors are accepted from settings or portable backups.
export const themes = {
  obsidian: {
    name: 'Obsidian Dark',
    seed: '#5799ff',
    surface: '#1e3050',
    background: '#070a10',
    panels: '#101725',
    sidebar: '#0b101a',
    text: '#f5f7ff',
    secondary: '#b2bed3',
  },
  light: {
    name: 'Crisp Light',
    seed: '#2361cf',
    surface: '#d8e0ee',
    background: '#f6f8fc',
    panels: '#ffffff',
    sidebar: '#edf1f8',
    text: '#132238',
    secondary: '#415571',
  },
  sepia: {
    name: 'Warm Sepia',
    seed: '#974832',
    surface: '#dfd3c2',
    background: '#f2e9d9',
    panels: '#f9f1e4',
    sidebar: '#e9decd',
    text: '#302723',
    secondary: '#574940',
  },
};
export const colorLabels = {
  background: 'Main background',
  panels: 'Panels and dialogs',
  sidebar: 'Sidebar',
  player: 'Player bar',
  text: 'Primary text',
  secondary: 'Secondary text',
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
    colors: {},
    textSize: 'standard',
    sansTitles: false,
    highContrast: false,
    quietBackgrounds: false,
    reduceMotion: false,
  };
}
export function parseColor(value) {
  if (typeof value !== 'string') return null;
  const hex = String(value).trim().replace(/^#/, '');
  return /^[a-f0-9]{6}$/i.test(hex) ? '#' + hex.toLowerCase() : null;
}

export function colorValue(theme, appearance, role) {
  if (role === 'accent') return parseColor(appearance.accents?.[theme]) || themes[theme].seed;
  return (
    parseColor(appearance.colors?.[theme]?.[role]) ||
    themes[theme][role === 'player' ? 'panels' : role]
  );
}

export function colorPatch(theme, appearance, role, value) {
  const map = { ...(role === 'accent' ? appearance.accents : appearance.colors) };
  const target = role === 'accent' ? map : { ...map[theme] };
  const key = role === 'accent' ? theme : role;
  if (value) target[key] = value;
  else delete target[key];
  if (role === 'accent') return { accents: map };
  if (Object.keys(target).length) map[theme] = target;
  else delete map[theme];
  return { colors: map };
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

// Each area can be light or dark independently. Keep the user's choices intact
// in storage and only adapt the displayed shade on surfaces that need it.
export function surfaceColors(theme, appearance, role) {
  const get = (key) => colorValue(theme, appearance, key);
  const target = appearance.highContrast ? 7 : 4.5;
  const requested = get(role);
  const dark = luminance(requested) <= 0.179;
  const limit = dark ? '#ffffff' : '#000000';
  // Mid-tones can fall short of 7:1 even with solid white or black text.
  const bg = readable(requested, limit, target);
  // Keep the default gradients when only text is edited. Check against
  // the least contrasting end of the gradient for each built-in theme.
  const customBackground = parseColor(appearance.colors?.[theme]?.[role]);
  const backdrop = customBackground || role === 'sidebar' ? bg : themes[theme].surface;
  const foreground = (seed, preferred) =>
    contrast(seed, backdrop) >= target
      ? seed
      : readable(seed, backdrop, Math.max(preferred, target));
  const ink = foreground(get('text'), 7);
  const muted =
    appearance.highContrast && !appearance.colors?.[theme]?.secondary
      ? ink
      : foreground(get('secondary'), 5.5);
  const accent = foreground(get('accent'), 5.2);
  const danger = foreground(dark ? '#ffb5be' : '#a3213b', 5);
  // Don't let a translucent hover or selection wash erase the contrast.
  const wash = (color, alpha) => {
    const under = mix(backdrop, color, alpha / 255);
    return [ink, muted, accent].every((text) => contrast(text, under) >= target)
      ? color + alpha.toString(16).padStart(2, '0')
      : 'transparent';
  };
  return {
    bg,
    ink,
    muted,
    dim: muted,
    accent,
    danger,
    ring: accent,
    blue: readable(get('accent'), backdrop, appearance.highContrast ? 5 : 3.2),
    thumb: ink,
    tint: wash(accent, 22),
    glass: wash(ink, 13),
    line: mix(bg, ink, appearance.highContrast ? 0.55 : 0.24),
    track: mix(bg, ink, appearance.highContrast ? 0.62 : 0.38),
    scheme: dark ? 'dark' : 'light',
  };
}
