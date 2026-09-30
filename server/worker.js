import { createApp } from './app.js';
import menuTemplate from '../scripts/menu-template.html?raw';
import adminTemplate from '../admin.html?raw';
export default createApp({ menuTemplate, adminTemplate });
