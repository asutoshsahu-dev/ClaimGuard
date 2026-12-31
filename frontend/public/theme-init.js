try {
  if (localStorage.getItem('claimguard_theme') === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark')
  }
} catch (e) {}
