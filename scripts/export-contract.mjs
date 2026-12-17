import { writeFileSync } from 'node:fs';
const response = await fetch('http://127.0.0.1:4000/api/docs-json');
if (!response.ok) throw new Error('Start the API before exporting OpenAPI.');
const doc = await response.json();
writeFileSync('docs/openapi.json', JSON.stringify(doc, null, 2) + '\n');
console.log(`Exported ${Object.keys(doc.paths).length} API paths.`);
