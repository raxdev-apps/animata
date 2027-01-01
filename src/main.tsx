import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

window.RXL?.part(0.55);
createRoot(document.getElementById('root')!).render(<App />);
