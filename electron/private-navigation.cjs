// Never retry a failed secure connection over plaintext. Loopback stays usable for local development.
function transportDecision(raw, method, resourceType) {
  const url = new URL(raw);
  if (url.username || url.password) return {cancel: true};
  if (url.protocol !== 'http:' && url.protocol !== 'ws:') return null;
  const host = url.hostname.replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' ||
      /^127\.\d+\.\d+\.\d+$/.test(host)) return null;
  if (url.protocol === 'http:' && method === 'GET' && resourceType === 'mainFrame') {
    url.protocol = 'https:';
    return {redirectURL: url.href};
  }
  return {cancel: true};
}

function cleanURL(value) {
  const url = new URL(value);
  if (!['https:','http:'].includes(url.protocol)) return null;
  url.username=''; url.password='';
  // Keep escaping, parameter order, fragments and signed query values as supplied.
  const kept=url.search.slice(1).split('&').filter(part=>{
    const name=new URLSearchParams(part).keys().next().value || '';
    return !/^(?:utm_.*|fbclid|gclid|si)$/i.test(name);
  });
  url.search=kept.join('&');
  return url.href;
}
module.exports={transportDecision, cleanURL};
