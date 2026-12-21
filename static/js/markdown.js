(function (window) {
  'use strict';

  const ALLOWED_TAGS = new Set([
    'H1', 'H2', 'H3', 'H4', 'P', 'BR', 'HR',
    'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'MARK', 'SMALL',
    'UL', 'OL', 'LI', 'BLOCKQUOTE',
    'CODE', 'PRE',
    'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
    'A', 'DIV', 'SPAN',
  ]);

  const DROP_WITH_CONTENT = new Set([
    'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'SVG', 'MATH', 'TEMPLATE',
  ]);

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function safeUrl(url) {
    // Strip ASCII control characters & outer whitespace to block obfuscated schemes
    const cleaned = String(url || '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
    if (/^(https?:\/\/|mailto:)/i.test(cleaned)) return cleaned;
    return '#';
  }

  function createTableWrapper(doc, tableEl) {
    const wrap = doc.createElement('div');
    wrap.className = 'table-wrap';
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', 'Scrollable data table');
    wrap.setAttribute('tabindex', '0');
    wrap.appendChild(tableEl);
    return wrap;
  }

  function sanitizeNode(node, doc) {
    if (node.nodeType === Node.TEXT_NODE) {
      return doc.createTextNode(node.nodeValue);
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }

    const tag = node.tagName.toUpperCase();
    if (DROP_WITH_CONTENT.has(tag)) return null;

    if (!ALLOWED_TAGS.has(tag)) {
      const frag = doc.createDocumentFragment();
      node.childNodes.forEach((child) => {
        const clean = sanitizeNode(child, doc);
        if (clean) frag.appendChild(clean);
      });
      return frag;
    }

    const el = doc.createElement(tag.toLowerCase());
    if (tag === 'A') {
      el.setAttribute('href', safeUrl(node.getAttribute('href')));
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    } else if (tag === 'TH') {
      el.setAttribute('scope', 'col');
      const colspan = node.getAttribute('colspan');
      const rowspan = node.getAttribute('rowspan');
      if (colspan && /^\d+$/.test(colspan)) el.setAttribute('colspan', colspan);
      if (rowspan && /^\d+$/.test(rowspan)) el.setAttribute('rowspan', rowspan);
    } else if (tag === 'TD') {
      const colspan = node.getAttribute('colspan');
      const rowspan = node.getAttribute('rowspan');
      if (colspan && /^\d+$/.test(colspan)) el.setAttribute('colspan', colspan);
      if (rowspan && /^\d+$/.test(rowspan)) el.setAttribute('rowspan', rowspan);
    }

    node.childNodes.forEach((child) => {
      const clean = sanitizeNode(child, doc);
      if (clean) el.appendChild(clean);
    });

    if (tag === 'TABLE') {
      return createTableWrapper(doc, el);
    }
    return el;
  }

  function sanitizeHtml(rawHtml) {
    const parser = new DOMParser();
    const parsed = parser.parseFromString(rawHtml, 'text/html');
    const out = document.createDocumentFragment();
    parsed.body.childNodes.forEach((node) => {
      const clean = sanitizeNode(node, document);
      if (clean) out.appendChild(clean);
    });
    const container = document.createElement('div');
    container.appendChild(out);
    return container.innerHTML;
  }

  function formatInline(text, inlineCodeStore, nonce) {
    let s = escapeHtml(text);

    // Inline code stash
    s = s.replace(/`([^`\n]+)`/g, (_, code) => {
      const idx = inlineCodeStore.length;
      inlineCodeStore.push(`<code>${code}</code>`);
      return `${nonce}IC_${idx}__`;
    });

    // Markdown links [label](url) supporting one level of balanced parens (e.g. Wikipedia URLs)
    s = s.replace(
      /\[([^\]]+)\]\(((?:https?:\/\/|mailto:)(?:[^\s()]|\([^\s()]*\))+)\)/gi,
      (_, label, url) => `<a href="${safeUrl(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`
    );

    // Bold, italic, strikethrough
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');

    // Allow harmless inline <br> returned inside Markdown
    s = s.replace(/&lt;br\s*\/?&gt;/gi, '<br>');

    // Restore inline code
    const icRe = new RegExp(`${nonce}IC_(\\d+)__`, 'g');
    s = s.replace(icRe, (_, idx) => inlineCodeStore[Number(idx)] || '');
    return s;
  }

  function splitTableRow(line) {
    return line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());
  }

  function isTableSeparator(line) {
    return /^\|?[\s:\-|]+\|?$/.test(line.trim()) && line.includes('-');
  }

  function parseTableAlignments(line) {
    return splitTableRow(line).map((cell) => {
      if (/^:.*:$/.test(cell)) return 'center';
      if (cell.endsWith(':')) return 'right';
      return 'left';
    });
  }

  function looksLikeBlockHtml(text) {
    // Strip inline code spans before testing so `<div>` in prose never breaks Markdown parsing
    const withoutInlineCode = text.replace(/`[^`\n]+`/g, '');
    return /<\s*(table|thead|tbody|tr|td|th|div|section|article|ul|ol|li|h[1-4]|p|blockquote|pre)\b[^>]*>/i.test(withoutInlineCode);
  }

  function renderCodeBlock(lang, code) {
    const safeLang = escapeHtml((lang || 'text').trim());
    const safeCode = escapeHtml(code.replace(/\n$/, ''));
    return (
      '<div class="code-block">' +
      `<div class="code-block-head"><span>${safeLang}</span>` +
      `<button type="button" class="code-copy-btn" aria-label="Copy ${safeLang} code">Copy</button></div>` +
      `<pre><code>${safeCode}</code></pre></div>`
    );
  }

  function renderMarkdown(raw) {
    const text = String(raw ?? '').replace(/\r\n/g, '\n');
    const nonce = `__HRMD_${Math.random().toString(36).slice(2, 8)}_`;
    const codeBlocks = [];
    const htmlBlocks = [];
    const inlineCodes = [];

    // 1. Extract fenced code blocks before any parsing
    let working = text.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(renderCodeBlock(lang, code));
      return `\n${nonce}CB_${idx}__\n`;
    });

    // 2. If LLM returned full decorative HTML (outside code spans), sanitize directly
    if (looksLikeBlockHtml(working)) {
      let sanitized = sanitizeHtml(working);
      const cbRe = new RegExp(`${nonce}CB_(\\d+)__`, 'g');
      sanitized = sanitized.replace(cbRe, (_, i) => codeBlocks[Number(i)] || '');
      return sanitized;
    }

    // 3. Extract any standalone HTML <table> blocks if mixed with Markdown
    working = working.replace(/<table\b[\s\S]*?<\/table>/gi, (tbl) => {
      const idx = htmlBlocks.length;
      htmlBlocks.push(sanitizeHtml(tbl));
      return `\n${nonce}HB_${idx}__\n`;
    });

    const cbExact = new RegExp(`^${nonce}CB_(\\d+)__$`);
    const hbExact = new RegExp(`^${nonce}HB_(\\d+)__$`);
    const lines = working.split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) { i++; continue; }

      const cbMatch = trimmed.match(cbExact);
      if (cbMatch) { out.push(codeBlocks[Number(cbMatch[1])]); i++; continue; }
      const hbMatch = trimmed.match(hbExact);
      if (hbMatch) { out.push(htmlBlocks[Number(hbMatch[1])]); i++; continue; }

      // Headings
      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        out.push(`<h${level}>${formatInline(hMatch[2], inlineCodes, nonce)}</h${level}>`);
        i++;
        continue;
      }

      // Horizontal rule
      if (/^(?:---|\*\*\*|___)\s*$/.test(trimmed)) {
        out.push('<hr>');
        i++;
        continue;
      }

      // GFM Table
      if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const headers = splitTableRow(line);
        const aligns = parseTableAlignments(lines[i + 1]);
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          bodyRows.push(splitTableRow(lines[i]));
          i++;
        }
        const thead = `<thead><tr>${headers.map((h, ci) =>
          `<th scope="col" style="text-align:${aligns[ci] || 'left'}">${formatInline(h, inlineCodes, nonce)}</th>`
        ).join('')}</tr></thead>`;
        const tbody = bodyRows.length
          ? `<tbody>${bodyRows.map((r) => `<tr>${headers.map((_, ci) =>
              `<td style="text-align:${aligns[ci] || 'left'}">${formatInline(r[ci] || '', inlineCodes, nonce)}</td>`
            ).join('')}</tr>`).join('')}</tbody>`
          : '';
        out.push(`<div class="table-wrap" role="region" aria-label="Scrollable data table" tabindex="0"><table>${thead}${tbody}</table></div>`);
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('>')) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        out.push(`<blockquote>${quoteLines.map((q) => formatInline(q, inlineCodes, nonce)).join('<br>')}</blockquote>`);
        continue;
      }

      // Unordered list
      if (/^[-*+]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(`<li>${formatInline(lines[i].trim().replace(/^[-*+]\s+/, ''), inlineCodes, nonce)}</li>`);
          i++;
        }
        out.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(`<li>${formatInline(lines[i].trim().replace(/^\d+\.\s+/, ''), inlineCodes, nonce)}</li>`);
          i++;
        }
        out.push(`<ol>${items.join('')}</ol>`);
        continue;
      }

      // Paragraph
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s|>\s?|[-*+]\s|\d+\.\s|(?:---|\*\*\*|___)\s*$)/.test(lines[i].trim()) &&
        !lines[i].trim().startsWith(nonce) &&
        !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        paraLines.push(formatInline(lines[i].trim(), inlineCodes, nonce));
        i++;
      }
      out.push(`<p>${paraLines.join('<br>')}</p>`);
    }

    return out.join('\n');
  }

  window.HRMarkdown = {
    render: renderMarkdown,
    escapeHtml,
    safeUrl,
  };
})(window);