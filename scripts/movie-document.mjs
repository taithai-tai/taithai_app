// Resolve hosted URLs before the browser preloads assets. The source documents still open from disk.
export function hostedMovieDocument(html) {
  return html.replace(/\b(href|src)="([^"$]+)"/g, (attribute, name, url) => {
    let target = url;
    if (url.startsWith('./assets/')) target = '/movie-memory-assets/' + url.slice('./assets/'.length);
    else if (/^\.\/[\w-]+\.css(?:\?|$)/.test(url)) target = '/movie-memory-assets/' + url.slice(2);
    else if (url.startsWith('../assets/')) target = '/assets/' + url.slice('../assets/'.length);
    else if (url === '../') target = '/';
    else if (/^\.\/[\w-]+\.html$/.test(url)) {
      const page = url.slice(2, -5);
      target = page === 'index' ? '/Movie-Memory/' : '/Movie-Memory/' + page + '/';
    }
    return name + '="' + target + '"';
  });
}
