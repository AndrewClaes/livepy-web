/*
  markdown.js  -  the docs and the About window as readable text
  ===============================================================
  markdown(text, known) gives HTML for the Markdown that LivePy's docs use: headings, paragraphs,
  **bold**, *italic*, `code`, code blocks (python gets the editor's colours), tables, lists in lists,
  quotes, links and lines (---). Anything else is shown as it is written. Everything is escaped first,
  so a doc can't put its own HTML in the page. A link to another doc becomes <a data-doc="clock.md">.
*/
const ITEM = /^(\s*)([-*]|\d+\.)\s+/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const startsBlock = line => /^\s*(```|#{1,6}\s|>|\||[-*]\s|1\.\s)/.test(line);
const slug = text => text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");     // as GitHub does

function inlineMarkdown(text) {
  const kept = [], keep = html => `\u0000${kept.push(html) - 1}\u0000`;
  text = text.replace(/`([^`]+)`/g, (_, code) => keep(`<code>${escapeHtml(code)}</code>`));
  text = escapeHtml(text)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, words, to) => {
      const doc = /^([\w.-]+\.md)?(?:#([\w-]+))?$/.exec(to);
      if (doc) return `${keep(`<a href="#" data-doc="${doc[1] ?? ""}" data-part="${doc[2] ?? ""}">`)}${words}</a>`;
      return /^https?:\/\//.test(to) ? `${keep(`<a href="${to}" target="_blank" rel="noopener">`)}${words}</a>` : all;
    })
    .replace(/https?:\/\/[^\s<)]+[^\s<).,;:]/g, url => keep(`<a href="${url}" target="_blank" rel="noopener">${url}</a>`))
    .replace(/\*\*(?=\S)([^]+?)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*]+?)\*(?!\w)/g, "$1<em>$2</em>");
  while (/\u0000\d+\u0000/.test(text)) text = text.replace(/\u0000(\d+)\u0000/g, (_, n) => kept[n]);
  return text;
}

const tableCells = line => {               // a | inside `code` doesn't end a cell
  const cells = line.trim().replace(/^\|/, "").match(/(?:`[^`]*`|\\\||[^|])+|(?<=\|)(?=\|)/g) ?? [];
  return cells.map(c => inlineMarkdown(c.replace(/\\\|/g, "|").trim()));
};

function markdown(text, known = new Set()) {
  const lines = text.replaceAll("\u0000", "").split("\n"), html = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = /^\s*```\s*(\w*)/.exec(line), heading = /^(#{1,6})\s+(.*)$/.exec(line), item = ITEM.exec(line);
    if (fence) {
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      i++;
      html.push(`<pre>${fence[1] === "python" ? colour(code.join("\n"), known).trimEnd() : escapeHtml(code.join("\n"))}</pre>`);
    } else if (heading) {
      const n = heading[1].length;
      html.push(`<h${n} id="doc-${escapeHtml(slug(heading[2]))}">${inlineMarkdown(heading[2])}</h${n}>`);
      i++;
    } else if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
      html.push("<hr>");
      i++;
    } else if (line.includes("|") && TABLE_RULE.test(lines[i + 1] ?? "") && lines[i + 1].includes("|")) {
      const head = tableCells(line), rows = [];
      for (i += 2; i < lines.length && lines[i].trim().startsWith("|"); i++) rows.push(tableCells(lines[i]));
      html.push(`<table><thead><tr>${head.map(c => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map(r =>
        `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    } else if (/^\s*>/.test(line)) {
      const quote = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*> ?/, ""));
      html.push(`<blockquote>${markdown(quote.join("\n"), known)}</blockquote>`);
    } else if (item) {
      const ordered = /\d/.test(item[2]), base = item[1].length, items = [];
      for (let m; i < lines.length && (m = ITEM.exec(lines[i])) && m[1].length === base && /\d/.test(m[2]) === ordered;) {
        const own = [lines[i].slice(m[0].length)];
        for (i++; i < lines.length; i++) {   // what is indented belongs to the item, and so does a line that just runs on
          const next = lines[i].trim() ? lines[i] : lines.slice(i).find(l => l.trim()) ?? "", deep = next.search(/\S/) > base;
          if (!lines[i].trim() ? !deep : !deep && (startsBlock(next) || ITEM.test(next) || !lines[i - 1].trim())) break;
          own.push(lines[i]);
        }
        const rest = own.slice(1).filter(l => l.trim()), indent = Math.min(m[0].length, ...rest.map(l => l.search(/\S/)));
        const inside = markdown([own[0], ...own.slice(1).map(l => l.slice(indent))].join("\n"), known);
        items.push(`<li>${inside.replace(/^<p>([^]*?)<\/p>/, "$1")}</li>`);
        while (i < lines.length && !lines[i].trim() && ITEM.exec(lines.slice(i).find(l => l.trim()) ?? "")?.[1].length === base) i++;
      }
      html.push(ordered ? `<ol start="${parseInt(item[2], 10)}">${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
    } else {
      const words = [line.trim()];
      for (i++; i < lines.length && lines[i].trim() && !startsBlock(lines[i]); i++) words.push(lines[i].trim());
      html.push(`<p>${inlineMarkdown(words.join("\n"))}</p>`);
    }
  }
  return html.join("\n");
}
