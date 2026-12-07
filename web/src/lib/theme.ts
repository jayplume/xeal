export type Theme = 'dark' | 'light';

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem('xeal.theme', t);
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new CustomEvent('xeal:theme', { detail: t }));
}
