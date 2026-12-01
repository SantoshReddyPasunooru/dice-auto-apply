let authToken = localStorage.getItem('authToken') || '';

function withAuth(path) {
  const url = new URL(path, window.location.origin);
  if (authToken && !url.searchParams.has('auth')) url.searchParams.set('auth', authToken);
  return `${url.pathname}${url.search}`;
}

async function request(path, { method = 'GET', json, body, headers } = {}) {
  const init = { method, headers: { ...(headers || {}) } };
  if (authToken) init.headers.Authorization = `Bearer ${authToken}`;
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  } else if (body) {
    init.body = body;
  }
  const response = await fetch(withAuth(path), init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || response.statusText || 'Request failed');
  return data;
}

async function postProgress(path, json, onEvent) {
  const init = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  };
  if (authToken) init.headers.Authorization = `Bearer ${authToken}`;
  init.body = JSON.stringify(json);
  const response = await fetch(withAuth(path), init);
  const type = String(response.headers.get('content-type') || '');
  if (!type.includes('ndjson') || !response.body) {
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status === 'error') {
      throw new Error(data.error || data.message || response.statusText || 'Request failed');
    }
    onEvent?.(data);
    return data;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let last = {};
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      last = event;
      onEvent?.(event);
    }
  }
  if (buffer.trim()) {
    last = JSON.parse(buffer);
    onEvent?.(last);
  }
  if (last.status === 'error') {
    throw new Error(last.error || 'Could not create the new resume. Try Optimize resume again.');
  }
  return last;
}

export const api = {
  setAuthToken(token) {
    authToken = token || '';
    if (authToken) localStorage.setItem('authToken', authToken);
    else localStorage.removeItem('authToken');
  },
  getAuthToken() {
    return authToken;
  },
  get: (path) => request(path),
  post: (path, json) => request(path, { method: 'POST', json }),
  postProgress: (path, json, onEvent) => postProgress(path, json, onEvent),
  put: (path, json) => request(path, { method: 'PUT', json }),
  delete: (path) => request(path, { method: 'DELETE' }),
  postForm: (path, body) => request(path, { method: 'POST', body }),
  streamUrl: (feature) => withAuth(`/api/stream/${feature}`),
  workflowScreenshotUrl: (company, threadId) => withAuth(
    `/api/companies/${encodeURIComponent(company)}/workflow/screenshot?thread=${encodeURIComponent(threadId)}`,
  ),
  reportScreenshotUrl: (runId) => withAuth(`/api/reports/runs/${encodeURIComponent(runId)}/screenshot`),
};
