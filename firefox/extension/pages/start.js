'use strict';
const DEFAULT_FAVORITES = [
  { name: 'YouTube', url: 'https://www.youtube.com/' },
  { name: 'Wikipedia', url: 'https://en.wikipedia.org/' },
  { name: 'GitHub', url: 'https://github.com/' },
  { name: 'Twitch', url: 'https://www.twitch.tv/' },
  { name: 'Reddit', url: 'https://www.reddit.com/' },
  { name: 'DuckDuckGo', url: 'https://duckduckgo.com/' },
  { name: 'Xbox Cloud Gaming', url: 'https://www.xbox.com/play' },
  { name: 'Firefox Add-ons', url: 'https://addons.mozilla.org/firefox/' },
];
window.CB_DEFAULT_FAVORITES = DEFAULT_FAVORITES;
const COLORS = ['#c4302b', '#3366cc', '#24292f', '#6441a5', '#ff4500', '#de5833', '#107c10', '#ff7139', '#8a2be2', '#00838f'];
let favorites = DEFAULT_FAVORITES;

async function render() {
  const r = await browser.storage.local.get('favorites');
  favorites = r.favorites || DEFAULT_FAVORITES;
  const wrap = document.getElementById('tiles');
  wrap.innerHTML = '';
  favorites.forEach((f, i) => {
    const b = document.createElement('button');
    b.className = 'tile';
    b.setAttribute('data-nav', '');
    if (i === 0) b.setAttribute('data-default', '');
    b.dataset.fav = i;
    b.innerHTML = '<span class="mono"></span><span class="name"></span>';
    const m = b.querySelector('.mono');
    m.textContent = f.name[0].toUpperCase();
    m.style.background = COLORS[i % COLORS.length];
    b.querySelector('.name').textContent = f.name;
    b.addEventListener('click', () => { location.href = f.url; });
    wrap.appendChild(b);
  });
  const add = document.createElement('button');
  add.className = 'tile add';
  add.setAttribute('data-nav', '');
  add.innerHTML = '<span class="mono">+</span><span class="name">Go to a site</span>';
  add.addEventListener('click', () => window.CB.openAddress());
  wrap.appendChild(add);
}

window.CB_removeFavorite = async i => {
  favorites = favorites.slice();
  favorites.splice(i, 1);
  await browser.storage.local.set({ favorites });
  await render();
  window.CB.focusDefault();
  window.CB.toast('Favorite removed');
};

document.getElementById('search').addEventListener('click', () => window.CB.openAddress());
render().then(() => window.CB && window.CB.focusDefault());
browser.storage.onChanged.addListener(c => { if (c.favorites) render(); });
