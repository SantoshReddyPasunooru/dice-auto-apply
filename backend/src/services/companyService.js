import { readJson } from '../lib/files.js';
import * as dataService from './dataService.js';

export function applicableNames() {
  const database = readJson(dataService.paths.companyDb, null);
  if (database && typeof database === 'object') {
    const names = Object.values(database)
      .filter((item) => item && typeof item === 'object' && item.name && (item.status || 'active') === 'active')
      .map((item) => item.name)
      .sort((a, b) => a.localeCompare(b));
    if (names.length) return names;
  }
  const fallback = readJson(dataService.paths.companies, []);
  return Array.isArray(fallback) ? fallback : [];
}

export function companyGroups() {
  const available = applicableNames();
  const availableSet = new Set(available);
  const database = readJson(dataService.paths.companyDb, {});
  const supported = new Set(
    Object.values(database)
      .filter((item) => item && typeof item === 'object' && availableSet.has(item.name) && item.ats !== 'generic')
      .map((item) => item.name),
  );
  const groups = {
    FAANG: ['Meta', 'Amazon', 'Apple', 'Netflix', 'Google'],
    MANGOS: ['Meta', 'Anthropic', 'NVIDIA', 'Google', 'OpenAI', 'SpaceX'],
    'All Configured': available,
  };
  return Object.fromEntries(Object.entries(groups).map(([name, companies]) => [name, {
    members: companies,
    available: companies.filter((company) => availableSet.has(company)),
    auto_apply: companies.filter((company) => supported.has(company)),
  }]));
}
