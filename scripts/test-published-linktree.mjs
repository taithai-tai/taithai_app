import test from 'node:test';
import assert from 'node:assert/strict';
import {profilePage} from '../api/linktree.js';
test('published HTML has real links, escaped metadata, only visitor data and usable actions',async()=>{
  const profile={username:'t.demo',displayName:'Demo & family',bio:'HTML <draft>',published:true,
    links:[{label:'Listen',url:'https://example.org/',kind:'link'},{label:'Private example',url:'https://example.net/',hidden:true}],ownerUid:'must-be-private'};
  const {status,html}=await profilePage(profile.username,async()=>profile);
  assert.equal(status,200); assert.match(html,/Demo &amp; family/);assert.match(html,/HTML &lt;draft&gt;/);
  assert.match(html,/<link rel="canonical" href="https:\/\/taithai.app\/linktree\/t.demo"/);
  assert.match(html,/<a class="profile-link profile-glass"[^>]*href="https:\/\/example.org\/"/);
  assert.doesNotMatch(html,/Private example|example.net|must-be-private/);
  assert.match(html,/สำรวจแอปอื่น/); assert.match(html,/สร้าง Linktree/);
});
test('hidden, missing and unavailable pages have distinct HTTP results',async()=>{
  assert.equal((await profilePage('t.demo',async()=>null)).status,404);
  assert.equal((await profilePage('t.demo',async()=>({username:'t.demo',published:false}))).status,404);
  assert.equal((await profilePage('t.demo',async()=>{throw Error('temporarily unavailable')})).status,503);
});

test('only a published, registered old address redirects to a valid account username', async () => {
  const lookup = async () => ({ published: true, username: 'a', redirectedFrom: 't.original' });
  assert.deepEqual(await profilePage('t.original', lookup), { status: 307, redirect: 'a' });
  assert.equal((await profilePage('t.unrelated', lookup)).status, 404);
  assert.equal((await profilePage('t.original', async () => ({ ...(await lookup()), published: false }))).status, 404);
  assert.equal((await profilePage('t.original', async () => ({ ...(await lookup()), username: '//example.org/' }))).status, 404);
});
