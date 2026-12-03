/* ============================================================
   QuickFile — site settings
   Edit this file to set your name, links and donation options.
   ============================================================ */
window.QF_CONFIG = {
  // Shown in the footer ("Made by …"), on the About page and the Support page.
  developer: {
    name: 'Nana Kojo',
    url: 'https://nana-kojo.vercel.app/',
    tagline: 'Independent developer who believes everyday tools should be fast, free and private.'
  },

  // Support / donation page (#/donate).
  donate: {
    title: 'Support QuickFile',
    message: 'QuickFile is free, has no ads and never uploads your files. If it saved you time, a small donation helps keep it that way and funds new tools.',
    currency: '$',
    // Preset amounts shown as quick-pick buttons. Used only by links whose URL contains {amount}.
    amounts: [3, 5, 10, 25],
    // Add as many donation links as you like. Links with an empty url show as "coming soon".
    // Put {amount} in a URL to let people choose an amount, for example:
    //   'https://paypal.me/yourname/{amount}USD'
    links: [
      { label: 'Donate', url: '', note: 'Choose any amount' }
    ]
  },

  // Optional: shown on the Help page for questions and bug reports.
  supportEmail: ''
};
