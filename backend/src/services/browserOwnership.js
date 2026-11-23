import {browserCommandError} from './browserCommandError.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { config } from '../config/index.js';

// Cross-process ownership, shared by sign-in, form actions and observation.
// A dead owner is reclaimed; an expired clock alone never steals a live browser.
export function acquireBrowser(session, { directory = path.join(config.projectRoot, 'data', 'browser-owners') } = {}) {
  const key = createHash('sha256').update(session).digest('hex');
  const file = path.join(directory, key);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.mkdirSync(file, { mode: 0o700 });
      fs.writeFileSync(path.join(file, 'pid'), String(process.pid), { mode: 0o600 });
      let released=false;
      return () => {if(!released){released=true;fs.rmSync(file,{recursive:true,force:true});}};
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const reclaim=file+'.reclaim';
      try {fs.mkdirSync(reclaim,{mode:0o700});} catch {break;}
      try {
        let pid;
        try {pid=Number(fs.readFileSync(path.join(file,'pid'),'utf8'));}
        catch {
          // Another process may still be writing a new ownership record.
          if(fs.existsSync(file) && Date.now()-fs.statSync(file).mtimeMs>30000) {fs.rmSync(file,{recursive:true,force:true});continue;}
          break;
        }
        try {process.kill(pid,0);break;}
        catch(probe){if(probe.code!=='ESRCH')break;fs.rmSync(file,{recursive:true,force:true});}
      } finally {fs.rmSync(reclaim,{recursive:true,force:true});}
    }
  }
  throw Object.assign(new Error('The browser owner is busy; retry after the current bounded action.'), { code: 'BROWSER_BUSY', status: 409 });
}
export function withBrowserSync(session, action, { waitMs=8000 }={}) {
  if (!session || !/^(stage1|apply)-/.test(session)) return action();
  const deadline=Date.now()+waitMs;
  let release;
  while(!release) {
    try {release=acquireBrowser(session);} catch(error){if(error.code!=='BROWSER_BUSY'||Date.now()>=deadline)throw error;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,100);}
  }
  try { return action(); } finally { release(); }
}
export async function withBrowser(session, action) {
  if (!session || !/^(stage1|apply)-/.test(session)) return action();
  const deadline=Date.now()+8000;
  let release;
  while(!release) {
    try {release=acquireBrowser(session);} catch(error){if(error.code!=='BROWSER_BUSY'||Date.now()>=deadline)throw error;await new Promise(resolve=>setTimeout(resolve,100));}
  }
  try { return await action(); } finally { release(); }
}

const commands = new Map();
const cancelledSessions = new Set();
export function cancelBrowserCommands(session) {
  cancelledSessions.add(session);
  for(const controller of commands.get(session) || []) controller.abort();
}
export async function executeBrowserCommand(session, code, options={}) {
  const {beforeExecute,...commandOptions}=options;
  return withBrowser(session,async()=>{
    beforeExecute?.();
    if(cancelledSessions.has(session))throw new Error('Task stopped; queued browser command discarded');
    const controller=new AbortController();
    const active=commands.get(session) || new Set();active.add(controller);commands.set(session,active);
    try { return await promisify(execFile)('playwright-cli',[`-s=${session}`,'run-code',code],{timeout:20000,maxBuffer:16*1024*1024,...commandOptions,signal:controller.signal}); }
    catch(error){throw browserCommandError(error);}
    finally {active.delete(controller);if(!active.size)commands.delete(session);}
  });
}
