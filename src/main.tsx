import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { bootstrapTheme } from './theme/theme';
import { coreSpiritAlertService } from './services/coreSpirit/coreSpiritAlertService';

// TradingCoreOS is an interactive trading terminal. Keep the browser on the
// fast path: avoid React development double-mounts and mark the document so
// the CSS performance layer can remove expensive visual work.
document.documentElement.dataset.tcoFast = '1';
bootstrapTheme();
// Alert delivery belongs to the application lifetime, not a mounted chart/session.
coreSpiritAlertService.start();

createRoot(document.getElementById('root')!).render(<App />);
