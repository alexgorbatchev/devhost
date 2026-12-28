import { page } from "@alexgorbatchev/bun-browser-test/browser";

export interface IPagePoint {
  x: number;
  y: number;
}

/** The colors the browser painted at viewport points, as `r,g,b`. Covers paint that computed styles do not expose. */
export async function readRenderedColors(points: readonly IPagePoint[]): Promise<string[]> {
  const base64 = await page.screenshot({ save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("Reading rendered colors requires a 2D canvas.");
  context.drawImage(image, 0, 0);
  const scale = image.naturalWidth / document.documentElement.clientWidth;
  return points.map(({ x, y }) =>
    Array.from(context.getImageData(Math.floor(x * scale), Math.floor(y * scale), 1, 1).data.slice(0, 3)).join(","),
  );
}
