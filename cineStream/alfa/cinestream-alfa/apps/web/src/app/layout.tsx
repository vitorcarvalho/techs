import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Header } from '../components/header';
import './globals.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: 'Alfa',
  description: 'Portefólio de vídeo para escolas e criadores (fase alfa)',
};

// Sem maximumScale: o utilizador tem de poder ampliar (acessibilidade). viewportFit=cover + safe-area no CSS para o notch.
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#111114' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-PT">
      <body>
        <a href="#main" className="skip-link">
          Saltar para o conteúdo
        </a>
        <Providers>
          <Header />
          <main id="main" className="container" tabIndex={-1}>
            {children}
          </main>
        </Providers>
      </body>
    </html>
  );
}
