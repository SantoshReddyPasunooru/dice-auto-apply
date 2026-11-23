export function applicationActivity(run, {hasQuestions=false,workerActive=false,authenticationNeedsInput=false}={}) {
  if(!run)return {mode:'observing',title:'Checking the current page',requiresInput:false};
  if(run.status==='stopped')return {mode:'stopped',title:'Stopped',requiresInput:false,detail:'No further automatic actions will run.'};
  if(run.status==='waiting')return {mode:'review',title:'Ready for your final review',requiresInput:true,detail:'The bot has stopped. Review the application in Chrome and submit it yourself.'};
  if(hasQuestions)return {mode:'waiting',title:'Waiting for your answers',requiresInput:true,detail:'Complete the questions below and save. The bot will continue automatically.'};
  if(['needs_input','error'].includes(run.status))return {mode:'waiting',title:'Paused — your action is needed',requiresInput:true,detail:run.error || 'Review the current page and choose a recovery action below.'};
  if(authenticationNeedsInput && !workerActive)return {mode:'waiting',title:'Waiting for sign-in verification',requiresInput:true,detail:'Choose the correct customer account or complete the security check in Chrome. The bot will check the result automatically.'};
  if(workerActive)return {mode:'working',title:'Working automatically — no action needed',requiresInput:false,detail:run.error || 'Opening the selected job, signing in, or filling and checking the current page.'};
  return {mode:'observing',title:'Checking the page — no action needed',requiresInput:false,detail:'Waiting for the next browser observation to continue automatically. Screenshots continue about every 10 seconds.'};
}
