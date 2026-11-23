import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';import {scheduleApplicationWorker} from '../src/services/applicationWorkerQueue.js';
test('worker queue caps browser workers, starts queued customers automatically and skips stopped work',async()=>{
 process.env.APPLICATION_BROWSER_CONCURRENCY='1';const first=new EventEmitter(),second=new EventEmitter();const starts=[];let stopped=false,queued=0;
 scheduleApplicationWorker(1,()=>{starts.push(1);return first;});
 scheduleApplicationWorker(2,()=>{starts.push(2);return second;},{onQueued:()=>queued++});
 scheduleApplicationWorker(3,()=>{starts.push(3);return new EventEmitter();},{isStopped:()=>stopped});
 assert.deepEqual(starts,[1]);assert.equal(queued,1);stopped=true;first.emit('exit',0);await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(starts,[1,2]);second.emit('exit',0);await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(starts,[1,2]);delete process.env.APPLICATION_BROWSER_CONCURRENCY;
});
