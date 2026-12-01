import { proposeJobAnswers } from './jobAnswerFill.js';
import { extractResumeText } from './resumeText.js';
import { chatOllama } from './ollamaChat.js';
import { getDb } from '../db/database.js';
import { applicationResume } from './applicationResume.js';
import { protectedQuestion } from './contextualAnswerResolver.js';
export function canDraftApplicationAnswer(label) {
  if (protectedQuestion(label) || /employment.*(?:history|previous)|salary|compensation|address|phone|postal|date of birth/i.test(label)) return false;
  return /describe.*experience|experience.*with|skills|summary|about yourself|why.*(?:role|company|interested)/i.test(label);
}
function database(){const db=getDb();db.exec('CREATE TABLE IF NOT EXISTS application_ai_drafts(run_id INTEGER,question TEXT,value TEXT,reviewed INTEGER DEFAULT 0,PRIMARY KEY(run_id,question))');return db;}
export function listApplicationDrafts(id){return database().prepare('SELECT question,value,reviewed FROM application_ai_drafts WHERE run_id=?').all(Number(id));}
export async function draftApplicationAnswers(run,person,questions,savedAnswers){
  const eligible=questions.filter(question=>canDraftApplicationAnswer(question.label));
  if(!eligible.length)return {};
  const result=await proposeJobAnswers({questions:eligible.map(question=>({...question,role:question.options?.length?'combobox':'textbox'})),profile:person,resumeText:extractResumeText(applicationResume(run,person).path),savedAnswers,chat:chatOllama});
  const accepted={};
  for(const question of eligible){const value=String(result.answers?.[question.label]||'').trim();if(!value||/^(not specified|unknown|n\/a)$/i.test(value))continue;if(question.options?.length&&!question.options.includes(value))continue;accepted[question.label]=value;database().prepare('INSERT INTO application_ai_drafts(run_id,question,value) VALUES (?,?,?) ON CONFLICT(run_id,question) DO UPDATE SET value=excluded.value,reviewed=0').run(run.id,question.label,value);}
  return accepted;
}
