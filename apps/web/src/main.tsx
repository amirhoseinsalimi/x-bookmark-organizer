import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { setNonce } from 'get-nonce';
import '@fontsource-variable/inter';
import '@fontsource-variable/inter/wght-italic.css';
import '@fontsource-variable/vazirmatn';
import './theme/tokens.css';
import { App } from './App.tsx';

function readStyleNonce(): string | undefined {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="csp-style-nonce"]');
  const value = meta?.content?.trim();
  return value && value.length > 0 ? value : undefined;
}

const styleNonce = readStyleNonce();
if (styleNonce) {
  setNonce(styleNonce);
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
