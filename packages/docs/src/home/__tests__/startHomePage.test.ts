import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";

import { readContrastRatio } from "../../../../../test-support/readContrastRatio";
import { createInstallCommand } from "../install/createInstallCommand";
import type { IHomePageFixture } from "./helpers";
import { createHomePageFixture } from "./helpers";

// A busy machine drives a real browser far more slowly than the runner's default of 5 seconds allows, and a test that
// times out closes the browser the later ones share.
setDefaultTimeout(30_000);

let home: IHomePageFixture;
let page: Page;
let errors: string[];

beforeAll(async () => {
  home = await createHomePageFixture();
}, 60_000);

afterAll(async () => {
  await home?.close();
});

beforeEach(async () => {
  page = await home.open();
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
});

afterEach(async () => {
  await page.close();
  expect(errors).toEqual([]);
});

async function startStack(): Promise<void> {
  await page.locator("#stack").scrollIntoViewIfNeeded();
  await page.getByRole("log", { name: "Stack output" }).getByText("https://admin-shop.localhost").waitFor();
}

describe("home page", () => {
  it("juggles ports until devhost starts, and again after it stops", async () => {
    const services = page.getByRole("list", { name: "Services", exact: true }).getByRole("listitem");
    const readNames = async (): Promise<string[]> => (await services.allTextContents()).map((text) => text.trim());
    const ports = [":3000", ":4000", ":5000", ":6006", ":8080"];
    await services.getByText(ports[0]).waitFor();
    expect(await readNames()).toEqual(ports);

    await page.locator("[data-juggle]").getByRole("button", { name: "devhost start" }).click();
    await services.getByText("https://shop.localhost").waitFor();
    expect(await readNames()).toEqual([
      "https://shop.localhost",
      "https://api-shop.localhost",
      "https://admin-shop.localhost",
      "https://storybook.localhost",
      "https://docs.localhost",
    ]);

    await page.locator("[data-juggle]").getByRole("button", { name: "devhost stop" }).click();
    await services.getByText(ports[0]).waitFor();
    expect(await readNames()).toEqual(ports);
  });

  it("covers the web app when the API crashes, leaves the admin app alone, and recovers on restart", async () => {
    await startStack();
    const shop = page.getByText("Debugging partners who never interrupt.");
    const inventory = page.getByRole("table", { name: "Duck inventory" });
    expect(await shop.isVisible()).toBe(true);

    await page.getByRole("button", { name: "Crash api" }).click();
    await page.getByText("api exited", { exact: true }).waitFor();
    expect(await shop.isVisible()).toBe(false);
    await page.getByRole("button", { name: /^admin / }).click();
    expect(await inventory.isVisible()).toBe(true);

    await page.getByRole("button", { name: /^web / }).click();
    await page.locator("[data-status-page]").getByRole("button", { name: "Restart api" }).click();
    await shop.waitFor();
    expect(await inventory.isVisible()).toBe(false);
  });

  it("applies a renamed host and refuses a broken one", async () => {
    await startStack();
    const address = page.locator("[data-stack-address]");
    const host = page.getByRole("textbox", { name: "Host of the web service" });
    await host.fill("ducks");
    await host.press("Enter");
    await page.getByRole("log", { name: "Stack output" }).getByText("configuration reloaded: devhost.toml").waitFor();
    expect(await address.textContent()).toBe("ducks.localhost");

    await page.getByRole("button", { name: "Make a typo" }).click();
    expect(await page.getByRole("alert").textContent()).toBe(
      "configuration reload rejected: services.web.host must be a valid hostname, received: my ducks",
    );
    expect(await address.textContent()).toBe("ducks.localhost");
    expect(await page.getByText("rejected", { exact: true }).isVisible()).toBe(true);

    await page.getByRole("button", { name: "Undo the typo" }).click();
    expect(await page.getByRole("alert").isVisible()).toBe(false);
    expect(await host.inputValue()).toBe("ducks");
  });

  it("offers to undo a typo the visitor made by hand", async () => {
    await startStack();
    await page.getByRole("textbox", { name: "Host of the api service" }).fill("not a host");
    await page.getByRole("alert").waitFor();
    await page.getByRole("button", { name: "Undo the typo" }).click();
    expect(await page.getByRole("textbox", { name: "Host of the api service" }).inputValue()).toBe("api-shop");
    expect(await page.getByRole("alert").isVisible()).toBe(false);
  });

  it("restyles a marked element to match another, and undoes it", async () => {
    const wonky = page.getByRole("button", { name: "pay LATER??" });
    const readBackground = (): Promise<string> =>
      wonky.evaluate((element) => getComputedStyle(element).backgroundColor);
    const original = await readBackground();
    await page.locator("#chat").getByRole("button", { name: "Select elements" }).click();
    await wonky.click();
    await page.getByRole("button", { name: "Pay now" }).click();
    const context = page.getByRole("list", { name: "Page context" }).getByRole("listitem");
    expect(await context.locator(".chat-element").allTextContents()).toEqual([
      'button "pay LATER??"',
      'button "Pay now"',
    ]);

    await page.getByRole("button", { name: "Make #1 match #2" }).click();
    await page.getByRole("button", { name: "Undo last edit" }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll("[data-marker]").length === 0);
    expect(await readBackground()).toBe(
      await page
        .getByRole("button", { name: "Pay now" })
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    );

    await page.getByRole("button", { name: "Undo last edit" }).click();
    expect(await readBackground()).toBe(original);
  });

  it("marks a link instead of following it while Alt is held, and from the keyboard while selecting", async () => {
    const docs = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Docs" });
    await docs.click({ modifiers: ["Alt"] });
    expect(await page.locator("[data-marker]").count()).toBe(1);

    await page.locator("[data-annotations]").getByRole("button", { name: "Select elements" }).click();
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "GitHub" }).press("Enter");
    expect(await page.locator("[data-marker]").count()).toBe(2);
    expect(page.url()).toBe(home.url);

    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    expect(await page.getByRole("region", { name: "Chat demo" }).isVisible()).toBe(false);
  });

  it("brings in the toolbar with the section that explains it, and keeps it once used", async () => {
    const toolbar = page.locator("[data-annotations] .toolbar");
    const select = toolbar.getByRole("button", { name: "Select elements" });
    expect(await toolbar.isVisible()).toBe(false);
    await page.locator("#chat").scrollIntoViewIfNeeded();
    await select.waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await select.waitFor({ state: "hidden" });

    await page.locator("#chat").getByRole("button", { name: "Select elements" }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await toolbar.getByRole("button", { name: "Stop selecting" }).click();
    expect(await select.isVisible()).toBe(true);
  });

  it("keeps a marked element clear of the chat panel on a phone", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#chat").getByRole("button", { name: "Select elements" }).click();
    await page.getByRole("button", { name: "Pay now" }).click();
    await page.getByRole("region", { name: "Chat demo" }).waitFor();
    const [target, panel] = await Promise.all(
      [page.getByRole("button", { name: "Pay now", exact: true }), page.locator("[data-chat-panel]")].map((locator) =>
        locator.boundingBox(),
      ),
    );
    expect((target?.y ?? 0) + (target?.height ?? 0)).toBeLessThan(panel?.y ?? 0);
  });

  it("starts the film from one button and then shows the player's controls", async () => {
    await page.route(/promo\.mp4$/, (route) => route.abort());
    const film = page.locator("[data-film] video");
    const readControls = (): Promise<boolean> => film.evaluate((video: HTMLVideoElement) => video.controls);
    const play = page.getByRole("button", { name: "Play the film" });
    expect(await readControls()).toBe(false);
    await play.click();
    expect(await readControls()).toBe(true);
    expect(await play.isVisible()).toBe(false);
  });

  it("shows that a second sign-in on localhost ends the first session, and on hostnames does not", async () => {
    await page.getByRole("button", { name: "Sign in to shop" }).click();
    await page.getByRole("button", { name: "Sign in to admin" }).click();
    const states = await page.locator("[data-session-state]").allTextContents();
    expect(states).toEqual(["signed out, cookie overwritten", "signed in", "signed in", "signed in"]);
  });

  it("shows the commands of the chosen platform", async () => {
    await page.getByText("Linux ARM64", { exact: true }).click();
    const commands = page.locator("[data-install-command]:visible");
    expect(await commands.count()).toBe(1);
    expect(await commands.getAttribute("data-install-command")).toBe("linux-arm64");
    expect((await commands.textContent())?.trim()).toBe(createInstallCommand("linux-arm64"));
  });

  it("keeps the theme choice where the documentation reads it", async () => {
    const readTheme = (): Promise<string | undefined> => page.evaluate(() => document.documentElement.dataset.theme);
    await page.getByRole("combobox", { name: "Theme" }).selectOption("dark");
    expect(await page.evaluate(() => localStorage.getItem("starlight-theme"))).toBe("dark");
    await page.reload();
    expect(await readTheme()).toBe("dark");

    await page.getByRole("combobox", { name: "Theme" }).selectOption("auto");
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
    expect(await readTheme()).toBe("light");
  });

  it.each(["dark", "light"])("keeps small text readable in the %s theme", async (theme) => {
    await page.getByRole("combobox", { name: "Theme" }).selectOption(theme);
    await startStack();
    await page.getByRole("button", { name: "Crash api" }).click();
    await page.getByRole("button", { name: "Crash admin" }).click();
    await page.locator("#chat").getByRole("button", { name: "Select elements" }).click();
    const texts = page.locator(
      [
        ".hero-pitch p",
        ".button",
        ".section-lead p",
        ".manifest :is(i, b, .manifest-heading, input)",
        ".pane-note",
        ".terminal-line span",
        ".service-phase",
        ".service-host",
        ".service-action",
        ".status-page p",
        ".point-pitch p",
        ".session-state",
        ".features p",
        ".install-pitch p",
        ".command pre",
        ".command button",
        ".home-footer a",
        ".toolbar button",
        ".chat-hint",
      ]
        .map((selector) => `${selector}:visible`)
        .join(", "),
    );
    const ratios = await Promise.all(
      (await texts.all()).map(async (text) => ({
        text: (await text.textContent())?.trim(),
        ratio: await text.evaluate(readContrastRatio, {}),
      })),
    );
    expect(ratios.length).toBeGreaterThan(60);
    expect(ratios.filter(({ ratio }) => ratio < 4.5)).toEqual([]);
  });

  it.each([320, 390, 768, 1024])("fits a %i pixel wide screen without scrolling sideways", async (width) => {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
});
