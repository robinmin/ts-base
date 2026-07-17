import { config } from '@SCOPE/config';
import { handleRequest } from './handler';

export { handleRequest } from './handler';

const server = Bun.serve({
    port: config.port,
    fetch: handleRequest,
});

console.info(`Server running at http://localhost:${server.port}`);
