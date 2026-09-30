export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const money = value => '$' + new Intl.NumberFormat('es-CL').format(value);
export const renderNav = menu => menu.map((section, i) => `<a href="#${escape(section.id)}" class="category-link${i === 0 ? ' is-active' : ''}"><span>${escape(section.title)}</span><span class="category-count">${section.items.length}</span></a>`).join('\n');
export const renderSections = menu => menu.map((section, index) => `<section class="menu-section" id="${escape(section.id)}" aria-labelledby="heading-${escape(section.id)}">
  <div class="section-heading"><div><p class="section-number">${String(index + 1).padStart(2, '0')} / FADWA</p><h2 id="heading-${escape(section.id)}">${escape(section.title)}</h2>${section.subtitle ? `<p class="section-subtitle">${escape(section.subtitle)}</p>` : ''}</div><span class="section-diamond" aria-hidden="true">◇</span></div>
  ${section.note ? `<p class="section-note">${escape(section.note)}</p>` : ''}
  <div class="menu-grid">${section.items.map(item => `<article class="menu-item"><div class="item-line"><h3>${escape(item.title)}</h3>${Number.isFinite(item.price) ? `<span class="price">${money(item.price)}</span>` : ''}</div>${item.description ? `<p class="item-description">${escape(item.description)}</p>` : ''}${item.variants ? `<dl class="variants">${item.variants.map(v => `<div><dt>${escape(v.name)}</dt><dd>${money(v.price)}</dd></div>`).join('')}</dl>` : ''}${item.note ? `<p class="item-note">${escape(item.note)}</p>` : ''}</article>`).join('\n')}</div>
  ${section.extra ? `<p class="section-extra">${escape(section.extra)}</p>` : ''}
</section>`).join('\n');
