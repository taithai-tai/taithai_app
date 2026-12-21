// Same small, self-hosted font subsets in the local server and production build.
export const portalFonts = new Map();
for (const [family, subset] of [['nunito', 'latin'], ['noto-sans-thai', 'thai']]) {
  const source = 'node_modules/@fontsource-variable/' + family;
  portalFonts.set('/assets/fonts/' + family + '.woff2', source + '/files/' + family + '-' + subset + '-wght-normal.woff2');
  portalFonts.set('/assets/fonts/' + family + '-license.txt', source + '/LICENSE');
}
