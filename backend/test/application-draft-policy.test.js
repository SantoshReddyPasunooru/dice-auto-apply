import test from 'node:test';
import assert from 'node:assert/strict';
import { canDraftApplicationAnswer } from '../src/services/applicationDraftAnswers.js';
import { protectedQuestion } from '../src/services/contextualAnswerResolver.js';
test('permits grounded experience descriptions and blocks declarations/consents',()=>{
 assert.equal(canDraftApplicationAnswer('Describe your experience with Python'),true);
 for(const label of ['Have you ever been employed by CVS?','SMS Opt-in','WhatsApp Opt-in','Are you authorized to work?','What is your race?','Expected salary','Street address']) assert.equal(canDraftApplicationAnswer(label),false);
});
test('the model cannot supply employer history, contact permission, or a referral source', () => {
 for (const label of ['Have you previously applied for a position with this firm?', 'Do you have relatives currently employed by this firm?', 'May we contact your prior employers?', 'How Did You Hear About Us?']) {
  assert.equal(protectedQuestion(label), true);
  assert.equal(canDraftApplicationAnswer(label), false);
 }
});
