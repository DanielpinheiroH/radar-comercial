import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
const envDir = fileURLToPath(new URL('..', import.meta.url));
export default defineConfig(({ mode }) => {
  const isolated=process.env.RADAR_SKIP_ENV_FILE==='1';
  const env = isolated ? process.env : loadEnv(mode, envDir, '');
  const port = Number(env.PORT || 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválida para o backend.');
  const configuredHost = env.HOST || '127.0.0.1';
  const host = ['0.0.0.0', '::'].includes(configuredHost) ? '127.0.0.1' : configuredHost;
  const devHost = env.DEV_SERVER_HOST || '127.0.0.1';
  const origins = (env.CORS_ORIGINS || 'http://localhost:5174').split(',').map(value => value.trim());
  if (origins.some(value => { try { return new URL(value).origin !== value; } catch { return true; } })) throw new Error('CORS_ORIGINS deve conter origens explícitas.');
  return {
  plugins: [react(), tailwindcss(), {
    name: 'canonical-local-origin',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.method === 'GET' && request.headers.host === '127.0.0.1:5174' && request.headers.accept?.includes('text/html')) {
          response.writeHead(302, { Location: `http://localhost:5174${request.url?.startsWith('/') ? request.url : '/'}` });
          response.end();
          return;
        }
        next();
      });
    },
  }],
  envDir:isolated?false:envDir,
  server: {
    host: devHost, port: 5174, strictPort: true,
    cors: {
      origin: origins, credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-Radar-CSRF'],
    },
    proxy: {
      '/api': {
        target: `http://${host.includes(':') ? `[${host}]` : host}:${port}`,
        // Preserve both /api and the browser's Origin for the backend CSRF check.
        changeOrigin: false,
        configure(proxy) {
          proxy.on('error', (_error, _request, response) => {
            if ('writeHead' in response && !response.headersSent) {
              response.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
              response.end(JSON.stringify({ error: 'Não foi possível conectar ao servidor. Tente novamente.' }));
            }
          });
        },
      },
    },
  },
  build: { rollupOptions: { output: { manualChunks: { 'react-vendor': ['react', 'react-dom', 'react-router-dom'] } } } },
  };
});
