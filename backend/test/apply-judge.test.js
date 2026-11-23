import assert from 'node:assert/strict';
import test from 'node:test';
import { isConfirmation } from '../src/services/applyJudge.js';

test('isConfirmation accepts confirmation URL or thanks-for-applying copy', () => {
  assert.equal(isConfirmation({ url: 'https://boards.greenhouse.io/chime/confirmation' }), true);
  assert.equal(isConfirmation({ title: 'Thank you for applying' }), true);
  assert.equal(isConfirmation({ body: "We've received your application" }), true);
  assert.equal(isConfirmation({ url: 'https://job-boards.greenhouse.io/embed/job_app?for=chime', title: 'Apply', body: 'First Name' }), false);
});
