"use strict";

const statusEl = document.getElementById("copy-status");

for (const btn of document.querySelectorAll("[data-copy-target]")) {
  btn.addEventListener("click", async () => {
    const targetId = btn.getAttribute("data-copy-target");
    const codeEl = targetId ? document.getElementById(targetId) : null;
    if (!codeEl) return;

    const text = codeEl.textContent || "";
    const original = btn.textContent;
    let copied = false;

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      const range = document.createRange();
      range.selectNodeContents(codeEl);
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
      copied = document.execCommand("copy");
      if (sel) sel.removeAllRanges();
    }

    const message = copied ? "Copied" : "Copy failed";
    btn.textContent = message;
    if (statusEl) {
      statusEl.textContent = copied ? "Snippet copied to clipboard." : "Could not copy snippet automatically.";
    }
    window.setTimeout(() => {
      btn.textContent = original;
    }, 1800);
  });
}
