import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Local API origin the dev server proxies same-origin `/rpc` requests to.
const LOCAL_API_ORIGIN = 'http://localhost:3000';

export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        proxy: { '/rpc': LOCAL_API_ORIGIN },
    },
});
