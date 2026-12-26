import { DEFAULT_API_URL } from '@SCOPE/utils';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        proxy: { '/rpc': new URL(DEFAULT_API_URL).origin },
    },
});
