import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const menu = JSON.parse(await readFile(path.join(root, 'menu.json'), 'utf8'));
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = value => '$' + new Intl.NumberFormat('es-CL').format(value);
const nav = menu.map((section, i) => `<a href="#${escape(section.id)}" class="category-link${i === 0 ? ' is-active' : ''}"><span>${escape(section.title)}</span><span class="category-count">${section.items.length}</span></a>`).join('\n');
const sections = menu.map((section, index) => `<section class="menu-section" id="${escape(section.id)}" aria-labelledby="heading-${escape(section.id)}">
  <div class="section-heading"><div><p class="section-number">${String(index + 1).padStart(2, '0')} / FADWA</p><h2 id="heading-${escape(section.id)}">${escape(section.title)}</h2>${section.subtitle ? `<p class="section-subtitle">${escape(section.subtitle)}</p>` : ''}</div><span class="section-diamond" aria-hidden="true">◇</span></div>
  ${section.note ? `<p class="section-note">${escape(section.note)}</p>` : ''}
  <div class="menu-grid">${section.items.map(item => `<article class="menu-item"><div class="item-line"><h3>${escape(item.name)}</h3>${Number.isFinite(item.price) ? `<span class="price">${money(item.price)}</span>` : ''}</div>${item.description ? `<p class="item-description">${escape(item.description)}</p>` : ''}${item.variants ? `<dl class="variants">${item.variants.map(v => `<div><dt>${escape(v.name)}</dt><dd>${money(v.price)}</dd></div>`).join('')}</dl>` : ''}${item.note ? `<p class="item-note">${escape(item.note)}</p>` : ''}</article>`).join('\n')}</div>
  ${section.extra ? `<p class="section-extra">${escape(section.extra)}</p>` : ''}
</section>`).join('\n');
const template = await readFile(path.join(root, 'scripts/menu-template.html'), 'utf8');
const html = template.replace('<!-- CATEGORY_NAV -->', nav).replace('<!-- MENU_SECTIONS -->', sections).replaceAll('<!-- ITEM_COUNT -->', String(menu.reduce((n, s) => n + s.items.length, 0)));
await writeFile(path.join(root, 'carta.html'), html);
await rm(path.join(root, 'dist'), { recursive: true, force: true });
await mkdir(path.join(root, 'dist'), { recursive: true });
for (const name of ['index.html', 'carta.html', 'carta.css', 'carta.js', 'carta.pdf', 'img']) await cp(path.join(root, name), path.join(root, 'dist', name), { recursive: true });
await cp(path.join(root, 'public'), path.join(root, 'dist'), { recursive: true });
console.log(`Carta preparada: ${menu.length} categorías, ${menu.reduce((n, s) => n + s.items.length, 0)} productos. Salida: dist/`);
