const pending=new Map(),active=new Set();let timer;
function limit(){const value=Number(process.env.APPLICATION_BROWSER_CONCURRENCY||2);if(!Number.isInteger(value)||value<1||value>4)throw new Error('APPLICATION_BROWSER_CONCURRENCY must be 1–4');return value;}
function drain(){clearTimeout(timer);for(const [id,item] of pending){if(active.size>=limit())break;pending.delete(id);if(item.isStopped())continue;try{active.add(id);const child=item.launch();if(!child){active.delete(id);continue;}let finished=false;const done=()=>{if(finished)return;finished=true;active.delete(id);queueMicrotask(drain);};child.once('exit',done);child.once('error',done);}catch(error){active.delete(id);item.onError(error);}}
 if(pending.size)timer=setTimeout(drain,500);}
export function scheduleApplicationWorker(id,launch,{isStopped=()=>false,onQueued=()=>{},onError=()=>{}}={}){if(active.has(id)||pending.has(id))return;pending.set(id,{launch,isStopped,onError});if(active.size>=limit())onQueued();drain();}
