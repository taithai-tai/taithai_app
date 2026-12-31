// No media, server, browser or user account required. Use real UTF-8 parsing,
// DOM-like track lists and deterministic media events in an isolated Node process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installTracks } from '../taiflix/tracks.js';

class NodeStub extends EventTarget {
  constructor(tag) { super(); this.tag = tag; this.children = []; }
  append(node) {
    node.parent = this;
    this.children.push(node);
    if (node.tag === 'track') {
      node.track = {kind:node.kind, language:node.srclang, label:node.label, mode:'disabled'};
      this.textTracks.push(node.track);
    }
  }
  after(node) { this.parent.append(node); }
  remove() {
    const p = this.parent;
    p.children.splice(p.children.indexOf(this), 1);
    if (this.track) p.textTracks.splice(p.textTracks.indexOf(this.track), 1);
  }
  setAttribute(key, value) { this[key] = value; }
  removeAttribute(key) { delete this[key]; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  emit(key) { this.dispatchEvent(new Event(key)); }
  click() { this.onclick?.(); this.emit('click'); }
  all(name) {
    return this.children.flatMap(c => [...(c.className === name ? [c] : []), ...c.all(name)]);
  }
}
class MediaStub extends NodeStub {
  constructor() {
    super('media');
    this.paused = true;
    this.readyState = 1;
    this.currentTime = 0;
    this.duration = 120;
    this.playbackRate = 1;
    this.muted = false;
    this.volume = .6;
    this.textTracks = Object.assign([], {addEventListener(){}});
  }
  pause() { this.paused = true; }
  play() { this.paused = false; return Promise.resolve(); }
  load() { this.unloaded = true; }
}
function fixture(t, tracks) {
  const body = new NodeStub('body'), video = new MediaStub(), button = new NodeStub('button');
  const players = [], messages = [], urls = new Map();
  globalThis.document = {body, createElement:tag => new NodeStub(tag)};
  globalThis.Audio = class extends MediaStub { constructor() { super(); players.push(this); } };
  t.after(() => { delete globalThis.Audio; delete globalThis.document; });
  let issued = 0;
  t.mock.method(URL, 'createObjectURL', file => {
    const url = 'blob:fixture-' + ++issued;
    urls.set(url, file);
    return url;
  });
  t.mock.method(URL, 'revokeObjectURL', url => assert.ok(urls.delete(url)));
  if (tracks) video.audioTracks = Object.assign(tracks, {addEventListener(){}});
  body.append(video);
  body.append(button);
  const language = {th:false};
  const api = installTracks({video, button, language:() => language.th, notice:key => messages.push(key)});
  const dialog = body.all('tf-tracks')[0];
  function select(index) {
    const radio = dialog.all('tf-radio')[index];
    radio.checked = true;
    radio.onchange();
  }
  function audio(...names) {
    const picker = dialog.all('tf-group')[0].children.find(c => c.type === 'file');
    picker.files = names.map(name => new File(['fixture'], name));
    picker.onchange();
  }
  return {api, video, button, dialog, select, audio, players, messages, urls, language};
}

test('native language choices use the browser list, avoid metadata and preserve keyboard focus', t => {
  const native = [{enabled:true,language:'eng'}, {enabled:false,language:'tha',label:'5.1'}];
  const {video, api, button, dialog, language, select} = fixture(t, native);
  const hidden = {kind:'metadata',mode:'hidden'};
  const cc = {kind:'captions',mode:'showing',language:'!invalid',label:'CC'};
  video.textTracks.push(hidden, cc);
  button.click();
  assert.equal(dialog.open, true);
  assert.equal(button['aria-controls'], dialog.id);
  const rows = dialog.all('tf-option');
  assert.equal(rows.length, 4);
  assert.match(rows[1].children[1].textContent, /Thai.*5\.1/);
  select(1);
  assert.deepEqual(native.map(n => n.enabled), [false,true]);
  select(2);
  assert.equal(cc.mode, 'disabled');
  select(3);
  assert.equal(cc.mode, 'showing');
  assert.equal(hidden.mode, 'hidden');
  language.th = true;
  api.refresh();
  assert.equal(dialog.all('tf-option')[1], rows[1]);
  assert.match(rows[1].children[1].textContent, /ไทย/);
});

test('multiple local subtitles, UTF-8 validation, switching, isolated failures and URL cleanup', async t => {
  const {video, api, urls, messages, select} = fixture(t);
  const srt = new File(['1\n00:00:00,000 --> 00:00:01,000\n<b>สวัสดี</b>'], 'th.srt');
  const vtt = new File(['WEBVTT\n\n00:00.000 --> 00:02.000\nHello'], 'en.VTT');
  for (const bad of [new File(['wrong'], 'bad.srt'), new File([Uint8Array.of(255)], 'bad.vtt'),
    new File([vtt], 'bad.txt'), {name:'huge.srt',size:5242881}]) {
    assert.equal(await api.attachSubtitles(bad), false);
    assert.equal(messages.at(-1), 'badSub');
  }
  assert.equal(await api.attachSubtitles(srt), true);
  video.children[0].onload();
  assert.equal(messages.at(-1), 'sub');
  assert.match(await urls.get(video.children[0].src).text(), /WEBVTT.*00:00:01\.000\nสวัสดี\n$/s);
  await api.attachSubtitles(vtt);
  assert.deepEqual(video.textTracks.map(n => n.mode), ['disabled','showing']);
  select(2);
  assert.deepEqual(video.textTracks.map(n => n.mode), ['showing','disabled']);
  video.children[1].onerror();
  assert.equal(urls.size, 1);
  assert.equal(messages.at(-1), 'badSub');
  api.reset();
  api.reset();
  assert.equal(urls.size, 0);
  assert.equal(video.textTracks.length, 0);
});

test('a slow subtitle read cannot follow the user to a different film', async t => {
  const {video, button, dialog, api, urls, messages} = fixture(t);
  button.click();
  const pending = api.attachSubtitles(new File(['00:00.000 --> 00:01.000\nLater'], 'late.vtt'));
  api.reset();
  assert.equal(await pending, false);
  assert.equal(dialog.open, false);
  assert.equal(urls.size + messages.length + video.children.length, 0);
});

test('duplicate languages are distinguishable and a stale picker cannot attach to a new film', t => {
  const {api, button, dialog, audio, players} = fixture(t, [
    {enabled:true, language:'en'}, {language:'en'}, {language:'en', kind:'commentary'}
  ]);
  button.click();
  const names = dialog.all('tf-option').map(row => row.children[1].textContent);
  assert.deepEqual(names.slice(0,3), ['English', 'English (2)', 'English · Commentary']);
  dialog.all('tf-add')[0].click();
  api.reset();
  audio('stale.mp3');
  assert.equal(players.length, 0);
});

test('sidecar follows play, buffer, seek, rate, volume and mute, then restores original sound', t => {
  const {api, video, audio, select, players, dialog, urls} = fixture(t);
  audio('invalid.txt');
  assert.equal(players.length, 0);
  video.currentTime = 10;
  audio('one.m4a','two.mp3');
  const player = players[0];
  assert.ok(player.paused && video.muted && !player.muted);
  assert.equal(player.currentTime, 10);
  video.paused = false;
  video.emit('play');
  assert.equal(player.paused, false);
  video.emit('waiting');
  assert.equal(player.paused, true);
  video.emit('playing');
  video.seeking = true;
  video.emit('seeking');
  assert.equal(player.paused, true);
  video.currentTime = 64;
  video.seeking = false;
  video.emit('seeked');
  assert.equal(player.currentTime, 64);
  assert.equal(player.paused, false);
  video.playbackRate = 1.5;
  video.emit('ratechange');
  video.volume = .25;
  video.emit('volumechange');
  assert.equal(player.playbackRate, 1.5);
  assert.equal(player.volume, .25);
  dialog.all('tf-mute')[0].click();
  assert.equal(player.muted, true);
  select(2);
  assert.ok(player.paused && player.unloaded && players[1].muted);
  assert.equal(urls.size, 1);
  video.muted = false;
  video.emit('volumechange');
  assert.ok(players[1].paused && players[1].unloaded && !video.muted);
  assert.equal(urls.size, 0);
  api.reset();
  assert.equal(dialog.all('tf-option').length, 2);
});

test('failed or stale audio cannot mute the next film or leak object URLs', async t => {
  const {api, video, audio, players, urls} = fixture(t);
  video.muted = true;
  audio('first.aac');
  players[0].onerror();
  assert.equal(video.muted, true);
  video.muted = false;
  audio('second.wav');
  players[1].play = () => Promise.reject(new Error('not playable'));
  video.paused = false;
  video.emit('play');
  api.reset();
  audio('third.mp3');
  await Promise.resolve();
  assert.ok(!players[2].paused && video.muted);
  assert.equal(urls.size, 1);
  api.reset();
  assert.ok(players[2].paused && players[2].unloaded && !video.muted);
  assert.equal(urls.size, 0);
});
