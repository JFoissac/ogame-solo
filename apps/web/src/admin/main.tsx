import { createRoot } from 'react-dom/client';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import { AdminApp } from './AdminApp.tsx';
import './admin.css';

const root = document.getElementById('root');
if (root === null) throw new Error('Élément #root absent');
createRoot(root).render(<AdminApp />);
