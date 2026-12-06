import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createProfileStore, isInitialAccountProfile, isValidUsername, loadPublicProfile, normalizeProfile, normalizeLinkUrl, normalizeUsername, PROFILE_LIMITS } from '../linktree/store.js';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
if (emulator && !/^(127\.0\.0\.1|localhost):\d+$/.test(emulator)) {
  throw new Error('Tests require a local FIRESTORE_EMULATOR_HOST.');
}
const firebaseTest = emulator ? test : test.skip;
const users = {
  alice: { uid: 'alice', email: 'alice@example.com', emailVerified: true, displayName: 'Alice Example' },
  bob: { uid: 'bob', email: 'bob@example.com', emailVerified: true, displayName: 'Alice Example' },
  thai: { uid: 'thai', email: 'sensitive@example.com', emailVerified: true, displayName: 'ณัฐ โชคดี' },
  mailAsName: { uid: 'mail-as-name', email: 'sensitive@another.test', emailVerified: true, displayName: 'sensitive@another.test' },
  unverified: { uid: 'carol', email: 'carol@example.com', emailVerified: false },
};
let env, sdk, db, stores;
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAogB9euEucIAAAAASUVORK5CYII=';

function profile(overrides = {}) {
  return { username: 'alice-links', displayName: 'อลิซ', bio: 'Studio\nBangkok', links: [{ label: 'Website', url: 'example.com' }], ...overrides };
}

before(async () => {
  if (!emulator) return;
  const require = createRequire(new URL('package.json', 'file://' + (process.env.TAITHAI_RULES_TEST_DEPS || '/tmp/taithai-rules-test') + '/'));
  const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
  sdk = require('firebase/firestore');
  sdk.setLogLevel('silent');
  const [host, port] = emulator.split(':');
  env = await initializeTestEnvironment({
    projectId: 'demo-taithai-linktree',
    firestore: { host, port: Number(port), rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
  db = Object.fromEntries(Object.entries(users).map(([name, user]) => [
    name, env.authenticatedContext(user.uid, { email: user.email, email_verified: user.emailVerified }).firestore(),
  ]));
  db.guest = env.unauthenticatedContext().firestore();
  stores = Object.fromEntries(Object.entries(db).map(([name, instance]) => [name, createProfileStore(instance, sdk, () => users[name])]));
});
beforeEach(async () => { await env?.clearFirestore(); });
after(async () => { await env?.cleanup(); });

test('public page reads one published document and distinguishes missing profiles from service failures', async t => {
  const fields = { displayName: { stringValue: 'Alice' }, published: { booleanValue: true },
    links: { arrayValue: { values: [{ mapValue: { fields: { label: { stringValue: 'Portfolio' } } } }] } },
    glass: { integerValue: '50' } };
  let outcome = 'found';
  const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/rpc/taithai_public_linktree')) {
      const { handle } = JSON.parse(options.body);
      if (handle === 't.example') return Response.json({published:true,username:handle});
      return Response.json({message:'LEGACY_LOOKUP_PENDING'},{status:400});
    }
    const { documents } = JSON.parse(options.body);
    assert.equal(documents.length, 1);
    const [name] = documents;
    assert.match(name, /\/documents\/linktreeProfiles\/alice-links$/);
    assert.equal(url, 'https://firestore.googleapis.com/v1/' + name.split('/linktreeProfiles/')[0] + ':batchGet');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    if (outcome === 'forbidden') return new Response(null, { status: 403 });
    return Response.json([outcome === 'missing' ? { missing: name } : { found: { name, fields } }]);
  });
  assert.equal(await loadPublicProfile('alice/bob'), null);
  assert.equal(request.mock.callCount(), 0);
  assert.equal((await loadPublicProfile('t.example')).username,'t.example');
  assert.deepEqual(await loadPublicProfile('alice-links'), { displayName: 'Alice', published: true, links: [{ label: 'Portfolio' }], glass: 50 });
  fields.published.booleanValue = false;
  assert.equal(await loadPublicProfile('alice-links'), null);
  outcome = 'missing';
  assert.equal(await loadPublicProfile('alice-links'), null);
  outcome = 'forbidden';
  await assert.rejects(loadPublicProfile('alice-links'), { code: 'PROFILE_SERVICE_UNAVAILABLE' });
});

test('validates English URL usernames, safe URLs, and public fields', () => {
  assert.equal(normalizeUsername('  Alice_2 '), 'alice_2');
  for (const invalid of ['อริสา', '', 'alice/bob', '-alice', 'alice-', 'alice\n', 'ALICE', 'a'.repeat(31)]) {
    assert.equal(isValidUsername(invalid), false);
  }
  for (const short of ['a', 'ab']) assert.equal(isValidUsername(short), true);
  assert.equal(normalizeLinkUrl('example.com/bio'), 'https://example.com/bio');
  for (const invalid of ['javascript:alert(1)', 'data:text/html,hi', '//example.com', 'https://victim.com@redirect.com']) {
    assert.equal(normalizeLinkUrl(invalid), '');
  }
  const saved = normalizeProfile(profile({ email: 'private@example.com', ownerUid: 'private-owner' }));
  assert.equal(saved.displayName, 'อลิซ');
  assert.equal(saved.bio, 'Studio\nBangkok');
  assert.equal(saved.theme, 'monogram');
  assert.equal(saved.textTone, 'dark');
  assert.equal(saved.email, undefined);
  assert.equal(saved.ownerUid, undefined);
  assert.throws(() => normalizeProfile(profile({ avatar: 'data:image/svg+xml;base64,PHN2Zz4=' })), { code: 'INVALID_IMAGE' });
  assert.throws(() => normalizeProfile(profile({ glass: 121 })), { code: 'INVALID_APPEARANCE' });
});

test('normalizes rich blocks and PNGs while preserving the legacy link shape', () => {
  const first = { label: 'Website', url: 'https://example.com/' };
  const links = [
    first,
    { kind: 'heading', label: 'Heading' },
    { kind: 'text', label: 'About', url: '', subtitle: 'Line 1\r\nLine 2' },
    { kind: 'social', label: 'Social', url: 'https://example.com/@alice', hidden: true },
    { kind: 'youtube', label: 'Video', url: 'https://youtu.be/example', featured: true, thumbnail: png },
    { kind: 'spotify', label: 'Music', url: 'https://open.spotify.com/track/example', featured: false },
    { kind: 'event', label: 'Event', url: 'https://example.com/event' },
    { kind: 'milestone', label: 'Milestone', url: '' },
    { kind: 'quote', label: 'Review', url: '' },
  ];
  const saved = normalizeProfile(profile({ links, avatar: png, background: png }));
  assert.deepEqual(saved.links, [
    first,
    { ...links[1], url: '' },
    { ...links[2], subtitle: 'Line 1\nLine 2' },
    ...links.slice(3),
  ]);
  assert.equal(saved.avatar, png);
  assert.equal(saved.background, png);
  for (const block of [
    { ...first, kind: 'unknown' },
    { ...first, kind: 'heading' },
    { ...first, kind: 'spotify', url: 'data:text/html,video' },
    { ...first, featured: 'true' },
    { ...first, hidden: 1 },
    { ...first, subtitle: 'A'.repeat(PROFILE_LIMITS.subtitle + 1) },
  ]) {
    assert.throws(() => normalizeProfile(profile({ links: [block] })), { code: 'INVALID_LINK' });
  }
  assert.throws(() => normalizeProfile(profile({ avatar: 'data:image/png;base64,AAAA' })), { code: 'INVALID_IMAGE' });
  assert.throws(() => normalizeProfile(profile({
    links: [{ ...first, thumbnail: 'data:image/webp;base64,' + 'A'.repeat(PROFILE_LIMITS.thumbnail) }],
  })), { code: 'INVALID_IMAGE' });
});

firebaseTest('drafts are private and only verified owners can save a profile', async () => {
  assert.equal(await stores.alice.loadOwnProfile(users.alice), null);
  const draft = await stores.alice.saveProfile(users.alice, profile());
  assert.deepEqual(await stores.alice.loadOwnProfile(users.alice), draft);
  assert.equal(await stores.guest.loadPublicProfile(draft.username), null);
  await assert.rejects(sdk.getDoc(sdk.doc(db.bob, 'linktreeAccounts', 'alice')), { code: 'permission-denied' });
  await assert.rejects(sdk.getDoc(sdk.doc(db.bob, 'linktreeNames', draft.username)), { code: 'permission-denied' });
  await assert.rejects(stores.bob.saveProfile(users.bob, profile()), { code: 'USERNAME_TAKEN' });
  await assert.rejects(stores.unverified.saveProfile(users.unverified, profile()), { code: 'EMAIL_NOT_VERIFIED' });
  await assert.rejects(stores.guest.saveProfile(null, profile()), { code: 'SIGN_IN_REQUIRED' });
  const published = await stores.alice.saveProfile(users.alice, { ...draft, published: true }, draft.username);
  assert.deepEqual(await stores.guest.loadPublicProfile(draft.username), published);
});

firebaseTest('published profiles are readable by username and unpublishing clears the public document', async () => {
  const publicProfile = await stores.alice.saveProfile(users.alice, profile({ published: true }));
  assert.deepEqual(await stores.guest.loadPublicProfile(publicProfile.username), publicProfile);
  await assert.rejects(sdk.getDocs(sdk.collection(db.guest, 'linktreeProfiles')), { code: 'permission-denied' });
  await assert.rejects(sdk.getDocs(sdk.collection(db.bob, 'linktreeNames')), { code: 'permission-denied' });
  await assert.rejects(sdk.deleteDoc(sdk.doc(db.alice, 'linktreeProfiles', publicProfile.username)), { code: 'permission-denied' });
  await stores.alice.saveProfile(users.alice, { ...publicProfile, published: false }, publicProfile.username);
  assert.equal(await stores.guest.loadPublicProfile(publicProfile.username), null);
  await assert.rejects(stores.bob.saveProfile(users.bob, profile()), { code: 'USERNAME_TAKEN' });
});

firebaseTest('rename is atomic and an out-of-date editor cannot replace a newer revision', async () => {
  const original = await stores.alice.saveProfile(users.alice, profile({ published: true }));
  const renamed = await stores.alice.saveProfile(users.alice, { ...original, username: 'new-alice' }, original.username);
  assert.equal(renamed.revision, 2);
  assert.equal(await stores.guest.loadPublicProfile(original.username), null);
  assert.equal((await stores.guest.loadPublicProfile(renamed.username)).displayName, original.displayName);
  await assert.rejects(stores.alice.saveProfile(users.alice, original, original.username), { code: 'PROFILE_CHANGED' });
  await assert.rejects(stores.alice.saveProfile(users.alice, { ...renamed, revision: 1 }, renamed.username), { code: 'PROFILE_CHANGED' });
  assert.equal((await stores.bob.saveProfile(users.bob, profile())).username, original.username);
});

firebaseTest('simultaneous reservations give the username to exactly one account', async () => {
  const claims = await Promise.allSettled([
    stores.alice.saveProfile(users.alice, profile({ published: true, displayName: 'Alice' })),
    stores.bob.saveProfile(users.bob, profile({ published: true, displayName: 'Bob' })),
  ]);
  const winner = claims.find(result => result.status === 'fulfilled');
  const loser = claims.find(result => result.status === 'rejected');
  assert.ok(winner);
  assert.equal(loser?.reason.code, 'USERNAME_TAKEN');
  assert.deepEqual(await stores.guest.loadPublicProfile(winner.value.username), winner.value);
});

firebaseTest('Google accounts receive one private username each, even with identical display names', async () => {
  const [alice, repeat, bob, thai, hiddenEmail] = await Promise.all([
    stores.alice.ensureAccountUsername(users.alice),
    stores.alice.ensureAccountUsername(users.alice),
    stores.bob.ensureAccountUsername(users.bob),
    stores.thai.ensureAccountUsername(users.thai),
    stores.mailAsName.ensureAccountUsername(users.mailAsName),
  ]);
  assert.deepEqual(repeat, alice);
  assert.equal(alice.displayName, bob.displayName);
  assert.notEqual(alice.username, bob.username);
  assert.ok([alice.username, bob.username].includes('alice-example'));
  assert.match(thai.username, /^member-[a-f0-9]{8}$/);
  assert.equal(thai.displayName, 'ณัฐ โชคดี');
  assert.match(hiddenEmail.username, /^member-[a-f0-9]{8}$/);
  assert.equal(hiddenEmail.displayName, hiddenEmail.username);
  assert.equal(isInitialAccountProfile(alice), true);
  assert.equal(await stores.guest.loadPublicProfile(alice.username), null);
  assert.equal((await stores.alice.ensureAccountUsername({ ...users.alice, displayName: 'Another Name' })).username, alice.username);
});

firebaseTest('account username edits preserve draft and published content and use the same reservation', async () => {
  const initial = await stores.alice.ensureAccountUsername(users.alice);
  const existingBob = await stores.bob.ensureAccountUsername(users.bob);
  await assert.rejects(stores.alice.renameAccountUsername(users.alice, existingBob.username), { code: 'USERNAME_TAKEN' });
  await assert.rejects(stores.alice.renameAccountUsername(users.alice, 'ภาษาไทย'), { code: 'INVALID_USERNAME' });
  const renamedDraft = await stores.alice.renameAccountUsername(users.alice, 'Studio-Alice');
  assert.equal(renamedDraft.username, 'studio-alice');
  assert.equal(renamedDraft.revision, initial.revision + 1);
  assert.equal(isInitialAccountProfile(renamedDraft), true);
  assert.equal(await stores.guest.loadPublicProfile(renamedDraft.username), null);

  const custom = await stores.alice.saveProfile(users.alice, { ...renamedDraft, bio: 'My bio', published: true }, renamedDraft.username);
  assert.equal(isInitialAccountProfile(custom), false);
  await assert.rejects(sdk.updateDoc(sdk.doc(db.alice, 'linktreeAccounts', 'alice'), {
    revision: custom.revision + 1, published: false, initialAccount: true,
  }), { code: 'permission-denied' });
  const renamedPublic = await stores.alice.renameAccountUsername(users.alice, 'alice-studio');
  assert.equal(await stores.guest.loadPublicProfile(renamedDraft.username), null);
  assert.deepEqual(await stores.guest.loadPublicProfile(renamedPublic.username), {
    ...custom, username: renamedPublic.username, revision: custom.revision + 1,
  });
  assert.deepEqual(await stores.alice.renameAccountUsername(users.alice, 'ALICE-STUDIO'), renamedPublic);
});

firebaseTest('rules enforce matching profile fields, one claim, bounded image data and every link', async () => {
  const links = Array.from({ length: PROFILE_LIMITS.links }, (_, index) => ({ label: 'เว็บไซต์ ' + index, url: 'https://example.com/' + index }));
  const base = normalizeProfile(profile({
    published: true,
    links,
    avatar: 'data:image/jpeg;base64,' + 'A'.repeat(63000),
    background: 'data:image/webp;base64,' + 'A'.repeat(419976),
  }));
  const accountDoc = sdk.doc(db.alice, 'linktreeAccounts', 'alice');
  const nameDoc = sdk.doc(db.alice, 'linktreeNames', base.username);
  const publicDoc = sdk.doc(db.alice, 'linktreeProfiles', base.username);
  const full = { ...base, revision: 1 };
  for (const entry of [
    { payload: full, publicData: { ...full, displayName: 'Different' } },
    { payload: { ...full, email: users.alice.email } },
    { payload: { ...full, initialAccount: true } },
    { payload: { ...full, links: [...links.slice(0, -1), { ...links.at(-1), url: 'javascript:alert(1)' }] } },
    { payload: { ...full, background: 'data:image/jpeg;base64,' + 'A'.repeat(420000) } },
  ]) {
    const batch = sdk.writeBatch(db.alice);
    batch.set(accountDoc, entry.payload);
    batch.set(nameDoc, { uid: 'alice' });
    batch.set(publicDoc, entry.publicData || entry.payload);
    await assert.rejects(batch.commit(), { code: 'permission-denied' });
  }
  const saved = await stores.alice.saveProfile(users.alice, base);
  assert.equal((await stores.guest.loadPublicProfile(saved.username)).background, saved.background);
  await assert.rejects(sdk.setDoc(sdk.doc(db.alice, 'linktreeNames', 'second-alice'), { uid: 'alice' }), { code: 'permission-denied' });
  await assert.rejects(sdk.deleteDoc(nameDoc), { code: 'permission-denied' });
  const renamed = await stores.alice.saveProfile(users.alice, { ...saved, username: 'alice-renamed' }, saved.username);
  assert.equal((await stores.guest.loadPublicProfile(renamed.username)).avatar, saved.avatar);
});

firebaseTest('published profiles contain only the ordered visible blocks and never expose hidden thumbnails or URLs', async () => {
  const website = { label: 'Website', url: 'https://example.com/' };
  const hidden = { kind: 'youtube', label: 'Private demo', url: 'https://youtu.be/private-video', hidden: true, thumbnail: png };
  const heading = { kind: 'heading', label: 'Projects', url: '' };
  const music = { kind: 'spotify', label: 'Music', url: 'https://open.spotify.com/track/example', featured: true };
  const privateLinks = [heading, hidden, website, music, website, hidden];
  const visibleLinks = [heading, website, music, website];
  const saved = await stores.alice.saveProfile(users.alice, profile({
    published: true, links: privateLinks, avatar: png, background: png,
  }));
  const owner = await stores.alice.loadOwnProfile(users.alice);
  assert.deepEqual(owner.links, privateLinks);
  assert.deepEqual(await stores.guest.loadPublicProfile(saved.username), { ...saved, links: visibleLinks });
  await assert.rejects(sdk.getDoc(sdk.doc(db.guest, 'linktreeAccounts', users.alice.uid)), { code: 'permission-denied' });
  const ownerRef = sdk.doc(db.alice, 'linktreeAccounts', users.alice.uid);
  const publicRef = sdk.doc(db.alice, 'linktreeProfiles', saved.username);
  const stored = (await sdk.getDoc(ownerRef)).data();
  assert.deepEqual(stored.links, visibleLinks);
  assert.deepEqual(stored.hiddenLinks, [{ ...hidden, position: 1 }, { ...hidden, position: 5 }]);
  const revision = saved.revision + 1;
  for (const invalidLinks of [
    privateLinks,
    [heading, website, { ...hidden, hidden: false }, music, website],
    [music, heading, website, website],
    [heading, website, music],
  ]) {
    const batch = sdk.writeBatch(db.alice);
    batch.set(ownerRef, { ...stored, revision });
    batch.set(publicRef, { ...saved, revision, links: invalidLinks });
    await assert.rejects(batch.commit(), { code: 'permission-denied' });
  }
  await assert.rejects(sdk.updateDoc(publicRef, { hiddenLinks: stored.hiddenLinks }), { code: 'permission-denied' });
  await assert.rejects(sdk.updateDoc(publicRef, { links: privateLinks }), { code: 'permission-denied' });
  const renamed = await stores.alice.renameAccountUsername(users.alice, 'alice-rich');
  assert.equal(await stores.guest.loadPublicProfile(saved.username), null);
  assert.deepEqual(await stores.guest.loadPublicProfile(renamed.username), { ...renamed, links: visibleLinks });
});

firebaseTest('all supported rich blocks publish with maximum encoded images', async () => {
  function maxImage(format, limit) {
    const prefix = format === 'png' ? 'data:image/png;base64,iVBORw0KGgo' : 'data:image/webp;base64,';
    return prefix + 'A'.repeat(limit - prefix.length);
  }
  const thumbnail = maxImage('png', PROFILE_LIMITS.thumbnail);
  const links = Array.from({ length: PROFILE_LIMITS.links }, (_, index) => ({
    label: String(index).padEnd(PROFILE_LIMITS.label, 'ก'),
    url: ('https://example.com/' + index + '/').padEnd(PROFILE_LIMITS.url, 'a'),
    kind: 'link',
    subtitle: 'ย'.repeat(PROFILE_LIMITS.subtitle),
    thumbnail,
    featured: true,
    hidden: index % 3 === 0,
  }));
  const saved = await stores.alice.saveProfile(users.alice, profile({
    published: true,
    links,
    avatar: maxImage('png', PROFILE_LIMITS.avatar),
    background: maxImage('webp', PROFILE_LIMITS.background),
    linkLayout: 'grid',
    socialLabel: 'handle',
  }));
  assert.equal(saved.links.length, PROFILE_LIMITS.links);
  assert.equal((await stores.guest.loadPublicProfile(saved.username)).linkLayout, 'grid');
  assert.equal((await stores.guest.loadPublicProfile(saved.username)).socialLabel, 'handle');
  assert.deepEqual((await stores.guest.loadPublicProfile(saved.username)).links, links.filter(block => !block.hidden));
  assert.deepEqual((await stores.alice.loadOwnProfile(users.alice)).links, links);
  const next = await stores.alice.saveProfile(users.alice, {
    ...saved,
    links: [{ ...links[0], hidden: false }, ...links.slice(1)],
  }, saved.username);
  const renamed = await stores.alice.renameAccountUsername(users.alice, 'max-content');
  assert.deepEqual((await stores.guest.loadPublicProfile(renamed.username)).links, next.links.filter(block => !block.hidden));
  assert.equal(await stores.guest.loadPublicProfile(saved.username), null);
});
