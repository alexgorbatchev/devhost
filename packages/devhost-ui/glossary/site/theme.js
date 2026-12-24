// A classic script in the head, so a saved choice applies before the first paint.
{
  const key = "glossary-theme";
  const root = document.documentElement;

  function apply(saved) {
    const theme = saved === "light" || saved === "dark" ? saved : "system";
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
    for (const name of ["light", "dark"]) {
      document.getElementById(name + "-bar").media =
        theme === "system" ? "(prefers-color-scheme: " + name + ")" : theme === name ? "all" : "not all";
    }
    const select = document.getElementById("theme");
    if (select) select.value = theme;
  }

  function read() {
    // Browsers that block site data throw here. The choice then lasts until the page closes.
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  let current = read();
  apply(current);
  document.addEventListener("DOMContentLoaded", () => {
    apply(current);
    document.getElementById("theme").onchange = (event) => {
      current = event.target.value;
      apply(current);
      try {
        if (current === "system") localStorage.removeItem(key);
        else localStorage.setItem(key, current);
      } catch {
        /* see read() */
      }
    };
  });
  addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) apply((current = read()));
  });
}
