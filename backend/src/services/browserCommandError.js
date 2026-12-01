// Never render command arguments: they may contain serialized code or credentials.
export function browserCommandError(error){
 const output=String(error.stdout||'')+'\n'+String(error.stderr||'');
 const block=output.match(/### Error\s*\n([\s\S]*?)(?=\n###|$)/)?.[1];
 const reason=block?.split('\n').map(line=>line.trim()).find(line=>line && !line.startsWith('at '));
 if(reason && /decision page changed; no (?:action|navigation) executed/i.test(reason))return Object.assign(new Error('The application page changed before the action ran.'),{code:'AGENT_STALE',status:409});
 if(reason && /identity does not match|not the selected employer|target.*closed|browser.*closed|timeout|timed out|page.*changed/i.test(reason))return new Error('Browser check paused: '+reason.slice(0,350));
 if(error.killed||error.code==='ETIMEDOUT')return new Error('Browser check timed out. The task needs a fresh page observation before continuing.');
 return new Error('Browser check could not complete. Recheck the customer Chrome session; no sign-in failure is confirmed.');
}
