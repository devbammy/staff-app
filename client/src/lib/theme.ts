// Light/dark theme: follows the system unless the user picks one.
export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'startech.theme';

const systemPrefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

export const getThemeChoice = (): ThemeChoice => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
};

export const applyTheme = (choice: ThemeChoice = getThemeChoice()) => {
  const dark = choice === 'dark' || (choice === 'system' && systemPrefersDark());
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
};

export const setThemeChoice = (choice: ThemeChoice) => {
  try {
    if (choice === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Storage unavailable (private mode): the choice lasts for this page only
  }
  applyTheme(choice);
};

/** Call once at startup; keeps following the system while choice is 'system'. */
export const initTheme = () => {
  applyTheme();
  window
    .matchMedia('(prefers-color-scheme: dark)')
    .addEventListener(
      'change',
      () => getThemeChoice() === 'system' && applyTheme('system'),
    );
};
