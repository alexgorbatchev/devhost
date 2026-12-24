import { app, entries, groups, intro, matches, size, title } from "./entries.js";
import { previews } from "./previews.js";

const byId = (id) => document.getElementById(id);
const group = byId("group");
const search = byId("search");
const motion = byId("motion");
const cards = new Map();

document.title = title + " · " + app.name;
document.querySelector("h1").textContent = title;
// Set the sample request apart from the sentence around it.
for (const part of intro.split(/(“[^”]*”)/)) {
  const isQuote = part.startsWith("“");
  byId("intro").append(isQuote ? Object.assign(document.createElement("em"), { textContent: part }) : part);
}
byId("entries").style.setProperty("--ratio", size.width / size.height);
byId("app").href = app.href;
byId("app").querySelector("span").textContent = app.name;

const player = previews((enabled) => {
  motion.querySelector("use").setAttribute("href", enabled ? "#pause" : "#play");
  motion.querySelector("span").textContent = enabled ? "Pause all" : "Play all";
  motion.onclick = () => player.all(!enabled);
});
const onScreen = new IntersectionObserver((changes) => {
  for (const change of changes) player.visible(change.target, change.isIntersecting);
});
document.addEventListener("visibilitychange", () => player.hide(document.hidden));

function reference(card, { code, name }) {
  const anchor = card.querySelector(".code");
  anchor.querySelector("strong").textContent = code;
  anchor.querySelector("span").textContent = groups[code[0]];
  anchor.href = "#" + code;
  anchor.setAttribute("aria-label", "Link to " + code + " " + name);
  const copy = card.querySelector(".copy");
  const manual = card.querySelector(".manual");
  copy.setAttribute("aria-label", "Copy name and link for " + name);
  let timer;
  function show(label, icon, done) {
    copy.classList.toggle("done", done);
    copy.querySelector("span").textContent = label;
    copy.querySelector("use").setAttribute("href", icon);
  }
  copy.onclick = async () => {
    const text = code + " " + name + " " + anchor.href;
    try {
      await navigator.clipboard.writeText(text);
      show("Copied", "#tick", true);
      byId("notice").textContent = "Copied " + code + " " + name;
      clearTimeout(timer);
      timer = setTimeout(() => show("Copy", "#link", false), 2000);
    } catch {
      // Clipboard access needs HTTPS and permission. Offer the text instead.
      manual.value = text;
      manual.hidden = false;
      manual.focus();
      manual.select();
      manual.onblur = () => {
        manual.hidden = true;
      };
    }
  };
}

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
for (const entry of entries) {
  const { code, name, description, adjustments, note, clip } = entry;
  const card = byId("card").content.firstElementChild.cloneNode(true);
  card.id = code;
  const heading = card.querySelector("h2");
  heading.textContent = name;
  heading.id = "title-" + code;
  card.setAttribute("aria-labelledby", heading.id);
  card.querySelector("p").textContent = description;
  for (const [term, meaning] of adjustments) {
    const row = document.createElement("div");
    row.append(document.createElement("dt"), document.createElement("dd"));
    row.firstChild.textContent = term;
    row.lastChild.textContent = meaning;
    card.querySelector("dl").append(row);
  }
  card.querySelector(".note").hidden = !note;
  card.querySelector(".note").textContent = note ?? "";
  reference(card, entry);
  const image = card.querySelector("img");
  if (clip) {
    image.remove();
    card.querySelector("video").poster = "media/" + code + ".webp";
    card.querySelector(".toggle").hidden = false;
    motion.hidden = false;
    player.add(card, "media/" + code + ".webm", name, !reduced.matches);
    onScreen.observe(card);
  } else {
    image.src = "media/" + code + ".webp";
    image.alt = name;
    card.querySelector(".toggle").remove();
  }
  byId("entries").append(card);
  cards.set(entry, card);
}
player.all(!reduced.matches);
reduced.addEventListener("change", () => player.all(!reduced.matches));

function filter(code = "", query = "") {
  group.value = code;
  search.value = query;
  for (const button of byId("groups").children) {
    button.setAttribute("aria-pressed", String(button.value === code));
  }
  let count = 0;
  for (const [entry, card] of cards) {
    card.hidden = !matches(entry, query, code);
    if (!card.hidden) count++;
  }
  const filtered = query.trim() || code;
  byId("results").textContent = !count
    ? "No entries match this search."
    : filtered
      ? count + (count === 1 ? " entry" : " entries")
      : "";
  byId("clear").hidden = count > 0;
}

function change(code, query) {
  // Keep a filtered list from scrolling back to the last linked entry.
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  const main = document.querySelector("main");
  if (main.getBoundingClientRect().top < 0) main.scrollIntoView();
  filter(code, query);
}

// Tabs on a wide window, a menu on a narrow one.
for (const [code, name] of Object.entries({ "": "All " + entries.length, ...groups })) {
  group.add(new Option(name, code));
  const button = document.createElement("button");
  button.value = code;
  button.textContent = name;
  button.onclick = () => change(code, search.value);
  byId("groups").append(button);
}
search.oninput = () => change(group.value, search.value);
group.onchange = () => change(group.value, search.value);
byId("clear").onclick = () => {
  change("", "");
  search.focus();
};

function followLink() {
  const code = location.hash.slice(1).toUpperCase();
  const entry = entries.find((candidate) => candidate.code === code);
  if (!entry) return;
  if (cards.get(entry).hidden) filter();
  // A lower-case link needs the exact code for :target to match.
  if (location.hash === "#" + code) cards.get(entry).scrollIntoView();
  else location.replace("#" + code);
}
filter();
followLink();
window.addEventListener("hashchange", followLink);
