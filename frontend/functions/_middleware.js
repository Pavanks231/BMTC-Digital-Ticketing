import { pageInfo } from '../src/site.mjs';

export async function onRequest({request, next}) {
  const url = new URL(request.url);
  if (url.protocol === 'http:' && !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) {
    url.protocol = 'https:';
    return Response.redirect(url.href, 308);
  }
  const response = await next();
  if (url.pathname.startsWith('/api/') || !response.headers.get('content-type')?.includes('text/html')) return response;
  const {title, description, found, key} = pageInfo(url.pathname);
  const headers = new Headers(response.headers);
  headers.set('Strict-Transport-Security','max-age=31536000');
  headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  headers.set('X-Content-Type-Options','nosniff');
  if (!['/', '/privacy', '/terms'].includes(key)) headers.set('X-Robots-Tag','noindex');
  const html = new Response(response.body, {status:found ? response.status : 404, headers});
  if (request.method === 'HEAD') return html;
  const meta = content => ({element(el) { el.setAttribute('content',content); }});
  return new HTMLRewriter()
    .on('title',{element(el) { el.setInnerContent(title); }})
    .on('meta[property="og:title"]',meta(title))
    .on('meta[name="description"]',meta(description))
    .on('meta[property="og:description"]',meta(description))
    .on('meta[property="og:image"]',meta(url.origin + '/social.jpg'))
    .on('meta[property="og:url"]',meta(url.origin + (found ? key : '/')))
    .transform(html);
}
