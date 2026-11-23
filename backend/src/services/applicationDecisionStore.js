import {recoverApplicationTimings} from './applicationPerformance.js';
import {getDb} from '../db/database.js';
function db(){const d=getDb();d.exec(`CREATE TABLE IF NOT EXISTS application_agent_decisions(id INTEGER PRIMARY KEY,run_id INTEGER,phase TEXT,page_key TEXT,revision TEXT,candidate_id TEXT,action TEXT,target TEXT,card TEXT,state TEXT DEFAULT 'proposed',result TEXT,source TEXT,model TEXT,cost REAL,tokens INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS application_agent_pending(run_id INTEGER PRIMARY KEY,phase TEXT,started_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS application_agent_budgets(run_id INTEGER PRIMARY KEY,started_at INTEGER,decisions INTEGER DEFAULT 0,cost REAL DEFAULT 0,unknown_cost_calls INTEGER DEFAULT 0);`);return d;}
export function agentLimits(env=process.env){const positive=(key,fallback)=>{const value=Number(env[key] ?? fallback);if(!Number.isFinite(value)||value<=0)throw new Error('Invalid positive decision budget: '+key);return value;};return {maxActions:positive('APPLICATION_AGENT_MAX_ACTIONS',250),maxMs:positive('APPLICATION_AGENT_MAX_MINUTES',60)*60000,maxCost:positive('APPLICATION_AGENT_MAX_COST_USD',2),maxUnknownCostCalls:positive('APPLICATION_AGENT_MAX_UNPRICED_CALLS',150)};}
export function checkAgentBudget(id,limits=agentLimits(),now=Date.now()){
 const d=db();d.prepare('INSERT OR IGNORE INTO application_agent_budgets(run_id,started_at) VALUES (?,?)').run(id,now);const b=d.prepare('SELECT * FROM application_agent_budgets WHERE run_id=?').get(id);
 if(b.decisions>=limits.maxActions)throw new Error('Decision action limit reached; pause and review before continuing.');
 if(now-b.started_at>=limits.maxMs)throw new Error('Decision time limit reached; pause and review before continuing.');
 if(b.cost>=limits.maxCost || b.unknown_cost_calls>=limits.maxUnknownCostCalls)throw new Error('Decision model-spend limit reached (including unpriced calls); pause and review.');
 return b;
}
export function recordAgentDecision(id,{phase,pageKey,revision,candidate,card,source,model,usage,reserved=false}){
 const d=db();const cost=Number.isFinite(usage?.cost)?usage.cost:null;
 d.prepare('UPDATE application_agent_budgets SET decisions=decisions+1,cost=cost+?,unknown_cost_calls=unknown_cost_calls+? WHERE run_id=?').run(cost||0,reserved?(cost===null?0:-1):(['model','shadow','model_error'].includes(source)&&cost===null?1:0),id);
 const row=d.prepare('INSERT INTO application_agent_decisions(run_id,phase,page_key,revision,candidate_id,action,target,card,source,model,cost,tokens) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id').get(id,phase,pageKey,revision,candidate?.id||null,candidate?.action||null,candidate?.label||null,JSON.stringify(card),source,model||null,cost,usage?.total_tokens||null);
 return row.id;
}
export function finishAgentDecision(id,state,result){db().prepare('UPDATE application_agent_decisions SET state=?,result=? WHERE id=?').run(state,String(result||'').slice(0,700),id);}
export function agentDecisionHistory(id,limit=12){return db().prepare('SELECT id,phase,action,target,card,state,result,source,model,cost,created_at FROM application_agent_decisions WHERE run_id=? ORDER BY id DESC LIMIT ?').all(id,limit).reverse().map(row=>({...row,card:JSON.parse(row.card)}));}
export function failedAgentActions(id,pageKey){return db().prepare("SELECT action,target,count(*) AS attempts FROM application_agent_decisions WHERE run_id=? AND page_key=? AND state IN ('failed','interrupted') GROUP BY action,target").all(id,pageKey);}
export function recoverInterruptedAgentDecisions(id){recoverApplicationTimings(id);db().prepare('DELETE FROM application_agent_pending WHERE run_id=?').run(id);db().prepare("UPDATE application_agent_decisions SET state='interrupted',result='Backend restarted; inspect the live result before retrying.' WHERE run_id=? AND state='executing'").run(id);}

export function beginAgentAnalysis(id,phase){db().prepare('UPDATE application_agent_budgets SET unknown_cost_calls=unknown_cost_calls+1 WHERE run_id=?').run(id);db().prepare('INSERT INTO application_agent_pending(run_id,phase) VALUES (?,?) ON CONFLICT(run_id) DO UPDATE SET phase=excluded.phase,started_at=CURRENT_TIMESTAMP').run(id,phase);}
export function endAgentAnalysis(id){db().prepare('DELETE FROM application_agent_pending WHERE run_id=?').run(id);}
export function pendingAgentAnalysis(id){return db().prepare('SELECT phase,started_at FROM application_agent_pending WHERE run_id=?').get(id)||null;}

export function cancelAgentDecisions(id){db().prepare('DELETE FROM application_agent_pending WHERE run_id=?').run(id);db().prepare("UPDATE application_agent_decisions SET state='cancelled',result='Task stopped; no queued action may execute.' WHERE run_id=? AND state IN ('proposed','executing')").run(id);}
export function claimAgentRecovery(id,pageKey,field,answer){const d=db();d.exec('CREATE TABLE IF NOT EXISTS application_agent_recoveries(run_id INTEGER,page_key TEXT,field TEXT,answer TEXT,attempts INTEGER,PRIMARY KEY(run_id,page_key,field,answer))');return d.prepare('INSERT INTO application_agent_recoveries VALUES (?,?,?,?,1) ON CONFLICT(run_id,page_key,field,answer) DO UPDATE SET attempts=attempts+1 WHERE attempts<3 RETURNING attempts').get(id,pageKey,field,answer)?.attempts || 0;}

export function settleAuthenticationDecisions(id,verified,reason){db().prepare("UPDATE application_agent_decisions SET state=?,result=? WHERE run_id=? AND phase='authentication' AND state='awaiting_result'").run(verified?'verified':'failed',reason,id);}
