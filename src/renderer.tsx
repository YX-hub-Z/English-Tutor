import { createRoot } from 'react-dom/client';
import App, { StandaloneReport, StandaloneWordlist } from './App';
import './index.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root container not found');
}

const view = new URLSearchParams(window.location.search).get('view');

if (view === 'wordlist') {
  createRoot(container).render(<StandaloneWordlist />);
} else if (view === 'report') {
  createRoot(container).render(<StandaloneReport />);
} else {
  createRoot(container).render(<App />);
}
