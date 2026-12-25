"""
tests/test_docs.py  -  the docs as readable text (js/markdown.js)
=================================================================
    python3 build.py && python3 tests/test_docs.py

Opens every doc: no Markdown signs left over, no words lost, every link goes somewhere, nothing sticks
out sideways. Then the links, the place where you were reading, and small pieces of Markdown.
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bench import Bench, browser, check  # noqa: E402

LOOK = r"""name => {
  const doc = document.getElementById("doc"), plain = doc.cloneNode(true), source = LIVEPY.docs[name];
  plain.querySelectorAll("pre, code").forEach(e => e.remove());
  const text = plain.textContent, signs = [...text.matchAll(/\*\*|\]\(|`|^\s*(#{1,6} |\||> )|\u0000/gm)].map(m => text.slice(Math.max(0, m.index - 20), m.index + 20));
  const words = s => s.match(/[\p{L}\p{N}]+/gu) ?? [], shown = {};
  const spaced = doc.cloneNode(true);
  spaced.querySelectorAll("td, th, li, p").forEach(e => { e.prepend(" "); e.append(" "); });
  for (const w of words(spaced.textContent)) shown[w] = (shown[w] ?? 0) + 1;
  const lost = words(source.replace(/\]\([^)\s]+\)/g, "]").replace(/```\w+/g, "").replace(/^\s*\d+\. /gm, "")).filter(w => !(shown[w]-- > 0));
  const links = [...doc.querySelectorAll("a")].filter(a => a.dataset.doc === undefined ? !/^https?:/.test(a.getAttribute("href")) : a.dataset.doc && !LIVEPY.docs[a.dataset.doc]);
  const code = document.getElementById("code");
  return { signs, lost, links: links.map(a => a.textContent), wide: code.scrollWidth - code.clientWidth, count: doc.children.length };
}"""


def main():
    with Bench() as bench, sync_playwright() as pw:
        b, page = browser(pw, 1440, 790)
        page.goto(bench.url)
        page.wait_for_function("document.getElementById('state').textContent.includes('Press Play')", timeout=30000)
        page.click("#tab-files")
        print("Every doc")
        for name in page.evaluate("Object.keys(LIVEPY.docs)"):
            page.click(f"[data-doc='{name}']")
            r = page.evaluate(LOOK, name)
            bad = {k: r[k][:4] for k in ("signs", "lost", "links") if r[k]}
            check(not bad and r["wide"] <= 0 and r["count"] > 0, f"{name}: {r['count']} blocks" + (f" {bad} {r['wide']}" if bad or r["wide"] > 0 else ""))
            if len(sys.argv) > 1:
                page.screenshot(path=f"{sys.argv[1]}/doc-{name}.png")

        print("Links and reading")
        page.click("#docList [data-doc='livecode.md']")
        page.click("#doc a[data-doc='functions.md'][data-part='rhythm']")
        page.wait_for_timeout(200)
        top = page.evaluate("document.getElementById('doc-rhythm').getBoundingClientRect().top - document.getElementById('code').getBoundingClientRect().top")
        check(page.inner_text("#tab-doc") == "functions.md" and 0 <= top < 40, "a link opens another doc at the right heading")
        place = page.evaluate("document.getElementById('code').scrollTop")
        page.click("#tab-livecode")
        check(page.is_visible("#source") and not page.is_visible("#doc") and page.input_value("#source").startswith("# Change"), "livecode.py is still the editor")
        page.click("#tab-doc")
        check(page.evaluate("document.getElementById('code').scrollTop") == place, "back in the doc, you are where you were reading")

        print("Pieces of Markdown")
        for what, text, wanted in [
            ("bold, italic, code", "**a** and *b*, `c*d*` 2 * 3 * 4", "<p><b>a</b> and <em>b</em>, <code>c*d*</code> 2 * 3 * 4</p>"),
            ("| in code in a table", "| a | b |\n|---|---|\n| `x|y` | |", "<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td><code>x|y</code></td><td></td></tr></tbody></table>"),
            ("a list in a list, a line that runs on", "- a\n  b\n  - c\n- d", "<ul><li>a\nb\n<ul><li>c</li></ul></li><li>d</li></ul>"),
            ("numbers, then text", "2. a\n3. b\n\nend", '<ol start="2"><li>a</li><li>b</li></ol>\n<p>end</p>'),
            ("HTML is only text", "<img src=x onerror=alert(1)> [a](javascript:alert(1))", "<p>&lt;img src=x onerror=alert(1)&gt; [a](javascript:alert(1))</p>"),
        ]:
            got = page.evaluate("t => markdown(t)", text)
            check(got == wanted, what + ("" if got == wanted else f": {got}"))
        check(page.evaluate("document.querySelector('#aboutText a').href.startsWith('https://')") and page.evaluate("document.querySelectorAll('#aboutText h2').length") >= 3, "About is read by the same code")
        page.set_viewport_size({"width": 420, "height": 850})
        for expand in (False, True):
            page.set_checked("#expand", expand)
            wide = []
            for name in page.evaluate("Object.keys(LIVEPY.docs)"):
                page.click(f"#docList [data-doc='{name}']")
                w, inside = page.evaluate("(({ clientWidth: w, scrollWidth: s }) => [w, s])(document.getElementById('code'))")
                if w < 380 or inside > w:
                    wide.append((name, w, inside))
            check(not wide, f"every doc fits a phone, Expand {'on' if expand else 'off'}" + (f", except {wide}" if wide else ""))
        check(not page.errors, "no errors in the page" + ("" if not page.errors else ": " + " | ".join(page.errors[:3])))
        b.close()
    print("\nAll passed." if not check.failed else f"\n{check.failed} FAILED.")
    sys.exit(1 if check.failed else 0)


if __name__ == "__main__":
    main()
