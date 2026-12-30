# Screenshots

Capture with the server running (`npm start`) and any system Chrome/Chromium:

```bash
node scripts/screenshots.mjs
```

It drives the real product (landing cascade, login, workspace, run a cascade,
mobile views), writes eight PNGs here, and fails loudly on console errors.
It could not run in the overnight build environment — see DEVELOPMENT_LOG.md.
