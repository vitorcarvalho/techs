import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const apiForDev = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/** @type {import('next').NextConfig} */
const config = {
  output: 'standalone',
  outputFileTracingRoot: root,
  turbopack: { root },
  transpilePackages: ['@cs/contracts', '@cs/client'],
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [
      // No App Router uma pasta começada por `@` é um parallel route; servimos /@handle a partir de /u/handle.
      { source: '/@:handle', destination: '/u/:handle' },
      // Só para desenvolvimento local sem Caddy. Na VM o Caddy encaminha /api/v1 para a API antes de chegar aqui.
      { source: '/api/v1/:path*', destination: `${apiForDev}/api/v1/:path*` },
    ];
  },
};

export default config;
