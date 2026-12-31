// Sets the saved theme before the page paints. A plain blocking script, so there is no flash.
try {
  const d = document.documentElement;
  const t = localStorage.getItem('wealthily:theme') || localStorage.getItem('finadvizor:theme');
  const m = localStorage.getItem('mode');
  if (t === 'cyan') { d.dataset.theme = 'cyan'; d.dataset.mode = 'dark'; } else if (m === 'dark' || m === 'light') d.dataset.mode = m;
} catch { /* storage blocked */ }
