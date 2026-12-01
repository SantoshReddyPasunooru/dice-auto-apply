import { api } from './client';

export const agentRunsApi = {
  list(profileEmail, limit = 50) {
    const query = new URLSearchParams({ limit: String(limit) });
    if (profileEmail) query.set('profileEmail', profileEmail);
    return api.get(`/api/agent-runs?${query.toString()}`);
  },
  create(payload) { return api.post('/api/agent-runs', payload); },
  requestApproval(id, profileEmail, action) { return api.post(`/api/agent-runs/${id}/approval-request`, { profileEmail, action }); },
  approve(id, profileEmail, action) { return api.post(`/api/agent-runs/${id}/approve`, { profileEmail, action }); },
  verify(id, profileEmail, evidence) { return api.post(`/api/agent-runs/${id}/verify`, { profileEmail, ...evidence }); },
  complete(id, profileEmail, summary) { return api.post(`/api/agent-runs/${id}/complete`, { profileEmail, ...summary }); },
  pause(id, profileEmail) { return api.post(`/api/agent-runs/${id}/pause`, { profileEmail }); },
  resume(id, profileEmail) { return api.post(`/api/agent-runs/${id}/resume`, { profileEmail }); },
  cancel(id, profileEmail, reason) { return api.post(`/api/agent-runs/${id}/cancel`, { profileEmail, reason }); },
  tools() { return api.get('/api/agent-tools'); },
};
