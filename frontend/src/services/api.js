import axios from 'axios';

// Browser builds keep session requests on the same origin. Native builds can
// supply a public HTTPS endpoint, never a credential-bearing URL.
const endpoint = import.meta.env.VITE_API_BASE_URL || '/api';
if (!/^\/(?!\/)[a-z0-9/_-]*$/i.test(endpoint)) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid public API endpoint');
  }
}
const api = axios.create({
  baseURL: endpoint,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

export default api;
