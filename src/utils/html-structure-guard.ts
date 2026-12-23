/**
 * Structural limits for HTML that is converted to PDF/DOCX.
 *
 * html-to-pdfmake and @turbodocx/html-to-docx (through htmlparser2 and
 * domutils) walk the document recursively. Deeply nested input runs for many
 * seconds before overflowing the call stack, and very wide input uses hundreds
 * of megabytes. This guard measures nesting depth and element count with one
 * linear scan and refuses such input before it reaches the converters.
 *
 * Like an HTML parser, it ignores end tags that match no open element (so
 * stray end tags cannot hide nesting), closes everything above a matching
 * element, honors "/>" only inside SVG and MathML, and does not count void
 * elements or elements whose end tag is often omitted (so ordinary lists and
 * tables without end tags are not penalized).
 */

import { MAX_HTML_ELEMENTS, MAX_HTML_NESTING_DEPTH } from "./limits.js";

const NON_NESTING_ELEMENTS = new Set([
  // Void elements
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
  "source", "track", "wbr",
  // Elements whose end tag may be omitted
  "p", "li", "dt", "dd", "tr", "td", "th", "thead", "tbody", "tfoot",
  "option", "optgroup", "rt", "rp", "colgroup", "caption",
  // Document wrappers
  "html", "head", "body",
]);

// Their content is text, not markup, up to the matching end tag.
const RAW_TEXT_ELEMENTS = new Set(["script", "style", "textarea", "title"]);

const TAG_RE = /<!--[\s\S]*?(?:-->|$)|<(\/?)([A-Za-z][^\t\n\f\r />]*)[^>]*>/g;

export function assertHtmlStructureWithinLimits(html: string): void {
  const open: string[] = [];
  let elements = 0;

  TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG_RE.exec(html)) !== null) {
    const name = match[2]?.toLowerCase();
    if (!name) {
      continue; // comment
    }

    if (match[1] === "/") {
      const index = open.lastIndexOf(name);
      if (index !== -1) {
        open.length = index;
      }
      continue;
    }

    elements++;
    if (elements > MAX_HTML_ELEMENTS) {
      throw new Error(
        `HTML has too many elements for PDF/DOCX conversion (more than ${MAX_HTML_ELEMENTS.toLocaleString("en-US")}). Split the content into smaller documents.`
      );
    }

    if (RAW_TEXT_ELEMENTS.has(name)) {
      const end = new RegExp(`</${name}[\\t\\n\\f\\r />]`, "ig");
      end.lastIndex = TAG_RE.lastIndex;
      const found = end.exec(html);
      TAG_RE.lastIndex = found ? found.index : html.length;
      continue;
    }

    // "/>" closes an element only in SVG and MathML. In HTML, <div/> still
    // opens a div, so honoring the slash there would let nesting go uncounted.
    const selfClosing =
      match[0].endsWith("/>") &&
      (name === "svg" || name === "math" || open.includes("svg") || open.includes("math"));
    if (NON_NESTING_ELEMENTS.has(name) || selfClosing) {
      continue;
    }

    open.push(name);
    if (open.length > MAX_HTML_NESTING_DEPTH) {
      throw new Error(
        `HTML is nested too deeply for PDF/DOCX conversion (more than ${MAX_HTML_NESTING_DEPTH} levels).`
      );
    }
  }
}
