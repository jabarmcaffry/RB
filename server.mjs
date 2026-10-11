import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import handler from 'serve-handler';

const publicDirectory = fileURLToPath(new URL('./build/client/', import.meta.url));
if (!existsSync(`${publicDirectory}/index.html`)) {
  throw new Error('Production build missing. Run npm run build before starting.');
}

const port = Number(process.env.PORT || 3000);
const server = createServer((request, response) => {
  handler(request, response, {
    public: publicDirectory,
    cleanUrls: false,
    directoryListing: false,
    rewrites: [{ source: '**', destination: '/index.html' }],
  }).catch(error => {
    console.error(error);
    if (!response.headersSent) response.writeHead(500);
    response.end('Internal server error');
  });
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Production server listening on port ${port}`);
});
