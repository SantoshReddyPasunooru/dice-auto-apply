import { proposeJobAnswers } from './jobAnswerFill.js';
import { extractResumeText } from './resumeText.js';
import { chatOllama } from './ollamaChat.js';
import { getDb } from '../db/database.js';
export function canDraftApplicationAnswer(label) {
  if (/citizen|visa|sponsor|authoriz|legally|criminal|disab|gender|race|ethnic|veteran|employment.*(?:history|previous)|ever.*(?:employ|work)|previously.*employ|consent|opt.in|sms|whatsapp|terms|certif|salary|compensation|address|phone|postal|date of birth/i.test(label)) return false;
  return /describe.*experience|experience.*with|skills|summary|about yourself|why.*(?:role|company|interested)|hear about|how.*find.*(?:job|position)/i.test(label);
}
function database(){const db=getDb();db.exec('CREATE TABLE IF NOT EXISTS application_ai_drafts(run_id INTEGER,question TEXT,value TEXT,reviewed INTEGER DEFAULT 0,PRIMARY KEY(run_id,question))');return db;}
export function listApplicationDrafts(id){return database().prepare('SELECT question,value,reviewed FROM application_ai_drafts WHERE run_id=?').all(Number(id));}
export async function draftApplicationAnswers(runId,person,questions,savedAnswers){
  const eligible=questions.filter(question=>canDraftApplicationAnswer(question.label));
  if(!eligible.length)return {};
  const result=await proposeJobAnswers({questions:eligible.map(question=>({...question,role:question.options?.length?'combobox':'textbox'})),profile:person,resumeText:extractResumeText(person.default_resume||person.resume_path),savedAnswers,chat:chatOllama});
  const accepted={};
  for(const question of eligible){const value=String(result.answers?.[question.label]||'').trim();if(!value||/^(not specified|unknown|n\/a)$/i.test(value))continue;if(question.options?.length&&!question.options.includes(value))continue;accepted[question.label]=value;database().prepare('INSERT INTO application_ai_drafts(run_id,question,value) VALUES (?,?,?) ON CONFLICT(run_id,question) DO UPDATE SET value=excluded.value,reviewed=0').run(runId,question.label,value);}
  return accepted;
}
