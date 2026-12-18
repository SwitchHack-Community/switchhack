import { test } from "node:test";
import assert from "node:assert/strict";
import { checkIndexing } from "../scripts/lib/indexing.mjs";

const origin = "https://example.org";
const canonical = path => `<link rel="canonical" href="${origin}${path}">`;
const redirect = path => `<meta name="robots" content="noindex,follow"><meta http-equiv="refresh" content="0; url=${path}">${canonical(path.split("#")[0])}`;
const sitemap = `<loc>${origin}/</loc><loc>${origin}/intel/</loc>`;
function site() {
  return new Map([
    ["/", canonical("/") + '<a href="/intel/">Access</a>'],
    ["/intel/", canonical("/intel/") + '<section id="cards"></section>'],
    ["/intel.html", redirect("/intel/")],
    ["/physical/", redirect("/intel/#cards")],
  ]);
}

test("a section redirect canonicalizes to the document and stays out of the sitemap", () => {
  const docs = site();
  assert.deepEqual(checkIndexing(origin, docs, sitemap), []);
  docs.set("/physical/", redirect("/intel/#cards").replace('href="https://example.org/intel/"', 'href="https://example.org/intel/#cards"'));
  assert.match(checkIndexing(origin, docs, sitemap).join(), /canonical/);
});

test("catch missing pages, orphan pages, chains, broken anchors and duplicate sitemap URLs", () => {
  const docs = site();
  docs.set("/", canonical("/") + '<a href="/intel.html">Access</a>');
  docs.set("/physical/", redirect("/intel.html"));
  docs.set("/old/", redirect("/intel/#gone"));
  const errors = checkIndexing(origin, docs, sitemap + sitemap + `<loc>${origin}/missing/</loc>`).join();
  for (const reason of ["cannot be reached", "links to redirect", "Invalid redirect: /physical/", "#gone", "duplicate URL", "/missing/"])
    assert.ok(errors.includes(reason), reason);
});
