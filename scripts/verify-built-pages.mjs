import path from 'node:path';
import { access, readFile, readdir } from 'node:fs/promises';

export async function verifyBuiltPages(output) {
  const files = await readdir(output, {recursive:true});
  const pages = files.filter(file => /\.html?$/i.test(file));
  const assets=new Set(['/assets/pdfjs/pdf.min.mjs','/assets/pdfjs/pdf.worker.min.mjs','/robots.txt','/sitemap.xml']);
  for(const page of pages) {
    const html=await readFile(path.join(output,page),'utf8');
    const ui = html.match(/<html\b[^>]*\bdata-ui="([a-z-]+)"/)?.[1];
    const sheet = ['arcade','lab','news'].includes(ui) ? 'extra' : ui;
    if (!ui || !html.includes('/assets/ui-base.css') || (ui !== 'home' && !html.includes('/assets/ui-'+sheet+'.css'))) {
      throw new Error('Missing Taithai UI in ' + page);
    }
    if ((['arcade','news','lab','chordly','tools','cinema','classic'].includes(ui) ||
        /^rust[/\\]|^support[/\\]track/.test(page)) && (!html.includes('/assets/ui-controls.js') || !html.includes('/assets/site-motion.js'))) {
      throw new Error('Missing appearance controls in ' + page);
    }
    for(const match of html.matchAll(/<(script|img|link)\b([^>]*?)>/gi)) {
      const tag=match[2];
      if(match[1].toLowerCase()==='link' && !/rel=["'](?:stylesheet|icon|manifest|apple-touch-icon)["']/i.test(tag)) continue;
      const value=tag.match(/(?:src|href)=["']([^"']+)["']/)?.[1];
      if(!value || /[<>{}$]/.test(value) || !/^https?:|^\/|^[^:#?]+(?:[?#]|$)/i.test(value))continue;
      const url=new URL(value, 'https://build.invalid/' + (page === 'a.html' ? 'a/' : page));
      if(url.origin==='https://build.invalid' && !url.pathname.endsWith('/'))assets.add(decodeURIComponent(url.pathname));
    }
  }
  // Check local fonts and artwork referenced only by the page stylesheets.
  for (const address of [...assets].filter(file => /^\/assets\/ui-[a-z-]+\.css$/.test(file))) {
    const css = await readFile(path.join(output, address), 'utf8');
    for (const [,file] of css.matchAll(/url\(\s*['"]?(\/assets\/[^'")?#\s]+)/g)) assets.add(decodeURIComponent(file));
  }
  for(const address of assets) {
    try { await access(path.join(output,address)); }
    catch { throw new Error('Missing asset in production build: '+address); }
  }
  console.log('Verified '+pages.length+' built pages and '+assets.size+' local assets');
}
