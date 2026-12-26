import test from 'node:test';
import assert from 'node:assert/strict';
import {validSchoolReference,validSchoolTitle} from './school-live-operations.js';

test('school forms reject synthetic references in live and actual institutional references in sandbox or an unknown environment',()=>{
  assert.equal(validSchoolReference('sandbox','DEMO-LEARNER'),true);
  assert.equal(validSchoolReference('live','DEMO-LEARNER'),false);
  assert.equal(validSchoolReference('sandbox','KHS-2026-0001'),false);
  assert.equal(validSchoolReference('live','KHS-2026-0001'),true);
  assert.equal(validSchoolReference('live','  demo-learner  '),false);
  assert.equal(validSchoolReference(null,'KHS-2026-0001'),false);
  assert.equal(validSchoolReference('live','KHS-100',4),false);
  assert.equal(validSchoolTitle('live','Approved research proposal'),true);
  assert.equal(validSchoolTitle('live','DEMO-PROPOSAL'),false);
  assert.equal(validSchoolTitle('sandbox','Approved research proposal'),false);
  assert.equal(validSchoolTitle('sandbox','DEMO-PROPOSAL'),true);
  assert.equal(validSchoolTitle(null,'Approved research proposal'),false);
});
