import { readRequiredElement } from "../readRequiredElement";
import { isSignedIn, signIn } from "./cookieJars";
import type { CookieAddress, CookieApp, CookieJars } from "./types";

const addresses: readonly CookieAddress[] = ["ports", "hostnames"];
const apps: readonly CookieApp[] = ["shop", "admin"];

// Signs in to the same two apps on ports and on hostnames at once, to show which sessions survive.
export function startCookieJars(root: HTMLElement): void {
  let jars: CookieJars = {};
  const draw = (): void => {
    for (const address of addresses) {
      for (const app of apps) {
        const card = readRequiredElement(root, `[data-session="${address}-${app}"]`, HTMLElement);
        const wasSignedIn = card.hasAttribute("data-signed-in");
        const signedIn = isSignedIn(jars, address, app);
        card.toggleAttribute("data-signed-in", signedIn);
        if (signedIn) card.removeAttribute("data-lost");
        else if (wasSignedIn) card.toggleAttribute("data-lost", true);
        const isLost = card.hasAttribute("data-lost");
        readRequiredElement(card, "[data-session-state]", HTMLElement).textContent = signedIn
          ? "signed in"
          : isLost
            ? "signed out, cookie overwritten"
            : "signed out";
      }
    }
  };
  for (const app of apps) {
    readRequiredElement(root, `[data-sign-in="${app}"]`, HTMLButtonElement).addEventListener("click", () => {
      for (const address of addresses) jars = signIn(jars, address, app);
      draw();
    });
  }
}
