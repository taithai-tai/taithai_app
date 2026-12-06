import path from 'node:path';
import { access, readFile, readdir } from 'node:fs/promises';

export async function verifyBuiltPages(output) {
  const pages=['Movie-Memory','S','Bangkok Doctor Plan','support/inbox','ACE/contact','linktree'];
  const routes=await readdir(path.join(output,'Movie-Memory'),{withFileTypes:true});
  pages.push(...routes.filter(entry=>entry.isDirectory()).map(entry=>'Movie-Memory/'+entry.name));
  const assets=new Set(['/assets/pdfjs/pdf.min.mjs','/assets/pdfjs/pdf.worker.min.mjs','/robots.txt','/sitemap.xml']);
  for(const page of pages) {
    const html=await readFile(path.join(output,page,'index.html'),'utf8');
    for(const match of html.matchAll(/<(script|img|link)\b([^>]*?)>/gi)) {
      const tag=match[2];
      if(match[1].toLowerCase()==='link' && !/rel=["'](?:stylesheet|icon|manifest|apple-touch-icon)["']/i.test(tag)) continue;
      const value=tag.match(/(?:src|href)=["']([^"']+)["']/)?.[1];
      if(!value || /[<>{}$]/.test(value))continue;
      const url=new URL(value,'https://build.invalid/'+page+'/');
      if(url.origin==='https://build.invalid' && !url.pathname.endsWith('/'))assets.add(decodeURIComponent(url.pathname));
    }
  }
  for(const address of assets) {
    try { await access(path.join(output,address)); }
    catch { throw new Error('Missing asset in production build: '+address); }
  }
  console.log('Verified '+pages.length+' built pages and '+assets.size+' local assets');
}
