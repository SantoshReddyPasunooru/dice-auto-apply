import {createHash} from 'node:crypto';
import {getDb} from '../db/database.js';
import {performanceFlags,timed} from './applicationPerformance.js';
export function resolutionCacheKey({run,field,context,intended,kind}){return createHash('sha256').update(JSON.stringify({version:1,model:process.env.APPLICATION_AGENT_MODEL||process.env.STAGE_ONE_VISION_MODEL,prompt:'context-v1',customer:run.email,job:run.job_url,field:{id:field.id,label:field.label,record:field.recordBinding,options:field.options},context,intended,kind})).digest('hex');}
function db(){const d=getDb();d.exec('CREATE TABLE IF NOT EXISTS application_resolution_cache(cache_key TEXT PRIMARY KEY,customer TEXT,result TEXT,created_ms INTEGER)');return d;}
export async function cachedContextChoice(args,resolve){
 if(!performanceFlags().cache)return resolve();
 const key=resolutionCacheKey(args),row=db().prepare('SELECT result,created_ms FROM application_resolution_cache WHERE cache_key=? AND customer=?').get(key,args.run.email);
 if(row && Date.now()-row.created_ms<24*3600000)return JSON.parse(row.result);
 const result=await timed('resolver.model_mapping',resolve);
 if(result!=null)db().prepare('INSERT INTO application_resolution_cache VALUES (?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET result=excluded.result,created_ms=excluded.created_ms').run(key,args.run.email,JSON.stringify(result),Date.now());
 return result;
}

export function storeContextChoice(args,result){if(!performanceFlags().cache || result==null)return;const key=resolutionCacheKey(args);db().prepare('INSERT INTO application_resolution_cache VALUES (?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET result=excluded.result,created_ms=excluded.created_ms').run(key,args.run.email,JSON.stringify(result),Date.now());}
