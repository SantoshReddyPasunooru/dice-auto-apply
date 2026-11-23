// Read-only live pilot. No browser mutation or application submission.
import {getRunById} from '../src/models/applyRunModel.js';
import {executeBrowserCommand} from '../src/services/browserOwnership.js';
import {chooseApplicationDecision,makeDecisionCandidate} from '../src/services/applicationDecisionService.js';
import {finishAgentDecision} from '../src/services/applicationDecisionStore.js';
const run=getRunById(Number(process.argv[2]));
if(!run || run.status!=='waiting')throw new Error('Supply a run currently at final review; this pilot never reopens it.');
const execute=async code=>{const response=await executeBrowserCommand(run.batch_session,code);return JSON.parse(response.stdout.match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1]||'null');};
const review=await execute(`async page=>await page.getByRole('button',{name:/^submit(?: application)?$/i}).filter({visible:true}).count()===1`);
if(!review)throw new Error('Live final review could not be confirmed');
const chosen=await chooseApplicationDecision({run,phase:'review-pilot',mode:'shadow',execute,candidates:[makeDecisionCandidate('stop_review','Stop at final review',{source:'Live final-review page',expected:'Keep the application unsubmitted for human review'})]});
finishAgentDecision(chosen.id,'observed','Read-only pilot; no browser action executed.');
console.log(JSON.stringify({runId:run.id,modelDecision:chosen.card,source:chosen.source,noBrowserActionExecuted:true}));
