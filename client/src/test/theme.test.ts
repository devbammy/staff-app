import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, getThemeChoice, setThemeChoice } from '@/lib/theme';

/** Light is the default, even on a device set to dark. */
const deviceDark = (dark: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: dark, addEventListener: vi.fn() })),
  );

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('theme', () => {
  it('is light by default, whatever the device prefers', () => {
    deviceDark(true);
    expect(getThemeChoice()).toBe('light');
    applyTheme();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('remembers dark and "match device"', () => {
    deviceDark(true);
    setThemeChoice('dark');
    expect(getThemeChoice()).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    setThemeChoice('system');
    expect(getThemeChoice()).toBe('system');
    expect(document.documentElement.dataset.theme).toBe('dark');
    setThemeChoice('light');
    expect(localStorage.getItem('startech.theme')).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
