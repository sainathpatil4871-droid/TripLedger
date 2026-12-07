import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

// Load bundled @fontsource faces (font-display: swap) asynchronously so fonts never block first paint
void import('./fonts');
