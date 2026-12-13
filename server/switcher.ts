export interface SwitcherDefaults {
  shellUrl: string;
  terminalPublicUrl: string;
  stratlabPublicUrl: string;
}

/**
 * Generates the zero-dependency <eco-app-switcher> ES module (< 15 KB).
 * Uses Shadow DOM with --eco-* design tokens and safe DOM APIs (no innerHTML interpolation).
 */
export function buildAppSwitcherScript(defaults: SwitcherDefaults): string {
  const safeDefaults = JSON.stringify({
    shellUrl: defaults.shellUrl,
    terminalUrl: defaults.terminalPublicUrl,
    stratlabUrl: defaults.stratlabPublicUrl,
  });

  return `// Ecosystem App Switcher Web Component (v1.0.0, zero dependencies)
const DEFAULTS = ${safeDefaults};
const STYLES = \`
:host {
  --eco-bg: #0b0e14;
  --eco-surface: #131722;
  --eco-border: #2a2e39;
  --eco-text: #d1d4dc;
  --eco-muted: #787b86;
  --eco-accent: #2962ff;
  --eco-radius: 8px;
  --eco-font: Inter, system-ui, -apple-system, sans-serif;
  position: relative;
  display: inline-block;
  font-family: var(--eco-font);
  color: var(--eco-text);
  box-sizing: border-box;
}
*, *::before, *::after { box-sizing: border-box; }
.trigger {
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: 1px solid var(--eco-border);
  border-radius: var(--eco-radius);
  background: var(--eco-surface);
  color: var(--eco-text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.trigger:hover { background: #1c2231; border-color: #3a4050; }
.trigger:focus-visible { outline: 2px solid var(--eco-accent); outline-offset: 2px; }
.menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 248px;
  background: var(--eco-surface);
  border: 1px solid var(--eco-border);
  border-radius: var(--eco-radius);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  padding: 8px;
  z-index: 9999;
}
.menu[hidden] { display: none; }
.menu.align-left { right: auto; left: 0; }
.header {
  padding: 8px 10px 10px;
  border-bottom: 1px solid var(--eco-border);
  margin-bottom: 6px;
}
.user-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--eco-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.user-meta {
  font-size: 12px;
  color: var(--eco-muted);
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  padding: 8px 10px;
  border-radius: 6px;
  color: var(--eco-text);
  text-decoration: none;
  font-size: 14px;
  font-weight: 500;
  border: none;
  background: transparent;
  width: 100%;
  text-align: left;
  cursor: pointer;
  font-family: inherit;
  transition: background-color 140ms ease;
}
.item:hover { background: #1c2231; }
.item:focus-visible { outline: 2px solid var(--eco-accent); outline-offset: -2px; }
.item.active { background: rgba(41, 98, 255, 0.14); color: #ffffff; }
.item-sub {
  font-size: 12px;
  color: var(--eco-muted);
  font-weight: 400;
}
.divider {
  height: 1px;
  background: var(--eco-border);
  margin: 6px 0;
}
.logout {
  color: #ef5350;
}
\`;

function safeHref(url, fallback) {
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
  } catch {}
  return fallback;
}

class EcoAppSwitcher extends HTMLElement {
  static get observedAttributes() {
    return ['current', 'shell-url', 'terminal-url', 'stratlab-url', 'align'];
  }

  constructor() {
    super();
    this._open = false;
    this._user = null;
    this._meState = 'idle';
    this._root = this.attachShadow({ mode: 'open' });
    this._onDocClick = (e) => {
      if (this._open && !e.composedPath().includes(this)) this._setOpen(false);
    };
    this._onKeyDown = (e) => {
      if (e.key === 'Escape' && this._open) {
        this._setOpen(false);
        this._btn && this._btn.focus();
      }
    };
  }

  connectedCallback() {
    this._render();
    document.addEventListener('click', this._onDocClick);
    document.addEventListener('keydown', this._onKeyDown);
    this._loadMe();
  }

  disconnectedCallback() {
    document.removeEventListener('click', this._onDocClick);
    document.removeEventListener('keydown', this._onKeyDown);
  }

  attributeChangedCallback() {
    if (this.isConnected) this._render();
  }

  _urls() {
    const shell = safeHref(this.getAttribute('shell-url') || DEFAULTS.shellUrl, DEFAULTS.shellUrl).replace(/\\/+$/, '');
    const terminal = safeHref(this.getAttribute('terminal-url') || DEFAULTS.terminalUrl, DEFAULTS.terminalUrl).replace(/\\/+$/, '');
    const stratlab = safeHref(this.getAttribute('stratlab-url') || DEFAULTS.stratlabUrl, DEFAULTS.stratlabUrl).replace(/\\/+$/, '');
    return { shell, terminal, stratlab };
  }

  async _loadMe() {
    this._meState = 'loading';
    this._updateUserHeader();
    const { shell } = this._urls();
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 4000) : null;
    try {
      const res = await fetch(shell + '/auth/me', {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data.name === 'string') {
          this._user = data;
          this._meState = 'authenticated';
        } else {
          this._user = null;
          this._meState = 'anonymous';
        }
      } else {
        this._user = null;
        this._meState = res.status === 401 ? 'anonymous' : 'unavailable';
      }
    } catch {
      this._user = null;
      this._meState = 'unavailable';
    } finally {
      if (timer) clearTimeout(timer);
      this._updateUserHeader();
    }
  }

  _setOpen(next) {
    this._open = next;
    if (this._menu && this._btn) {
      this._menu.hidden = !next;
      this._btn.setAttribute('aria-expanded', String(next));
      if (next && this._meState === 'unavailable') this._loadMe();
    }
  }

  _updateUserHeader() {
    if (!this._userNameEl || !this._userMetaEl || !this._authActionEl) return;
    const { shell } = this._urls();
    const returnTo = encodeURIComponent(window.location.href);
    if (this._meState === 'authenticated' && this._user) {
      this._userNameEl.textContent = this._user.name;
      const roleText = Array.isArray(this._user.roles) ? this._user.roles.join(', ') : 'owner';
      this._userMetaEl.textContent = this._user.sub + ' · ' + roleText;
      this._authActionEl.textContent = 'Log out';
      this._authActionEl.className = 'item logout';
      this._authActionEl.onclick = () => {
        window.location.assign(shell + '/auth/logout?returnTo=' + returnTo);
      };
    } else if (this._meState === 'loading') {
      this._userNameEl.textContent = 'Checking session';
      this._userMetaEl.textContent = 'Ecosystem SSO';
      this._authActionEl.textContent = 'Sign in';
      this._authActionEl.className = 'item';
      this._authActionEl.onclick = () => {
        window.location.assign(shell + '/auth/login?returnTo=' + returnTo);
      };
    } else {
      this._userNameEl.textContent = this._meState === 'unavailable' ? 'Session unavailable' : 'Not signed in';
      this._userMetaEl.textContent = 'Ecosystem Shell';
      this._authActionEl.textContent = 'Sign in';
      this._authActionEl.className = 'item';
      this._authActionEl.onclick = () => {
        window.location.assign(shell + '/auth/login?returnTo=' + returnTo);
      };
    }
  }

  _render() {
    const current = (this.getAttribute('current') || 'shell').toLowerCase();
    const align = (this.getAttribute('align') || 'right').toLowerCase();
    const { shell, terminal, stratlab } = this._urls();

    this._root.textContent = '';

    const style = document.createElement('style');
    style.textContent = STYLES;
    this._root.appendChild(style);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'trigger';
    btn.setAttribute('aria-label', 'Switch ecosystem application');
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', String(this._open));

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const coords = [2, 8, 14];
    for (const y of coords) {
      for (const x of coords) {
        const r = document.createElementNS(svgNS, 'rect');
        r.setAttribute('x', String(x));
        r.setAttribute('y', String(y));
        r.setAttribute('width', '4');
        r.setAttribute('height', '4');
        r.setAttribute('rx', '1');
        svg.appendChild(r);
      }
    }
    btn.appendChild(svg);
    btn.addEventListener('click', () => this._setOpen(!this._open));
    this._btn = btn;
    this._root.appendChild(btn);

    const menu = document.createElement('div');
    menu.className = align === 'left' ? 'menu align-left' : 'menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = !this._open;
    this._menu = menu;

    const header = document.createElement('div');
    header.className = 'header';
    const userName = document.createElement('div');
    userName.className = 'user-name';
    const userMeta = document.createElement('div');
    userMeta.className = 'user-meta';
    header.appendChild(userName);
    header.appendChild(userMeta);
    menu.appendChild(header);
    this._userNameEl = userName;
    this._userMetaEl = userMeta;

    const list = document.createElement('div');
    list.className = 'list';

    const apps = [
      { id: 'shell', label: 'Home (Shell)', sub: 'Portal', href: shell + '/' },
      { id: 'terminal', label: 'Terminal', sub: 'Charts & Paper OMS', href: terminal + '/workspace' },
      { id: 'stratlab', label: 'StratLab-Pro', sub: 'Research & Backtests', href: stratlab + '/research/strategies' },
    ];

    for (const app of apps) {
      const link = document.createElement('a');
      link.className = app.id === current ? 'item active' : 'item';
      link.setAttribute('role', 'menuitem');
      link.href = app.href;
      if (app.id === current) link.setAttribute('aria-current', 'page');

      const labelSpan = document.createElement('span');
      labelSpan.textContent = app.label;
      const subSpan = document.createElement('span');
      subSpan.className = 'item-sub';
      subSpan.textContent = app.sub;
      link.appendChild(labelSpan);
      link.appendChild(subSpan);
      list.appendChild(link);
    }

    menu.appendChild(list);

    const divider = document.createElement('div');
    divider.className = 'divider';
    menu.appendChild(divider);

    const authAction = document.createElement('button');
    authAction.type = 'button';
    authAction.className = 'item';
    authAction.setAttribute('role', 'menuitem');
    menu.appendChild(authAction);
    this._authActionEl = authAction;

    this._root.appendChild(menu);
    this._updateUserHeader();
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('eco-app-switcher')) {
  customElements.define('eco-app-switcher', EcoAppSwitcher);
}
`;
}
