import { checkAppAccess } from '../../server-lib/site-app-gate.js';
import { applyAccessHeaders, isFunctionRequestPath, platformFunctionPath, privateError } from '../lib/access.js';

// Secondary copies never serve an app document during a settings outage.
// Use only the fixed public page addresses mirrored in netlify.toml. The
// primary host performs its own access check. API and asset requests,
// authorization errors and writes always retain the original response.
const movedPages = new Map([
  ['/Movie-Memory/', '/Movie-Memory/'],
  ['/Chordly/', '/Chordly/'],
  ['/Chordly/search/', '/Chordly/search/'],
  ['/Chordly/lookup/', '/Chordly/lookup/'],
  ['/S/', '/S/'],
  ['/QR%20Code%20Generator%20/', '/QR%20Code%20Generator%20/'],
  ['/QR%20Code%20Reader/', '/QR%20Code%20Reader/'],
  ['/Public%20Drive/', '/Public%20Drive/'],
  ['/Private%20Drive/', '/Private%20Drive/'],
  ['/temporary%20chat/', '/temporary%20chat/'],
  ['/Movie-Memory/account/', '/Movie-Memory/account/'],
  ['/Movie-Memory/add/', '/Movie-Memory/add/'],
  ['/Movie-Memory/dashboard/', '/Movie-Memory/dashboard/'],
  ['/Movie-Memory/game/', '/Movie-Memory/game/'],
  ['/Movie-Memory/install/', '/Movie-Memory/install/'],
  ['/Movie-Memory/movie/', '/Movie-Memory/movie/'],
  ['/Movie-Memory/posters/', '/Movie-Memory/posters/'],
  ['/Movie-Memory/profile/', '/Movie-Memory/profile/'],
  ['/Movie-Memory/recommendations/', '/Movie-Memory/recommendations/'],
  ['/Movie-Memory/review/', '/Movie-Memory/review/'],
  ['/Movie-Memory/rewatch/', '/Movie-Memory/rewatch/'],
  ['/Movie-Memory/settings/', '/Movie-Memory/settings/'],
  ['/Movie-Memory/tutorial/', '/Movie-Memory/tutorial/'],
  ['/Movie%20Memory/', '/Movie-Memory/'],
  ['/URL%20Shortener/', '/S/'],
  ['/QR%20Code%20Generator/', '/QR%20Code%20Generator%20/'],
  ['/Movie%20Memory/game.html', '/Movie-Memory/game/'],
  ['/Movie%20Memory/dashboard.html', '/Movie-Memory/dashboard/'],
  ['/Movie%20Memory/recommendations.html', '/Movie-Memory/recommendations/'],
  ['/Movie%20Memory/install.html', '/Movie-Memory/install/'],
  ['/Movie%20Memory/tutorial.html', '/Movie-Memory/tutorial/'],
  ['/Movie%20Memory/settings.html', '/Movie-Memory/settings/'],
  ['/Movie%20Memory/profile.html', '/Movie-Memory/profile/'],
]);
async function movedPage(request, url, response) {
  if (response.status !== 503 || !['GET','HEAD'].includes(request.method)) return;
  const path = url.pathname;
  const slug = path.match(/^\/Chordly\/song\/([a-z0-9][a-z0-9_-]{0,180})\/?$/i);
  const target = movedPages.get(path) || movedPages.get(path + '/') || (slug && '/Chordly/song/' + slug[1] + '/');
  if (!target) return;
  if ((await response.clone().json().catch(() => null))?.error !== 'APP_SETTINGS_UNAVAILABLE') return;
  const destination = new URL(target, 'https://taithai.app');
  for (const [key, value] of url.searchParams) {
    if (/^(?:id|movie|movieId|viewing|viewingId|uid|username|lang|q|query|search|artist|song|tab|title|year)$/.test(key)) {
      destination.searchParams.append(key, value);
    }
  }
  return new Response(null, { status:302, headers:{
    'Location':destination.href, 'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer',
    'X-Robots-Tag':'noindex, nofollow', 'Netlify-CDN-Cache-Control':'no-store'
  }});
}

// Keep this uncached and before the CDN. Do not enable Netlify Split Testing:
// Netlify skips Edge Functions for split-tested sites, bypassing access checks.
export function createNetlifyAppGate({checkAccess=checkAppAccess}={}) {
  return async (request,context)=>{
    const url=new URL(request.url);
    if(platformFunctionPath(url.pathname))return privateError('NOT_FOUND',404);
    try {
      const access=await checkAccess(request);
      if(access.response) {
        const redirect = await movedPage(request, url, access.response);
        return redirect || applyAccessHeaders(access.response,{},url.pathname);
      }
      // Continuing without context.next keeps long Node operations outside the
      // Edge40s header deadline. Node wrappers repeat authorization and headers.
      if(isFunctionRequestPath(url.pathname))return undefined;
      return applyAccessHeaders(await context.next(),access.headers,url.pathname);
    } catch {return privateError('APP_SETTINGS_UNAVAILABLE');}
  };
}
export default createNetlifyAppGate();
