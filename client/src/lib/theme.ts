// Light/dark theme: light unless the user picks dark or "Match device".
export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'startech.theme';
export const DEFAULT_THEME: ThemeChoice = 'light';

// Browser bar colour on phones (matches --paper)
const BAR_COLOUR = { light: '#F3F4F8', dark: '#0F1426' };

const systemPrefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

export const getThemeChoice = (): ThemeChoice => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' || v === 'system' ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
};

export const applyTheme = (choice: ThemeChoice = getThemeChoice()) => {
  const dark = choice === 'dark' || (choice === 'system' && systemPrefersDark());
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', BAR_COLOUR[dark ? 'dark' : 'light']);
};

export const setThemeChoice = (choice: ThemeChoice) => {
  try {
    if (choice === DEFAULT_THEME) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Storage unavailable (private mode): the choice lasts for this page only
  }
  applyTheme(choice);
};

/** Call once at startup; follows the device only while the choice is 'system'. */
export const initTheme = () => {
  applyTheme();
  window
    .matchMedia('(prefers-color-scheme: dark)')
    .addEventListener(
      'change',
      () => getThemeChoice() === 'system' && applyTheme('system'),
    );
};
