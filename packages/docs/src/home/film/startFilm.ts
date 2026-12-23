import { readRequiredElement } from "../readRequiredElement";

// Covers the film's poster with one play button. The player's own controls, which sit on top of the poster's text on
// a phone, appear once the film plays; without JavaScript they are there from the start.
export function startFilm(root: HTMLElement): void {
  const video = readRequiredElement(root, "video", HTMLVideoElement);
  const play = readRequiredElement(root, "[data-film-play]", HTMLButtonElement);
  video.controls = false;
  play.hidden = false;
  play.addEventListener("click", () => {
    video.controls = true;
    play.hidden = true;
    video.focus();
    // A film that cannot load or start leaves the visitor with the player's own controls and error.
    video.play().catch(() => undefined);
  });
}
