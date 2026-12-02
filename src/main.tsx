import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import {
  applySettingsToDocument,
  loadPersistedAppSettings,
} from './context/AppStateContext.tsx';
import './index.css';

const systemPrefersDark =
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
applySettingsToDocument(loadPersistedAppSettings(), systemPrefersDark);

createRoot(document.getElementById('root')!).render(<App />);
