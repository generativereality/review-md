/**
 * `.pdf` destinations: render the HTML, then print it with a headless Chrome.
 *
 * This exists because `review-md doc.md Doc.pdf` used to exit 0, print `✓ Doc.pdf (251 KB)` and
 * write an **HTML document with a .pdf name**. It went out as a mail attachment to a client who
 * could not open it. The ✓ was true about the bytes and false about the file. So: a `.pdf` path
 * gets a real PDF or nothing, and the result is checked by its magic bytes, not by Chrome's exit
 * status (which is 0 on some failures and noisy on Windows successes).
 *
 * The print stylesheet in `theme.ts` already does the layout work; this only drives the browser.
 * Chrome writes into a private temp dir first and the file is copied to the destination only
 * after it has been verified, so a failure never leaves a broken file at the path the caller asked
 * for.
 */

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { chromiumPath, systemChromiumCandidates } from "./mermaid.ts";

/** Destination extensions the CLI will write. Anything else is refused before rendering. */
export const OUTPUT_EXTENSIONS = [".html", ".htm", ".pdf"] as const;

export function isPdfPath(file: string): boolean {
  return path.extname(file).toLowerCase() === ".pdf";
}

/** Whether these bytes are a PDF — the `%PDF-` header every PDF starts with. */
export function isPdf(bytes: Uint8Array): boolean {
  return Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-";
}

/**
 * Page count of a PDF Chrome wrote. Chrome (Skia) writes page objects uncompressed, so counting
 * `/Type /Page` (not `/Pages`) is exact for its output — the same count `references/print-length.md`
 * has always used.
 */
export function pdfPageCount(bytes: Uint8Array): number {
  return (Buffer.from(bytes).toString("latin1").match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
}

/**
 * The Chrome to print with: `REVIEW_MD_CHROMIUM`, then the browsers people have installed, then
 * Playwright's cached Chromium. Installed browsers come first here (unlike the diagram path)
 * because `--print-to-pdf` is a stock Chrome command-line feature, not a Playwright one.
 */
export function findChrome(): string | null {
  const override = process.env.REVIEW_MD_CHROMIUM;
  if (override) return existsSync(override) ? override : null;
  for (const candidate of systemChromiumCandidates()) {
    if (existsSync(candidate)) return candidate;
  }
  const cached = chromiumPath();
  return cached && existsSync(cached) ? cached : null;
}

const NO_CHROME =
  "no Chrome found to print the PDF with. Install Google Chrome (or Chromium / Edge), or point " +
  "REVIEW_MD_CHROMIUM at one. Nothing was written. To get the HTML instead, give a .html destination.";

/**
 * Prints `html` to `destination` as a PDF and returns its size and page count.
 * Throws — with nothing written at `destination` — when there is no Chrome or the result is not
 * a PDF.
 */
export function writePdf(
  html: string,
  destination: string,
  chrome: string | null = findChrome(),
): { bytes: number; pages: number } {
  if (!chrome) throw new Error(NO_CHROME);

  const work = mkdtempSync(path.join(os.tmpdir(), "review-md-pdf-"));
  try {
    const htmlPath = path.join(work, "doc.html");
    const pdfPath = path.join(work, "doc.pdf");
    writeFileSync(htmlPath, html);

    const result = spawnSync(
      chrome,
      [
        "--headless",
        "--disable-gpu",
        "--no-pdf-header-footer",
        "--no-first-run",
        "--no-default-browser-check",
        // A private profile: the user's running Chrome holds a lock on the default one.
        `--user-data-dir=${path.join(work, "profile")}`,
        `--print-to-pdf=${pdfPath}`,
        pathToFileURL(htmlPath).href,
      ],
      { encoding: "utf8", timeout: 120_000 },
    );

    const bytes = existsSync(pdfPath) ? readFileSync(pdfPath) : null;
    if (!bytes || !isPdf(bytes)) {
      const why = result.error?.message ?? result.stderr?.trim().split("\n").slice(-3).join(" | ");
      throw new Error(
        `Chrome did not produce a PDF (${chrome})${why ? `: ${why}` : ""}. Nothing was written to ${destination}.`,
      );
    }

    copyFileSync(pdfPath, destination);
    return { bytes: bytes.length, pages: pdfPageCount(bytes) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
