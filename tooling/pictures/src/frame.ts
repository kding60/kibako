// A finished picture: the window with round corners, a hairline and a soft shadow, on nothing at all, so it
// sits on GitHub's light and dark pages alike.
import sharp from "sharp";

const WIDTH = 1660;
const SIDE = 28;
const TOP = 16;
const BOTTOM = 44;

const LIGHT = { dots: "#cbc3b6", line: "#32261f", shadow: "#5f482e", depth: 0.2 };
const DARK = { dots: "#534c45", line: "#e5ddce", shadow: "#030101", depth: 0.4 };

const svg = (width: number, height: number, body: string) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`);

/** `points` is how wide the window was in the app's own pixels. */
export async function frame(png: Buffer, points: number, dark: boolean, file: string): Promise<void> {
  const look = dark ? DARK : LIGHT;
  const w = WIDTH - 2 * SIDE;
  const { data, info } = await sharp(png).resize({ width: w }).png().toBuffer({ resolveWithObject: true });
  const h = info.height;
  const unit = w / points;
  const r = 11 * unit;
  // macOS draws its window buttons over a gap the capture leaves empty: plain dots stand in for them.
  const dots = [0, 1, 2]
    .map(
      (i) => `<circle cx="${(20 + i * 20) * unit}" cy="${20 * unit}" r="${6 * unit}" fill="${look.dots}"/>`,
    )
    .join("");
  const window = await sharp(data)
    .composite([
      { input: svg(w, h, dots) },
      { input: svg(w, h, `<rect width="${w}" height="${h}" rx="${r}"/>`), blend: "dest-in" },
    ])
    .png()
    .toBuffer();

  const height = h + TOP + BOTTOM;
  const shadow = (down: number, blur: number, opacity: number) =>
    `<rect x="${SIDE}" y="${TOP + down}" width="${w}" height="${h}" rx="${r}" fill="${look.shadow}" fill-opacity="${opacity}" filter="blur(${blur}px)"/>`;
  const behind =
    shadow(BOTTOM * 0.28, BOTTOM * 0.31, look.depth) +
    shadow(TOP * 0.25, TOP * 0.2, 0.1) +
    `<rect x="${SIDE - 2}" y="${TOP - 2}" width="${w + 4}" height="${h + 4}" rx="${r + 2}" fill="${look.line}" fill-opacity="0.2"/>`;
  await sharp(svg(WIDTH, height, behind))
    .composite([
      // Nothing shows through the window's own corners but the shadow, so the hairline stays a line.
      { input: window, left: SIDE, top: TOP },
    ])
    .webp({ quality: 85, alphaQuality: 95, smartSubsample: true, effort: 6 })
    .toFile(file);
}
