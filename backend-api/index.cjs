// Fișier de pornire pentru Hostinger (Entry file: backend-api/index.cjs).
// Hostinger încarcă fișierul de intrare cu require(); serverul e ES module,
// așa că acest fișier CommonJS doar îl încarcă prin import().

process.on('uncaughtException', (err) => {
    console.error('[inventory] Uncaught exception:', err);
});
process.on('unhandledRejection', (err) => {
    console.error('[inventory] Unhandled rejection:', err);
});

import('./server.js').catch((err) => {
    console.error('[inventory] Serverul nu a putut porni:', err);
    process.exitCode = 1;
});
