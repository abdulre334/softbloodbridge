// Runs before the first paint, so dark mode never flashes white.
try {
  const saved = localStorage.getItem('bb-theme');
  if (saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.classList.add('dark');
  if (localStorage.getItem('bb-calm') === 'true') document.documentElement.classList.add('calm');
} catch { /* storage is blocked: use the light theme */ }
