(() => {
  const dialog = document.createElement('dialog');
  dialog.id = 'tsird-review';
  dialog.setAttribute('aria-labelledby','review-title');
  dialog.style.cssText = 'max-width:min(92vw,34rem);box-sizing:border-box;border:1px solid #859aa5;border-radius:12px;padding:24px;background:white;color:#153849;font:16px/1.5 system-ui;max-height:88vh;overflow:auto';
  dialog.innerHTML = '<form method="dialog"><button style="float:right" aria-label="Close review instructions">Close</button></form><h2 id="review-title">Public review · Experimental</h2><p>TSIRD shares evolving analyses for scrutiny. Please check the data, boundaries, methods and interpretations against your knowledge. Scientific review is ongoing. Use other evidence before making decisions.</p><p>What looks right or wrong? Describe the place, time and evidence, or suggest a usability improvement. Copy the context below into your comment.</p><textarea aria-label="Review context" readonly rows="4" style="width:100%;box-sizing:border-box;font:inherit"></textarea><button type="button" data-copy>Copy context</button><p>Comments on the Atlas introduction are public. Leave out personal, sensitive and household details. Nothing is submitted automatically.</p><a href="https://tigrayinsights.net/en/2026/03/12/introducing-the-tigray-insights-web-atlas-lab/#respond" target="_blank" rel="noopener noreferrer" style="color:#075677;font-weight:bold;text-decoration:underline">Open the public Atlas comment form ↗</a>';
  document.body.append(dialog);
  const context = dialog.querySelector('textarea'), copy = dialog.querySelector('[data-copy]');
  document.querySelectorAll('[data-review]').forEach(link => link.onclick = e => {
    e.preventDefault();
    context.value = [document.title, location.pathname, document.body.dataset.reviewContext, document.querySelector('[data-view][aria-pressed="true"]')?.textContent, document.querySelector('[data-chart][aria-pressed="true"]')?.textContent].filter(Boolean).join(' | ');
    copy.textContent = 'Copy context';
    dialog.showModal();
  });
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(context.value); copy.textContent = 'Copied'; }
    catch { context.select(); copy.textContent = 'Use your device’s copy command'; }
  };
})();
