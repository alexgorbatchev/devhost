import { startAnnotations } from "./annotate/startAnnotations";
import { startCookieJars } from "./cookies/startCookieJars";
import { startFilm } from "./film/startFilm";
import { startInstall } from "./install/startInstall";
import { startJuggle } from "./juggle/startJuggle";
import { readRequiredElement } from "./readRequiredElement";
import { startStackPlayground } from "./stack/startStackPlayground";
import { startThemeSelect } from "./theme/startThemeSelect";

export function startHomePage(page: Document): void {
  startThemeSelect(readRequiredElement(page, "[data-theme-select]", HTMLSelectElement));
  startJuggle(readRequiredElement(page, "[data-juggle]", HTMLElement));
  startStackPlayground(readRequiredElement(page, "[data-stack]", HTMLElement));
  startAnnotations(readRequiredElement(page, "[data-annotations]", HTMLElement));
  startCookieJars(readRequiredElement(page, "[data-cookies]", HTMLElement));
  startFilm(readRequiredElement(page, "[data-film]", HTMLElement));
  startInstall(readRequiredElement(page, "[data-install]", HTMLElement));
}
