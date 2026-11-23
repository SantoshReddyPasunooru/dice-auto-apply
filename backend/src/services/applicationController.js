// The controller owns ordering; adapters own browser operations. Each operation is
// bounded and all transitions are independently observed before checkpointing.
import { transitionVerified } from './applicationPageVerifier.js';
export async function prepareApplication({observe,fill,advance,checkpoint,report,isStopped,maxPages=20,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}) {
  const ensureActive=()=>{if(isStopped())throw new Error('Task stopped');};
  for(let page=0;page<maxPages;page++) {
    ensureActive();
    const before=await observe();
    if(!before)throw new Error('Could not inspect the current application page');
    if(before.review) {await report('review',before);return {review:true};}
    if(!before.controls)throw new Error('No supported application fields found');
    await report('filling',before);
    let result;
    for(let scan=0;scan<6;scan++) {
      ensureActive();result=await fill();ensureActive();
      if(!result.rescan)break;
      await wait(250);ensureActive();
      await report('revealed_fields',{reason:'New questions appeared; refresh saved facts and inspect them before navigation.'});
    }
    if(!result?.verified || result.unresolved?.length) {await report('needs_input',result);return {review:false,unresolved:result?.unresolved || []};}
    const checked=await observe();
    if(checked.errors)throw new Error('The website reports invalid fields; navigation is paused');
    ensureActive();const transition=await advance();
    let after=transition?.verifiedTransition && transition.beforeSignature===before.signature?transition.after:null;
    for(let poll=0;!after && poll<12;poll++) {
      await wait(500);ensureActive();after=await observe();
      if(transitionVerified(before,after) || after?.errors)break;
      after=null;
    }
    if(!transitionVerified(before,after))throw new Error('Next did not produce a verified new page. Progress was not advanced.');
    ensureActive();await checkpoint(after);
  }
  throw new Error('Application reached the page limit; review before continuing');
}
