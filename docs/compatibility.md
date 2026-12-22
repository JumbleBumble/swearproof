# Runtime compatibility

## Node.js and CommonJS

The package currently ships ESM with TypeScript declarations and targets Node.js 18 or newer. Treat the engine floor as compatibility, not an upstream support promise. For production use a maintained Node.js LTS line (22, 24 or 26 as of December 2026; see the [Node.js release schedule](https://nodejs.org/en/about/previous-releases)). Use Node.js 24 for development. Node 18 and 20 are end-of-life.

```ts
import { Swearproof } from 'swearproof';
```

A CommonJS application can load the ESM package using asynchronous dynamic import. Direct `require('swearproof')` is not exposed by the package export map.

```js
async function createDetector() {
    const { Swearproof } = await import('swearproof');
    return new Swearproof({ blockedWords: ['example'] });
}
```

Dynamic import was verified from CommonJS on Node 18, 20, 22 and 26. A temporary CommonJS compilation also matched the ESM build on eleven representative text/fragment comparisons, but loading both independent builds produced distinct Swearproof constructor identities. Shipping dual builds would require export/declaration resolution tests, package-identity decisions and maintenance of two runtime graphs. The initial package remains ESM-only rather than promising direct require support.

## Browser and bundler evaluation

The library itself does not import Node built-ins. It relies on modern JavaScript, Unicode property escapes, normalization, `Intl.Segmenter` (including when importing the package root), `TextDecoder` for encoded text, and the runtime dependencies.

A local client-production build using Vite 8.4.2, ES2022 target, successfully bundled the package's root import. The bundled code ran keyword detection, censoring, fragment matching, orientation, bidi and encoded-text checks in a browser-like isolated JavaScript context without Node require or process globals. The same bundle subsequently passed these checks in a real headless Chromium 158.0.8127.0 session. This establishes a tested browser/bundler combination, not a cross-browser support guarantee. Other bundlers, browser engines and older web runtimes have not been tested.

The package marks its own modules as side-effect-free for bundlers: module initialization constructs local maps and helper objects and there are no side-effect-only source imports. In an earlier development bundle measurement, importing only SWEARPROOF_LIMITS built a 1,178-byte minified asset, versus 196,427 bytes for the full detector test. The full bundle was approximately 71.31 kB gzipped as reported by Vite. A fresh native-only detector bundle with two additional alias checks built a 158.00 kB minified asset (62.06 kB gzipped) using the same Vite and ES2022 target and passed the same headless Chromium operations plus the alias checks. Sizes vary by bundler, target and application. Runtime dependencies are installed separately by npm rather than embedded in the published library tarball.

The package does not promise support for edge runtimes, React Native, or all browser environments. Test in the actual target. The runtime uses only the `bidi-js` and `confusables` direct dependencies (with `require-from-string` transitively).

## Distribution and release policy

The npm package contains built ESM, declarations, their maps, the corresponding TypeScript sources, consumer examples and public documentation. Source and declaration map targets are checked in the installed package. Import through the package root; internal source files are not exported API entry points.

Swearproof starts at 0.1.0 and follows [semantic versioning](https://semver.org/). Breaking changes may occur in the 0.x series; document them in release notes. Stable 1.0 support and any direct CommonJS export require an explicit release decision.
