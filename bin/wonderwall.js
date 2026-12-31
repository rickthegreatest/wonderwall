#!/usr/bin/env node
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) { console.error('Wonderwall needs Node 22.13 or newer: https://nodejs.org'); process.exit(1); }
const warn = process.emitWarning; process.emitWarning = (w, ...a) => { if ((a[0]?.type ?? a[0]) !== 'ExperimentalWarning') warn.call(process, w, ...a); };   // the built-in database still says it is new
await import('../src/start.js');
