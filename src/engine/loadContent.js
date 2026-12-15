// Browser-side loader. Vite bundles every JSON file under /content automatically,
// so adding content is just adding a file — no list to update.

import { applyOverrides, buildDatabase } from './content.js';

const modules = import.meta.glob('/content/**/*.json', { eager: true, import: 'default' });

export function loadContent(overrides = {}) {
  const files = Object.entries(modules).map(([path, data]) => ({
    path: path.replace(/^\/content\//, ''),
    data,
  }));
  const result = buildDatabase(files);
  applyOverrides(result.db, overrides);
  return result;
}
