/**
 * Nesting-depth and element-count limits for HTML converted to PDF/DOCX.
 * Deep input overflowed the converters' call stacks after 10-30 s of CPU, and
 * wide input used hundreds of MB (htmlparser2/domutils advisories).
 */

import { describe, test, expect, beforeAll, afterAll } from "@jest/globals";
import { promises as fs, realpathSync } from "fs";
import os from "os";
import path from "path";
import { assertHtmlStructureWithinLimits } from "../utils/html-structure-guard.js";
import { MAX_HTML_ELEMENTS, MAX_HTML_NESTING_DEPTH } from "../utils/limits.js";
import { handleWriteTool } from "../tools/write-tools.js";
import { getAllowedDirectories, setAllowedDirectories } from "../utils/lib.js";

const nested = (tag: string, depth: number) =>
  `<${tag}>`.repeat(depth) + "x" + `</${tag}>`.repeat(depth);

describe("assertHtmlStructureWithinLimits", () => {
  test("accepts ordinary documents", () => {
    const html =
      "<!DOCTYPE html><html><head><title>T</title><style>p > b { color: red }</style></head>" +
      "<body><h1>Title</h1><p>Text <b>bold</b><br><img src=\"data:,\"></p>" +
      "<table><tr><td>a<td>b<tr><td>c<td>d</table><ul><li>one<li>two</ul>" +
      "<!-- <div><div><div> --></body></html>";
    expect(() => assertHtmlStructureWithinLimits(html)).not.toThrow();
  });

  test("accepts nesting up to the limit and refuses one level more", () => {
    expect(() => assertHtmlStructureWithinLimits(nested("div", MAX_HTML_NESTING_DEPTH))).not.toThrow();
    expect(() => assertHtmlStructureWithinLimits(nested("div", MAX_HTML_NESTING_DEPTH + 1))).toThrow(
      /nested too deeply/
    );
  });

  test("does not count elements whose end tag is omitted", () => {
    const list = "<ul>" + "<li>item".repeat(5_000) + "</ul>";
    const table = "<table>" + "<tr><td>a<td>b".repeat(2_000) + "</table>";
    expect(() => assertHtmlStructureWithinLimits(list)).not.toThrow();
    expect(() => assertHtmlStructureWithinLimits(table)).not.toThrow();
  });

  test("stray end tags cannot hide nesting", () => {
    const html = "<div></span>".repeat(MAX_HTML_NESTING_DEPTH + 1);
    expect(() => assertHtmlStructureWithinLimits(html)).toThrow(/nested too deeply/);
  });

  test("<div/> still opens a div in HTML", () => {
    const html = "<div/>".repeat(MAX_HTML_NESTING_DEPTH + 1);
    expect(() => assertHtmlStructureWithinLimits(html)).toThrow(/nested too deeply/);
  });

  test("self-closing elements inside SVG are not counted as nesting", () => {
    const svg = "<svg>" + '<path d="M0 0"/>'.repeat(1_000) + "</svg>";
    expect(() => assertHtmlStructureWithinLimits(svg)).not.toThrow();
  });

  test("markup inside script, style and comments is ignored", () => {
    const inner = "<div>".repeat(MAX_HTML_NESTING_DEPTH + 1);
    expect(() => assertHtmlStructureWithinLimits(`<script>${inner}</script><p>ok</p>`)).not.toThrow();
    expect(() => assertHtmlStructureWithinLimits(`<style>${inner}</style>`)).not.toThrow();
    expect(() => assertHtmlStructureWithinLimits(`<!--${inner}-->`)).not.toThrow();
  });

  test("refuses more elements than the limit", () => {
    const html = "<span>a</span>".repeat(MAX_HTML_ELEMENTS + 1);
    expect(() => assertHtmlStructureWithinLimits(html)).toThrow(/too many elements/);
    expect(() => assertHtmlStructureWithinLimits("<span>a</span>".repeat(MAX_HTML_ELEMENTS))).not.toThrow();
  });
});

describe("write_file refuses oversized HTML structure for PDF and DOCX", () => {
  const originalDirs = getAllowedDirectories();
  let dir: string;

  beforeAll(async () => {
    dir = realpathSync.native(await fs.mkdtemp(path.join(os.tmpdir(), "vulcan-html-guard-")));
    setAllowedDirectories([dir]);
  });

  afterAll(async () => {
    setAllowedDirectories(originalDirs);
    await fs.rm(dir, { recursive: true, force: true });
  });

  test.each(["deep.pdf", "deep.docx"])("%s fails fast with a clear message", async (name) => {
    const started = Date.now();
    await expect(
      handleWriteTool("write_file", { path: path.join(dir, name), content: nested("div", 20_000) })
    ).rejects.toThrow(/nested too deeply/);
    expect(Date.now() - started).toBeLessThan(2_000);
    await expect(fs.access(path.join(dir, name))).rejects.toThrow();
  });
});
