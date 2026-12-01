import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DICE_PROJECT_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'monitor-capture-'));
process.env.DICE_DB_PATH = path.join(process.env.DICE_PROJECT_ROOT, 'app.db');
const { captureStageOneMonitor, monitorStatus } = await import('../src/services/stageOneMonitor.js');
const run = {id: 1, batch_session: 'stage1-test', job_url: 'https://example.myworkdayjobs.com/job'};
test('Google capture classifies provider and offers no employer actions; failures clear available actions', async () => {
  await captureStageOneMonitor({run, runCli: (args) => {
    new Function('return (' + args.at(-1) + ')');
    return {status:0,stdout:'### Result\n'+JSON.stringify({image:Buffer.from('test').toString('base64'),host:'accounts.google.com',evidence:{provider:'google',passwords:0}})};
  }});
  const first = monitorStatus(1);
  assert.equal(first.step,'google_signin');
  assert.deepEqual(first.actions,[]);
  assert.equal(first.capture_ok,1);
  await captureStageOneMonitor({run,runCli:()=>{throw new Error('not available');}});
  const failed=monitorStatus(1);
  assert.equal(failed.capture_ok,0);
  assert.equal(failed.captured_at,first.captured_at);
  assert.deepEqual(failed.actions,[]);
});
test('capture-only publishing never waits for or invokes the image model', async () => {
  let called = false;
  const result = await captureStageOneMonitor({run:{...run,id:2},captureOnly:true,chat:async()=>{called=true;throw new Error('slow model');},runCli:()=>({status:0,stdout:'### Result\n'+JSON.stringify({image:Buffer.from('frame').toString('base64'),host:'example.myworkdayjobs.com',evidence:{passwords:1}})})});
  assert.equal(called,false);
  assert.equal(result.captured,true);
  assert.equal(monitorStatus(2).capture_ok,1);
});
test('application-entry choices appear in live options from browser evidence', async () => {
  await captureStageOneMonitor({run:{...run,id:3},captureOnly:true,runCli:()=>({status:0,stdout:'### Result\n'+JSON.stringify({image:Buffer.from('entry').toString('base64'),host:'example.myworkdayjobs.com',evidence:{passwords:0,entryActions:['autofill_resume','apply_manually','use_last_application']}})})});
  assert.deepEqual(monitorStatus(3).actions,['apply_manually','recheck']);
});
test('application page exposes page navigation from fresh browser evidence', async () => {
  await captureStageOneMonitor({run:{...run,id:4},captureOnly:true,runCli:()=>({status:0,stdout:'### Result\n'+JSON.stringify({image:Buffer.from('application').toString('base64'),host:'example.myworkdayjobs.com',evidence:{passwords:0,navigationActions:['save_continue']}})})});
  const status = monitorStatus(4);
  assert.equal(status.step,'application');
  assert.ok(status.actions.includes('save_continue'));
  assert.match(status.action_labels.save_continue,/Save and Continue/);
});
test('unavailable jobs stop suggesting account or application actions',async()=>{
  await captureStageOneMonitor({run:{...run,id:5},captureOnly:true,runCli:()=>({status:0,stdout:'### Result\n'+JSON.stringify({image:Buffer.from('expired').toString('base64'),host:'example.myworkdayjobs.com',evidence:{jobUnavailable:true,emailSignin:true,entryActions:['apply_manually']}})})});
  const status=monitorStatus(5);
  assert.equal(status.step,'job_unavailable');assert.deepEqual(status.actions,[]);assert.match(status.message,/unavailable/);
});
test('a Workday security check suppresses background controls until the job returns', async () => {
  const blocked = { ...run, id: 6 };
  const capture = evidence => captureStageOneMonitor({
    run: blocked,
    captureOnly: true,
    runCli: () => ({
      status: 0,
      stdout: '### Result\n' + JSON.stringify({ image: Buffer.from('frame').toString('base64'), evidence }),
    }),
  });
  await capture({ challenge: true, entryActions: ['open_application'], navigationActions: ['next_page'] });
  assert.equal(monitorStatus(blocked.id).step, 'security_check');
  assert.deepEqual(monitorStatus(blocked.id).actions, []);
  assert.match(monitorStatus(blocked.id).message, /Support ID/);
  await capture({ entryActions: ['open_application'] });
  assert.deepEqual(monitorStatus(blocked.id).actions, ['open_application', 'recheck']);
});
