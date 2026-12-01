import { migrationReadiness } from '../services/migrationReadinessService.js';

export function readiness(req, res) {
  res.set('Cache-Control', 'no-store');
  res.json(migrationReadiness());
}
