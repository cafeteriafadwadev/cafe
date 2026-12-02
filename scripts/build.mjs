import { mkdir, cp, rm } from 'node:fs/promises';
import { build } from 'vite';
await rm('dist', { recursive: true, force: true });
await build();
await mkdir('dist/client/shared', { recursive: true });
// Only public assets are copied. Menu pages are always rendered by the Worker.
for (const name of ['index.html', 'carta.css', 'carta.js', 'interludio.css', 'interludio.js', 'admin.js', 'carta.pdf', 'img']) {
  await cp(name, `dist/client/${name}`, { recursive: true });
}
await cp('shared/render.js', 'dist/client/shared/render.js');
await cp('public', 'dist/client', { recursive: true });
console.log('Carta y administración listas: Worker + base D1 + recursos públicos.');
