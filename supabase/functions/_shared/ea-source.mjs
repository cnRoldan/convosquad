export const EA_API_ROOT = 'https://proclubs.ea.com/api/fc/';
// EA's public JSON service resets requests made with default server user agents.
// A browser-compatible agent, verified against the request supplied from its website,
// is sufficient; device hints and authentication are not required.
export const EA_HEADERS = {
  Accept: 'application/json', 'Content-Type': 'application/json', Referer: 'https://www.ea.com/',
  'User-Agent': 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36',
};
