import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dice-profiles-onboarding-'));
process.env.DICE_PROJECT_ROOT = tmpRoot;
fs.mkdirSync(path.join(tmpRoot, 'data'), { recursive: true });
process.env.DICE_DB_PATH = path.join(tmpRoot, 'app.db');

const { initDatabase } = await import('../src/db/database.js');
const {
  createProfile,
  deleteCustomer,
  listCustomers,
  listDocuments,
  listProfilesDetailed,
  removeDocument,
  resolveTargetEmail,
  saveDocuments,
  saveProfile,
  getProfile,
} = await import('../src/services/profileService.js');
const { answersFor } = await import('../src/models/applicationAnswerModel.js');
const { passportCompleteness } = await import('../src/services/applyPassport.js');
const { ensureAdminAccount } = await import('../src/services/authService.js');

initDatabase();

test('createProfile starts a person with only name and email', () => {
  const profile = createProfile({ name: 'Ada Lovelace', email: 'ada@example.com' });
  assert.equal(profile.name, 'Ada Lovelace');
  assert.equal(profile.email, 'ada@example.com');
  assert.ok(profile.id);
  assert.equal(profile.passport.ready, false);
  assert.ok(profile.passport.filled >= 2);
  assert.match(profile.passport.label, /\/20$/);
});

test('createProfile rejects a blank name or email', () => {
  assert.throws(() => createProfile({ name: '', email: 'blank@example.com' }), /name and email/i);
  assert.throws(() => createProfile({ name: 'No Email', email: '' }), /name and email/i);
});

test('createProfile rejects a duplicate email', () => {
  createProfile({ name: 'First Copy', email: 'dup@example.com' });
  assert.throws(() => createProfile({ name: 'Second Copy', email: 'dup@example.com' }), /already has a profile/i);
});

test('admin can list two profiles and save without mixing answers', () => {
  const a = createProfile({ name: 'Profile A', email: 'a.onboard@example.com' });
  const b = createProfile({ name: 'Profile B', email: 'b.onboard@example.com' });
  saveProfile(a.email, {
    ...a,
    phone: '555-0001',
    expected_salary: '160000',
  });
  saveProfile(b.email, {
    ...b,
    phone: '555-0002',
  });

  const names = listProfilesDetailed().map((row) => row.name);
  assert.ok(names.includes('Profile A'));
  assert.ok(names.includes('Profile B'));

  const loadedA = getProfile('a.onboard@example.com');
  const loadedB = getProfile('b.onboard@example.com');
  assert.equal(loadedA.phone, '555-0001');
  assert.equal(loadedA.expected_salary, '160000');
  assert.equal(loadedB.phone, '555-0002');
  assert.notEqual(loadedB.expected_salary, '160000');
});

test('incomplete passport lists missing fields in plain words', () => {
  const result = passportCompleteness({
    name: 'Santosh Reddy',
    email: 'plain@example.com',
    expected_salary: '',
  });
  assert.ok(result.missing.includes('expected_salary'));
  assert.ok(result.missing_words.includes('expected salary'));
  assert.equal(result.missing_words.some((word) => word.includes('_')), false);
});

test('admin may target another profile email; others may not', () => {
  assert.equal(
    resolveTargetEmail({ email: 'admin@example.com', role: 'admin' }, 'ada@example.com'),
    'ada@example.com',
  );
  assert.equal(
    resolveTargetEmail({ email: 'self@example.com', role: 'user' }, ''),
    'self@example.com',
  );
  assert.throws(
    () => resolveTargetEmail({ email: 'self@example.com', role: 'user' }, 'ada@example.com'),
    /own profile/i,
  );
});

test('listCustomers hides admin accounts so they cannot apply for themselves', () => {
  const admin = ensureAdminAccount();
  createProfile({ name: 'Hired Customer', email: 'hired@example.com' });
  const customers = listCustomers();
  assert.ok(customers.some((row) => row.email === 'hired@example.com'));
  assert.equal(customers.some((row) => row.email === admin.email), false);
});

test('createProfile refuses an admin email', () => {
  const admin = ensureAdminAccount();
  assert.throws(
    () => createProfile({ name: 'Admin Clone', email: admin.email }),
    /customer/i,
  );
});

test('admin cannot target their own email as a customer', () => {
  const admin = ensureAdminAccount();
  assert.throws(
    () => resolveTargetEmail({ email: admin.email, role: 'admin' }, admin.email),
    /customer/i,
  );
});

test('admin can delete a customer without mixing leftover customers', () => {
  const admin = ensureAdminAccount();
  const keep = createProfile({ name: 'Keep Me', email: 'keep.customer@example.com' });
  const drop = createProfile({ name: 'Drop Me', email: 'drop.customer@example.com' });
  saveProfile(keep.email, { ...keep, phone: '111-111-1111', expected_salary: '120000' });
  saveProfile(drop.email, { ...drop, phone: '222-222-2222', expected_salary: '90000' });

  const result = deleteCustomer({ email: admin.email, role: 'admin' }, drop.email);
  assert.equal(result.ok, true);
  assert.equal(result.email, drop.email);

  const customers = listCustomers();
  assert.equal(customers.some((row) => row.email === drop.email), false);
  const leftover = customers.find((row) => row.email === keep.email);
  assert.ok(leftover);
  assert.equal(leftover.phone, '111-111-1111');
  assert.equal(leftover.expected_salary, '120000');
  assert.ok(!getProfile(drop.email)?.id);
});

test('admin cannot delete the admin account', () => {
  const admin = ensureAdminAccount();
  assert.throws(
    () => deleteCustomer({ email: admin.email, role: 'admin' }, admin.email),
    /admin/i,
  );
  assert.ok(getProfile(admin.email)?.id);
});

test('non-admin cannot delete a customer', () => {
  createProfile({ name: 'Protected', email: 'protected.customer@example.com' });
  assert.throws(
    () => deleteCustomer({ email: 'self@example.com', role: 'user' }, 'protected.customer@example.com'),
    /admin/i,
  );
  assert.ok(getProfile('protected.customer@example.com')?.id);
});

test('admin can change a customer email without mixing leftover customers', () => {
  const keep = createProfile({ name: 'Keep Email', email: 'keep.email@example.com' });
  const move = createProfile({ name: 'Move Email', email: 'old.email@example.com' });
  saveProfile(keep.email, { ...keep, phone: '111-111-1111' });
  saveProfile(move.email, { ...move, phone: '333-333-3333', expected_salary: '110000' });

  const saved = saveProfile(move.email, { ...getProfile(move.email), email: 'new.email@example.com' });
  assert.equal(saved.email, 'new.email@example.com');
  assert.equal(saved.phone, '333-333-3333');
  assert.equal(saved.expected_salary, '110000');
  assert.ok(!getProfile('old.email@example.com')?.id);

  const customers = listCustomers();
  assert.equal(customers.some((row) => row.email === 'old.email@example.com'), false);
  assert.ok(customers.some((row) => row.email === 'new.email@example.com'));
  const leftover = customers.find((row) => row.email === keep.email);
  assert.equal(leftover.phone, '111-111-1111');
});

test('cannot change a customer email to an admin or taken email', () => {
  const admin = ensureAdminAccount();
  createProfile({ name: 'Taken', email: 'taken.email@example.com' });
  const person = createProfile({ name: 'Will Move', email: 'will.move@example.com' });
  assert.throws(
    () => saveProfile(person.email, { ...person, email: admin.email }),
    /admin/i,
  );
  assert.throws(
    () => saveProfile(person.email, { ...person, email: 'taken.email@example.com' }),
    /already has a profile/i,
  );
  assert.equal(getProfile(person.email).email, person.email);
});

test('extra documents stay with that customer after an email change', () => {
  const person = createProfile({ name: 'Doc Owner', email: 'docs.old@example.com' });
  const other = createProfile({ name: 'No Docs', email: 'docs.other@example.com' });
  const uploaded = saveDocuments(person.email, {
    kind: 'ead',
    files: [{ filename: 'ead-card.pdf', buffer: Buffer.from('%PDF-1.4 test') }],
  });
  assert.equal(uploaded.documents.length, 1);
  assert.equal(uploaded.documents[0].kind, 'ead');
  assert.equal(uploaded.documents[0].label, 'EAD card');
  assert.equal(uploaded.documents[0].filename, 'ead-card.pdf');
  assert.equal(listDocuments(other.email).length, 0);

  const moved = saveProfile(person.email, { ...getProfile(person.email), email: 'docs.new@example.com' });
  assert.equal(moved.email, 'docs.new@example.com');
  const docs = listDocuments(moved.email);
  assert.equal(docs.length, 1);
  assert.equal(docs[0].kind, 'ead');
  assert.equal(listDocuments('docs.old@example.com').length, 0);
  assert.equal(listDocuments(other.email).length, 0);

  const leftover = removeDocument(moved.email, 'ead-card.pdf');
  assert.equal(leftover.documents.length, 0);
});

test('extra job answers save on that customer and do not mix leftover customers', () => {
  const person = createProfile({ name: 'Answer Owner', email: 'answers.owner@example.com' });
  const other = createProfile({ name: 'No Extra Answer', email: 'answers.other@example.com' });
  saveProfile(person.email, {
    ...getProfile(person.email),
    job_answers: [{ label: 'Do you acknowledge this is a hybrid role?', value: 'Yes' }],
  });
  const saved = answersFor(getProfile(person.email).id);
  assert.match(String(saved['Do you acknowledge this is a hybrid role?'] || saved.do_you_acknowledge_this_is_a_hybrid_role || ''), /yes/i);
  const leftover = answersFor(getProfile(other.email).id);
  assert.equal(leftover['Do you acknowledge this is a hybrid role?'] || leftover.do_you_acknowledge_this_is_a_hybrid_role || '', '');
});
test('customer contact details persist and update without any job', () => {
  const email='permanent-profile@example.com';
  createProfile({name:'Permanent Profile',email});
  saveProfile(email,{phone:'555-0101',address_line_1:'10 Example Street',city:'Austin',state:'Texas',postal_code:'78701'});
  assert.equal(getProfile(email).address_line_1,'10 Example Street');
  saveProfile(email,{city:'Dallas',postal_code:'75201'});
  const saved=getProfile(email);
  assert.equal(saved.city,'Dallas');
  assert.equal(saved.postal_code,'75201');
  assert.equal(saved.phone,'555-0101');
  assert.equal(saved.address_line_1,'10 Example Street');
});
