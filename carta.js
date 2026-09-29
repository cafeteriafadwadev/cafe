const search = document.querySelector('#menu-search');
const clear = document.querySelector('#clear-search');
const sections = [...document.querySelectorAll('.menu-section')];
const items = [...document.querySelectorAll('.menu-item')];
const links = [...document.querySelectorAll('.category-link')];
const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const searchable = items.map(element => ({element, text: normalize(element.textContent)}));
document.querySelector('.search-form').hidden = false;

function filterMenu() {
  const words = normalize(search.value).split(/\s+/).filter(Boolean);
  let count = 0;
  searchable.forEach(({element, text}) => {
    const visible = words.every(word => text.includes(word));
    element.hidden = !visible;
    if (visible) count++;
  });
  sections.forEach(section => { section.hidden = ![...section.querySelectorAll('.menu-item')].some(item => !item.hidden); });
  clear.hidden = !search.value;
  document.querySelector('#empty-state').hidden = count !== 0;
  document.querySelector('#result-count').textContent = count;
  document.querySelector('#search-status').textContent = words.length ? `${count} ${count === 1 ? 'producto encontrado' : 'productos encontrados'}.` : 'Se muestra toda la carta.';
  if (words.length) links.forEach(link => { link.classList.remove('is-active'); link.removeAttribute('aria-current'); });
  else updateActiveCategory();
}
function resetSearch() { search.value = ''; filterMenu(); search.focus(); }
search.addEventListener('input', filterMenu);
search.addEventListener('keydown', event => { if (event.key === 'Escape') resetSearch(); });
document.querySelector('.search-form').addEventListener('submit', event => event.preventDefault());
clear.addEventListener('click', resetSearch);
document.querySelector('#show-all').addEventListener('click', resetSearch);
links.forEach(link => link.addEventListener('click', () => { if (search.value) { search.value = ''; filterMenu(); } }));
let scheduled = false;
function updateActiveCategory() {
  if (search.value) return;
  const offset = window.matchMedia('(max-width: 760px)').matches ? 155 : 120;
  let current = sections[0];
  for (const section of sections) { if (section.getBoundingClientRect().top <= offset) current = section; }
  links.forEach(link => {
    const active = link.hash === '#' + current.id;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
  });
}
window.addEventListener('scroll', () => { if (!scheduled) { scheduled = true; requestAnimationFrame(() => { updateActiveCategory(); scheduled = false; }); } }, {passive:true});
updateActiveCategory();
