import { createRoot } from 'react-dom/client';
import { AdminApp } from './AdminApp.tsx';
import './admin.css';

const root = document.getElementById('root');
if (root === null) throw new Error('Élément #root absent');
createRoot(root).render(<AdminApp />);
