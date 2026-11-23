import {getDb} from '../db/database.js';
function db(){const d=getDb();d.exec('CREATE TABLE IF NOT EXISTS application_review_notes(run_id INTEGER,label TEXT,reason TEXT,PRIMARY KEY(run_id,label))');return d;}
export function splitApplicationIssues(issues,fields){const deferred=[],blocking=[];for(const issue of issues){const field=fields.find(field=>field.label===issue.label);if(field?.required===false && !/invalid|website marks|validation/i.test(issue.reason||'') && !['file','calendar-date'].includes(field.type))deferred.push(issue);else blocking.push(issue);}return {deferred,blocking};}
export function saveReviewNotes(id,notes){for(const note of notes)db().prepare('INSERT INTO application_review_notes VALUES (?,?,?) ON CONFLICT(run_id,label) DO UPDATE SET reason=excluded.reason').run(id,note.label,note.reason);}
export function reviewNotes(id){return db().prepare('SELECT label,reason FROM application_review_notes WHERE run_id=?').all(id);}
