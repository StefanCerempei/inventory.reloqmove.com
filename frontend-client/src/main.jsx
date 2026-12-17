import React from 'react';
import ReactDOM from 'react-dom/client';
// Fonturi găzduite local (aceleași ca pe app.reloqmove.com)
import '@fontsource-variable/bricolage-grotesque/opsz.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import App from './App.jsx';

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
