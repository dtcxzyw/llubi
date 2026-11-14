(() => {
  const choices = ['light', 'dark', 'colorblind', 'high-contrast'];
  let choice = 'system';
  try {
    const stored = localStorage.getItem('llubi.theme');
    if (choices.includes(stored)) choice = stored;
  } catch {}
  const effective =
    choice === 'system'
      ? matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : choice;
  if (choice !== 'system') document.documentElement.dataset.theme = effective;
  else delete document.documentElement.dataset.theme;
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute(
      'content',
      choice === 'system'
        ? 'light dark'
        : effective === 'light'
          ? 'light'
          : 'dark',
    );
})();
