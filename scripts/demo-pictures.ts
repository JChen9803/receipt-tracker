/** Draws the demo's receipt pictures and saves them to server/demo-pictures/, where the app serves them from.
 * Run with `npm run demo:pictures` after changing PICTURED in server/demo.ts, and commit the JPEGs. */
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DEMO_PICTURE_DIR, PICTURED, pictureFile, picturedReceipt } from "../server/demo.ts";
import { renderReceiptImage } from "./receiptPicture.ts";

await mkdir(DEMO_PICTURE_DIR, { recursive: true });
for (const old of await readdir(DEMO_PICTURE_DIR)) {
  if (/^demo-\d+\.jpg$/.test(old)) await unlink(join(DEMO_PICTURE_DIR, old));
}
for (const [i, p] of PICTURED.entries()) {
  const file = pictureFile(i + 1);
  await writeFile(join(DEMO_PICTURE_DIR, file), await renderReceiptImage(picturedReceipt(i + 1, "2026-01-01"), p.time));
  console.log(`${file}  ${p.store}`);
}
