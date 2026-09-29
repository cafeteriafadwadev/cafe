const sections = [...document.querySelectorAll('.menu-section')];
const links = [...document.querySelectorAll('.category-link')];
let scheduled = false;
function updateActiveCategory() {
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
