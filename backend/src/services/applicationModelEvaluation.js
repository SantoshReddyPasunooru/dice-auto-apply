// Offline comparison harness. Callers provide sanitized captured cases and a model
// adapter; evaluation never executes model proposals in a customer browser.
import { parseChoiceDecision } from './applicationChoiceRecovery.js';
export async function evaluateApplicationModel({model,cases,decide,now=Date.now}) {
  const results=[];
  for(const example of cases) {
    const started=now();
    try {
      const response=await decide({model,example});
      const decision=parseChoiceDecision(response.message?.content,example.options.length);
      const correct=decision.action===example.expected.action && (decision.action!=='select'||decision.index===example.expected.index);
      results.push({id:example.id,correct,decision,milliseconds:now()-started,usage:response.usage || null,cost:typeof response.usage?.cost==='number'?response.usage.cost:null});
    } catch(error){results.push({id:example.id,correct:false,error:error.message,milliseconds:now()-started,cost:null});}
  }
  return {model,total:results.length,correct:results.filter(row=>row.correct).length,costKnown:results.every(row=>row.cost!==null),reportedCost:results.reduce((total,row)=>total+(row.cost||0),0),results};
}
