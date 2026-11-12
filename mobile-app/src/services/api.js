export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://192.168.1.10:5000').replace(/\/$/, '');

export async function request(path, opts = {}, token = '') {
  const apiPath = path.startsWith('/api/') ? path : '/api' + path;
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
    ...(opts.headers || {})
  };
  
  const response = await fetch(API_URL + apiPath, { ...opts, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Request failed');
  }
  return data;
}

