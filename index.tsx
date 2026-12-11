import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { FirebaseErrorBoundary } from './components/FirebaseErrorBoundary';

const rootElement = document.getElementById('root');
if (!rootElement) {
    throw new Error("Could not find root element to mount to");
}

// Disable accidental mouse-wheel value changes on all <input type="number"> fields while keeping page scroll smooth
document.addEventListener(
    'wheel',
    (event) => {
        const target = event.target;
        if (target instanceof HTMLInputElement && target.type === 'number') {
            target.blur();
        }
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && active.type === 'number') {
            active.blur();
        }
    },
    { capture: true, passive: false }
);

const root = ReactDOM.createRoot(rootElement);
root.render(
    <React.StrictMode>
        <FirebaseErrorBoundary>
            <App />
        </FirebaseErrorBoundary>
    </React.StrictMode>
);
