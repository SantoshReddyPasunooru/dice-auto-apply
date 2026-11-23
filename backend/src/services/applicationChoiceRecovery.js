import {verifyApplicationPage} from './applicationPageVerifier.js';
import {closeApplicationMenus} from './applicationMenus.js';
import {createHash} from 'node:crypto';
import {makeDecisionCandidate,performApplicationDecision} from './applicationDecisionService.js';
import {claimAgentRecovery} from './applicationDecisionStore.js';
import { chatOllama } from './ollamaChat.js';
import { recordRunStep } from './applicationRunContext.js';

export function parseChoiceDecision(text, optionCount) {
  let decision;
  try { decision=JSON.parse(String(text).replace(/^```(?:json)?\s*|\s*```$/g,'')); } catch { return {action:'pause'}; }
  if (['select','expand_group'].includes(decision.action) && Number.isInteger(decision.index) && decision.index>=0 && decision.index<optionCount) return {action:decision.action,index:decision.index};
  if (['scroll_down','scroll_up','pause'].includes(decision.action)) return {action:decision.action};
  return {action:'pause'};
}
// An image model can choose HOW to reach a confirmed answer, never invent its value.
// All proposals are restricted to the currently open field's list, with bounded scrolling.
export async function recoverApplicationChoices({run,answers,unresolved,execute,chat=chatOllama}) {
  if (!(process.env.APPLICATION_AGENT_MODEL || process.env.STAGE_ONE_VISION_MODEL)) return;
  for (const issue of unresolved.slice(0,5)) {
    if(/ethnic|race|gender|disab|veteran/i.test(issue.label))continue;
    const answer=answers.find(item=>item.label===issue.label && item.type==='custom-select' && item.id);
    if (!answer) continue;
    for(let turn=0;turn<3;turn++) {
      const observed=await execute(`async page => {
        if (new URL(page.url()).origin!==${JSON.stringify(new URL(run.job_url).origin)}) throw new Error('Employer changed');
        const field=page.locator('[id='+${JSON.stringify(JSON.stringify(answer.id))}+']');
        if(await field.count()!==1) return null;
        await field.scrollIntoViewIfNeeded();
        if(await field.getAttribute('aria-expanded')!=='true') await field.click({timeout:2000});
        const id=await field.getAttribute('aria-controls');
        const list=id?page.locator('[id='+JSON.stringify(id)+']'):page.getByRole('listbox').filter({visible:true});
        if(await list.count()!==1) return null;
        const candidates=list.getByRole('option').filter({visible:true});
        const options=await candidates.allTextContents();
        const expandable=await candidates.evaluateAll(nodes=>nodes.map(node=>node.hasAttribute('aria-expanded') || node.getAttribute('aria-haspopup')==='listbox'));
        const image=await page.screenshot({type:'png',scale:'css',mask:[page.locator('input,textarea,[contenteditable="true"]')],timeout:4000});
        return {pageKey:JSON.stringify([new URL(page.url()).pathname,await page.getByRole('heading').allTextContents(),await page.locator('[aria-current="step"],[data-automation-id="progressBarActiveStep"]').allTextContents()]),options,expandable, image:image.toString('base64')};
      }`);
      if(!observed) break;
      const answerHash=createHash('sha256').update(String(answer.value)).digest('hex');
      if(!claimAgentRecovery(run.id,observed.pageKey,answer.id,answerHash))break;
      const norm=value=>String(value).trim().replace(/\s+/g,' ').toLowerCase();
      const compatible=observed.options.map((label,index)=>({label,index})).filter(item=>norm(item.label)===norm(answer.value));
      const actions=[];
      if(compatible.length===1)actions.push(makeDecisionCandidate('select_option',compatible[0].label,{target:answer.id,answer:answer.value,source:'Exact confirmed answer and visible list option',expected:'Selected value independently matches the saved answer',recovery:{action:'select',index:compatible[0].index}}));
      for(let index=0;index<observed.options.length;index++)if(observed.expandable[index])actions.push(makeDecisionCandidate('expand_group','Inspect group '+observed.options[index],{target:answer.id,answer:answer.value,source:'Observed expandable list group',expected:'Inspect the group without inventing an answer',recovery:{action:'expand_group',index}}));
      for(const direction of ['scroll_down','scroll_up'])actions.push(makeDecisionCandidate('scroll_list',direction.replaceAll('_',' ')+' in '+answer.label,{target:answer.id,answer:answer.value,source:'Saved target answer; current list options',expected:'Different visible list choices or scroll position',recovery:{action:direction}}));
      const plan=await performApplicationDecision({run,phase:'recovery',execute,chat,candidates:actions},async(candidate,guardedExecute)=>{
        const decision=candidate.recovery;
        return guardedExecute(`async page=>{
          const field=page.locator('[id='+${JSON.stringify(JSON.stringify(answer.id))}+']');
          const id=await field.getAttribute('aria-controls');
          const list=id?page.locator('[id='+JSON.stringify(id)+']'):page.getByRole('listbox').filter({visible:true});
          if(await list.count()!==1)return false;
          const options=list.getByRole('option').filter({visible:true});
          if(JSON.stringify(await options.allTextContents())!==${JSON.stringify(JSON.stringify(observed.options))})throw new Error('Recovery options changed');
          if(['select','expand_group'].includes(${JSON.stringify(decision.action)})){await options.nth(${decision.index??0}).click({timeout:2000});return true;}
          return list.evaluate((node,direction)=>{const before=node.scrollTop;node.scrollTop+=direction*Math.max(120,node.clientHeight*.8);return node.scrollTop!==before;},${decision.action==='scroll_up'?-1:1});
        }`);
      },async(outcome,candidate)=>{
        if(candidate.recovery.action==='select'){
          await execute(`async page=>(${closeApplicationMenus.toString()})(page)`);
          const checked=await execute(`async page=>(${verifyApplicationPage.toString()})(page,${JSON.stringify([answer])})`);
          return {ok:checked?.verified?.includes(answer.label),reason:'Accepted selection checked independently against the saved answer'};
        }
        if(candidate.recovery.action==='expand_group'){
          const names=await execute(`async page=>page.getByRole('listbox').filter({visible:true}).getByRole('option').allTextContents()`);
          return {ok:JSON.stringify(names)!==JSON.stringify(observed.options),reason:'Expanded group must expose a different option set'};
        }
        return {ok:outcome===true,reason:outcome?'List scroll position changed':'The list did not change; no repeated scroll'};
      });
      const decision=plan.decision.candidate.recovery;
      recordRunStep(run.id,'choice_recovery',JSON.stringify({question:answer.label,action:decision.action,attempt:turn+1}));
      if(decision.action==='pause' || decision.action==='expand_group' && !observed.expandable[decision.index]) break;
      const outcome=plan.result;
      if(!outcome || decision.action==='select') break;
    }
    await execute(`async page => { await page.keyboard.press('Escape'); return true; }`);
  }
}
