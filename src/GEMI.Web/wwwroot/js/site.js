// Fonctions communes côté navigateur (aucune dépendance externe : fonctionne hors ligne).
window.gemi = {
  // Langue de l'interface : cookie lu par le serveur (vues MVC et composants Blazor), puis rechargement.
  setLanguage(language) {
    const value = language === 'ar' ? 'ar' : 'fr';
    document.cookie = `gemi_language=${value}; path=/; max-age=31536000; samesite=lax`;
    // Rechargement en GET : jamais de nouvel envoi d'un formulaire (connexion, mot de passe).
    window.location.replace(window.location.href);
  },
  toggleLanguage() {
    this.setLanguage(document.documentElement.lang === 'ar' ? 'fr' : 'ar');
  },
  // Téléchargement d'un fichier produit côté serveur (Excel, PDF, sauvegarde).
  download(url) {
    const link = document.createElement('a');
    link.href = url;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
  },
  // Fichier produit par un composant Blazor (DotNetStreamReference) enregistré sous son nom (ex-Blob + lien).
  async saveStream(fileName, mime, streamRef) {
    const buffer = await streamRef.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buffer], { type: mime || 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName || 'export';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  print() {
    window.print();
  },
  focus(id) {
    document.getElementById(id)?.focus();
  },
  // Première ligne en erreur d'une fenêtre ramenée à l'écran (bon de sortie des acquisitions).
  scrollIntoView(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  },
  // Adresse de la page mise à jour sans rechargement (onglets de la page Documents, ex-router.push).
  replaceUrl(url) {
    window.history.replaceState(window.history.state, '', url);
  },
  // Position d'un bouton pour ouvrir une liste flottante au-dessus des fenêtres (UnitPicker).
  anchorRect(element) {
    const rect = element?.getBoundingClientRect?.();
    return {
      left: rect?.left ?? 0,
      top: rect?.top ?? 0,
      bottom: rect?.bottom ?? 0,
      width: rect?.width ?? 0,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  },
  // Taille du texte des documents officiels (ex-useDocumentFontScale) : le papier, les colonnes et les cadres
  // gardent leurs dimensions officielles ; seul le texte change, et une case trop pleine réduit son propre texte.
  scaleDocumentFont(root, percent) {
    if (!root) return;
    const fitBoxes = '.c12-meta-table td, .c12-lines-table th, .c12-lines-table td, .c12-footer-table td, .c11-header-table td, .c11-lines-table th, .c11-lines-table td, .c11-footer-table td, .c7-table td, .c7-stub-box, .c7-copy3-box4';
    const baseSizes = gemiFontBaseSizes;
    const baseHeights = gemiFontBaseHeights;
    const elements = [root, ...root.querySelectorAll('*')]
      .filter((element) => element instanceof HTMLElement
        && [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()));
    const textElements = new Set(elements);
    for (const element of elements) {
      if (!baseSizes.has(element)) baseSizes.set(element, Number.parseFloat(getComputedStyle(element).fontSize));
    }
    const boxes = [...root.querySelectorAll(fitBoxes)];
    for (const box of boxes) {
      if (!baseHeights.has(box)) baseHeights.set(box, box.offsetHeight);
    }
    const requestedScale = Number(percent) / 100;
    for (const element of elements) {
      const base = baseSizes.get(element);
      if (Number.isFinite(base)) element.style.setProperty('font-size', `${base * requestedScale}px`, 'important');
    }
    for (const box of boxes) {
      const contents = [box, ...box.querySelectorAll('*')].filter((element) => textElements.has(element));
      const maxHeight = baseHeights.get(box);
      let fitScale = requestedScale;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const tooTall = box.scrollHeight > Math.max(box.clientHeight, maxHeight) + 2 || box.offsetHeight > maxHeight + 2;
        const tooWide = box.scrollWidth > box.clientWidth + 2;
        if (!tooTall && !tooWide) break;
        fitScale *= 0.94;
        if (fitScale < 0.65) break;
        for (const element of contents) {
          const base = baseSizes.get(element);
          if (Number.isFinite(base)) element.style.setProperty('font-size', `${base * fitScale}px`, 'important');
        }
      }
    }
  },
  // Impression d'une page HTML complète dans un cadre caché (ex-printHtml de lib/maintenance-vouchers.js) :
  // les règles d'impression paysage de l'application (C11/C12) ne s'appliquent pas.
  printHtml(html) {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.appendChild(frame);
    const doc = frame.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    const imageLoads = [...doc.images].map((image) => image.complete ? Promise.resolve() : new Promise((resolve) => {
      image.addEventListener('load', resolve, { once: true });
      image.addEventListener('error', resolve, { once: true });
    }));
    Promise.race([Promise.all(imageLoads), new Promise((resolve) => setTimeout(resolve, 1500))]).then(() => {
      frame.contentWindow.focus();
      frame.contentWindow.print();
      setTimeout(() => frame.remove(), 1000);
    });
  },
  // Impression après la mise en page (ex-requestAnimationFrame double avant window.print).
  printAfterLayout() {
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
  },
};

// Tailles d'origine mémorisées par élément (ex-WeakMap du hook useDocumentFontScale).
const gemiFontBaseSizes = new WeakMap();
const gemiFontBaseHeights = new WeakMap();

// Menu « Outils supplémentaires » : se referme dès qu'un de ses boutons est choisi (ex-onClickCapture).
document.addEventListener('click', (event) => {
  const menu = event.target.closest?.('details.inventory-more-menu');
  if (menu && event.target.closest('button')) menu.open = false;
}, true);

// Champ de recherche placé dans un formulaire : Entrée choisit un résultat (géré par le composant)
// sans valider le formulaire (ex-onKeyDown + e.preventDefault()).
document.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target.closest?.('[data-enter-no-submit]')) event.preventDefault();
}, true);

// Écran « SIGMAT indisponible » (ex-components/ServerAvailability.jsx) : /api/organization-profile
// est vérifié toutes les 10 s (5 s d'attente au plus). Toute réponse HTTP, même une erreur, veut dire
// que SIGMAT répond ; après 2 échecs de suite l'écran s'affiche, et il disparaît dès que SIGMAT répond.
(() => {
  const overlay = document.getElementById('components-reconnect-modal');
  if (!overlay) return;
  const host = window.location.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  overlay.dataset.remote = String(!['localhost', '127.0.0.1', '::1'].includes(host));

  // États Blazor après lesquels le circuit est perdu : on recharge la page quand SIGMAT répond de nouveau.
  const lostCircuit = ['components-reconnect-failed', 'components-reconnect-resume-failed', 'components-reconnect-rejected'];
  let failures = 0;

  const check = async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      await fetch('/api/organization-profile', { cache: 'no-store', signal: controller.signal });
      failures = 0;
      overlay.classList.remove('gemi-offline');
      if (lostCircuit.some((name) => overlay.classList.contains(name))) window.location.reload();
    } catch {
      failures += 1;
      if (failures >= 2) overlay.classList.add('gemi-offline');
    } finally {
      clearTimeout(timeout);
    }
  };

  // Serveur redémarré (circuit refusé) : même comportement que l'écran Blazor par défaut.
  overlay.addEventListener('components-reconnect-state-changed', (event) => {
    if (event.detail?.state === 'rejected') check();
  });

  check();
  setInterval(check, 10000);
})();

// Démarrage de Blazor avec reconnexion patiente (réseau local parfois instable). Délais accordés au serveur :
// 2 min sans nouvelles avant de considérer la liaison perdue (mêmes valeurs que Program.cs, ping toutes les 15 s).
if (window.Blazor && typeof window.Blazor.start === 'function') {
  window.Blazor.start({
    reconnectionOptions: { maxRetries: 60, retryIntervalMilliseconds: 2000 },
    configureSignalR: (builder) => builder.withServerTimeout(120000).withKeepAliveInterval(15000),
  });
  // Retour sur l'onglet (ou réveil du PC) : reprise immédiate au lieu d'attendre le prochain essai.
  document.addEventListener('visibilitychange', () => {
    const overlay = document.getElementById('components-reconnect-modal');
    const waiting = overlay && /components-reconnect-(show|failed)/.test(overlay.className);
    if (document.visibilityState === 'visible' && waiting && typeof window.Blazor.reconnect === 'function') {
      window.Blazor.reconnect();
    }
  });
}
