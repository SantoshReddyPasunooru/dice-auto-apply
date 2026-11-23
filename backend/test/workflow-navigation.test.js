import test from 'node:test';
import assert from 'node:assert/strict';
import { WORKFLOW_NAVIGATION } from '../src/services/workflowNavigation.js';
test('navigation accepts approved labels and excludes submission labels', () => {
  assert.ok(new RegExp(WORKFLOW_NAVIGATION.save_continue.pattern,'i').test('Save and Continue'));
  for(const action of Object.values(WORKFLOW_NAVIGATION)) for(const label of ['Submit','Submit application','Agree and submit','Save and submit']) assert.equal(new RegExp(action.pattern,'i').test(label),false);
});
