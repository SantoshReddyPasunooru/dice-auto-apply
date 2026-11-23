import test from 'node:test';
import assert from 'node:assert/strict';
import { canDraftApplicationAnswer } from '../src/services/applicationDraftAnswers.js';
test('permits grounded experience descriptions and blocks declarations/consents',()=>{
 assert.equal(canDraftApplicationAnswer('Describe your experience with Python'),true);
 for(const label of ['Have you ever been employed by CVS?','SMS Opt-in','WhatsApp Opt-in','Are you authorized to work?','What is your race?','Expected salary','Street address']) assert.equal(canDraftApplicationAnswer(label),false);
});
