// Starlight's own key, so a theme chosen here also applies to the documentation and the other way around. Starlight
// stores an empty string for its Auto choice.
const storageKey = "starlight-theme";

export function startThemeSelect(select: HTMLSelectElement): void {
  const system = matchMedia("(prefers-color-scheme: light)");
  const apply = (): void => {
    const isLight = select.value === "light" || (select.value === "auto" && system.matches);
    document.documentElement.dataset.theme = isLight ? "light" : "dark";
  };
  select.value = readStoredTheme();
  apply();
  select.addEventListener("change", () => {
    storeTheme(select.value === "auto" ? "" : select.value);
    apply();
  });
  system.addEventListener("change", apply);
}

function readStoredTheme(): string {
  try {
    return localStorage.getItem(storageKey) || "auto";
  } catch {
    // Storage is blocked in some private windows; the choice then lasts until the page closes.
    return "auto";
  }
}

function storeTheme(theme: string): void {
  try {
    localStorage.setItem(storageKey, theme);
  } catch {
    // See readStoredTheme.
  }
}
