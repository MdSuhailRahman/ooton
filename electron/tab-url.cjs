function isTabURL(value, allowLocal = false) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol)) return !url.username && !url.password;
    if (url.protocol === 'blob:') return /^(https?:\/\/|null\/)/i.test(url.pathname);
    if (url.protocol === 'file:') return allowLocal && !url.host && /\.(?:html?|xhtml)$/i.test(url.pathname);
    return value === 'about:blank' || /^data:text\/html(?:;[^,]*)?,/i.test(value);
  } catch { return false; }
}
module.exports = { isTabURL };
