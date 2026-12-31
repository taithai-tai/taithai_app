import { subtitleText } from './media.js';

const captions = video => Array.from(video.textTracks || [])
  .filter(track => track.kind === 'subtitles' || track.kind === 'captions');
const audioTracks = video => Array.from(video.audioTracks || []);
const filename = file => file.name.replace(/\.[^.]+$/, '') || file.name;

function element(tag, className, parent) {
  const el = document.createElement(tag);
  el.className = className;
  if (tag === 'button') el.type = 'button';
  parent.append(el);
  return el;
}

function trackLabel(track, locale, fallback) {
  let name;
  const code = track.language?.trim().replaceAll('_', '-');
  if (code && !/^(und|mul|zxx)$/i.test(code)) {
    try { name = new Intl.DisplayNames([locale], {type:'language', fallback:'none'}).of(code); }
    catch { /* Non-standard language tags can come from the file. */ }
    name ||= code;
  }
  const label = track.label?.trim();
  const display = label && name && label !== name && label !== code ? name + ' · ' + label : label || name || fallback;
  const extra = {
    commentary: locale === 'th' ? 'เสียงวิจารณ์' : 'Commentary',
    descriptions: locale === 'th' ? 'เสียงบรรยายภาพ' : 'Audio description',
    'main-desc': locale === 'th' ? 'เสียงบรรยายภาพ' : 'Audio description',
    captions: 'CC'
  }[track.kind];
  return extra && !display.includes(extra) ? display + ' · ' + extra : display;
}

// Reuse the radio inputs so native change events don't steal keyboard focus.
function column(parent, kind, accept, session, addFiles) {
  const group = element('fieldset', 'tf-group', parent);
  const legend = element('legend', 'tf-legend', group);
  const list = element('div', 'tf-options', group);
  const hint = element('p', 'tf-hint', group);
  const picker = element('input', '', group);
  picker.type = 'file';
  picker.multiple = picker.hidden = true;
  picker.accept = accept;
  const add = element('button', 'tf-add', group);
  let pickerSession;
  add.onclick = () => { pickerSession = session(); picker.click(); };
  picker.onchange = () => {
    const files = Array.from(picker.files);
    picker.value = '';
    const stale = pickerSession !== undefined && pickerSession !== session();
    pickerSession = undefined;
    if (files.length && !stale) void addFiles(files);
  };
  const rows = [];
  return function render(title, action, help, choices) {
    legend.textContent = title;
    add.textContent = action;
    hint.textContent = help;
    while (rows.length > choices.length) rows.pop().row.remove();
    const seen = new Map();
    choices.forEach(({label, selected, choose}, i) => {
      if (!rows[i]) {
        const row = element('label', 'tf-option', list);
        const input = element('input', 'tf-radio', row);
        input.type = 'radio';
        input.name = 'tf-' + kind;
        rows.push({row, input, text:element('bdi', '', row)});
      }
      const {input, text} = rows[i];
      const number = (seen.get(label) || 0) + 1;
      seen.set(label, number);
      text.textContent = number > 1 ? label + ' (' + number + ')' : label;
      input.checked = selected;
      input.onchange = () => { if (input.checked) choose(); };
    });
  };
}

export function installTracks({video, button, language, notice}) {
  const t = (th, en) => language() ? th : en;
  const dialog = element('dialog', 'tf-tracks', document.body);
  dialog.id = 'tf-track-dialog';
  const top = element('div', 'tf-heading', dialog);
  const title = element('h2', '', top);
  title.id = 'tf-track-title';
  dialog.setAttribute('aria-labelledby', title.id);
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', dialog.id);
  const close = element('button', 'tf-close', top);
  close.textContent = '×';
  close.onclick = () => dialog.close();
  dialog.addEventListener('keydown', e => e.stopPropagation());
  const columns = element('div', 'tf-columns', dialog);
  let generation = 0, feedback = '', active = null, muted = false, buffering = false;
  const session = () => generation;
  const renderAudio = column(columns, 'audio', '.m4a,.aac,.mp3,.wav', session, addAudio);
  const renderSubs = column(columns, 'subtitles', '.srt,.vtt', session, async files => {
    const id = generation;
    let failed = false;
    for (const file of files) {
      if (id !== generation) return;
      if (!await attachSubtitles(file)) failed = true;
    }
    if (failed && id === generation) report('badSub');
  });
  const mute = element('button', 'tf-mute', dialog);
  const note = element('p', 'tf-note', dialog);
  const status = element('p', 'tf-status', dialog);
  status.setAttribute('role', 'status');
  const outside = document.createElement('span');
  outside.className = 'tf-feedback';
  outside.setAttribute('role', 'status');
  button.after(outside);
  const subtitles = new Map(), sounds = [];
  const feedbackText = {
    badSub: ['เปิดซับไม่ได้ ใช้ไฟล์ SRT หรือ VTT แบบ UTF-8 ไม่เกิน 5 MB ต่อไฟล์', 'Choose a valid UTF-8 SRT or VTT file up to 5 MB.'],
    sub: ['เพิ่มคำบรรยายแล้ว', 'Subtitles added.'],
    badAudio: ['เล่นไฟล์เสียงไม่ได้ ลองใช้ MP3, M4A, AAC หรือ WAV ที่เปิดได้ในเบราว์เซอร์นี้', 'Choose a playable MP3, M4A, AAC or WAV file.'],
    original: ['กลับมาใช้เสียงจากวิดีโอแล้ว', 'Switched back to video audio.'],
    unavailable: ['เปลี่ยนแทร็กนี้ไม่ได้บนเบราว์เซอร์นี้', 'This browser cannot switch to that track.']
  };

  function showFeedback() {
    status.textContent = feedback ? t(...feedbackText[feedback]) : '';
    outside.textContent = !dialog.open && feedback && !['sub','badSub'].includes(feedback) ? status.textContent : '';
  }
  function report(key) {
    feedback = key;
    showFeedback();
    if (key === 'sub' || key === 'badSub') notice?.(key);
  }

  function selectSub(target) {
    try {
      for (const item of captions(video)) item.mode = item === target ? 'showing' : 'disabled';
    } catch { report('unavailable'); }
    refresh();
  }

  async function attachSubtitles(file) {
    const id = generation;
    if (!file) return false;
    if (feedback === 'badSub') report('');
    let node, url;
    try {
      if (!/\.(srt|vtt)$/i.test(file.name) || !file.size || file.size > 5 * 1024 * 1024) throw Error();
      const bytes = await file.arrayBuffer();
      if (id !== generation) return false;
      const text = subtitleText(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
      node = document.createElement('track');
      node.kind = 'subtitles';
      node.label = filename(file);
      node.srclang = 'und';
      url = URL.createObjectURL(new Blob([text], {type:'text/vtt'}));
      subtitles.set(node, url);
      node.onerror = () => {
        if (id !== generation || !subtitles.delete(node)) return;
        node.remove();
        URL.revokeObjectURL(url);
        report('badSub');
        refresh();
      };
      node.onload = () => {
        if (id === generation && subtitles.has(node) && feedback !== 'badSub') report('sub');
      };
      node.src = url;
      video.append(node);
      selectSub(node.track);
      return true;
    } catch {
      if (id === generation) {
        if (node && subtitles.delete(node)) {
          node.remove();
          URL.revokeObjectURL(url);
        }
        report('badSub');
      }
      return false;
    }
  }

  // Keep just one local soundtrack loaded. The video remains the clock.
  function releaseAudio() {
    if (!active) return;
    const {player, url} = active;
    active = null;
    player.onloadedmetadata = player.onerror = null;
    player.pause();
    player.removeAttribute('src');
    player.load();
    URL.revokeObjectURL(url);
    video.muted = muted;
  }
  function audioError(entry) {
    if (active !== entry) return;
    releaseAudio();
    report('badAudio');
    refresh();
  }
  function sync(force = false) {
    if (!active) return;
    const entry = active, {player} = entry;
    try {
      player.playbackRate = video.playbackRate;
      player.volume = video.volume;
      player.muted = muted;
      const time = video.currentTime;
      const pastEnd = time >= player.duration;
      if (player.readyState && (force || (!player.seeking && Math.abs(player.currentTime - time) > .25))) {
        player.currentTime = pastEnd ? player.duration : time;
      }
      if (video.paused || video.ended || video.seeking || buffering || pastEnd) player.pause();
      else if (player.paused) {
        player.play().catch(error => {
          if (error.name !== 'AbortError') audioError(entry);
        });
      }
    } catch { audioError(entry); }
  }
  function selectAudio(track, file) {
    report('');
    releaseAudio();
    if (file) {
      muted = video.muted;
      try {
        const player = new Audio();
        const entry = active = {file, player, url:URL.createObjectURL(file)};
        player.preload = 'metadata';
        player.onerror = () => audioError(entry);
        player.onloadedmetadata = () => { if (active === entry) sync(true); };
        video.muted = true;
        player.src = entry.url;
        sync(true);
      } catch {
        releaseAudio();
        report('badAudio');
      }
    } else if (track) {
      try {
        track.enabled = true;
        if (!track.enabled) throw Error();
        for (const item of audioTracks(video)) if (item !== track) item.enabled = false;
      } catch { report('unavailable'); }
    }
    refresh();
  }
  function addAudio(files) {
    const valid = files.filter(file => /\.(mp3|m4a|aac|wav)$/i.test(file.name) && file.size);
    if (valid.length) {
      sounds.push(...valid);
      selectAudio(null, valid[0]);
    }
    if (valid.length !== files.length) report('badAudio');
  }
  mute.onclick = () => {
    muted = !muted;
    sync();
    refresh();
  };
  video.addEventListener('volumechange', () => {
    if (!active) return;
    // Native unmute must never mix two soundtracks.
    if (!video.muted) {
      muted = false;
      releaseAudio();
      report('original');
      refresh();
    } else sync();
  });
  video.addEventListener('waiting', () => { buffering = true; active?.player.pause(); });
  video.addEventListener('playing', () => { buffering = false; sync(true); });
  for (const key of ['pause','ended','seeking','error','emptied']) {
    video.addEventListener(key, () => active?.player.pause());
  }
  for (const key of ['play','seeked','ratechange','timeupdate']) {
    video.addEventListener(key, () => sync(key === 'seeked' || key === 'play'));
  }

  function refresh() {
    const locale = language() ? 'th' : 'en';
    dialog.lang = locale;
    title.textContent = t('เสียงและคำบรรยาย', 'Audio & subtitles');
    close.setAttribute('aria-label', t('ปิด', 'Close'));
    const native = audioTracks(video), subs = captions(video);
    const options = native.map((track, i) => ({
      label:trackLabel(track, locale, t('เสียง ', 'Audio ') + (i + 1)),
      selected:!active && track.enabled, choose:() => selectAudio(track)
    }));
    if (!native.length) options.push({
      label:t('เสียงจากวิดีโอ', 'Video audio'), selected:!active, choose:() => selectAudio()
    });
    for (const file of sounds) options.push({
      label:filename(file), selected:active?.file === file, choose:() => selectAudio(null, file)
    });
    renderAudio(t('เสียง', 'Audio'), t('เพิ่มเสียง', 'Add audio'), 'MP3 · M4A · AAC · WAV', options);
    const choices = subs.map((track, i) => ({
      label:trackLabel(track, locale, t('คำบรรยาย ', 'Subtitles ') + (i + 1)),
      selected:track.mode === 'showing', choose:() => { report(''); selectSub(track); }
    }));
    choices.unshift({
      label:t('ปิด', 'Off'), selected:!choices.some(c => c.selected), choose:() => { report(''); selectSub(null); }
    });
    renderSubs(t('คำบรรยาย', 'Subtitles'), t('เพิ่มคำบรรยาย', 'Add subtitles'), 'SRT · VTT   /   UTF-8', choices);
    mute.hidden = !active;
    mute.textContent = muted ? t('เปิดเสียงไฟล์ที่เพิ่ม', 'Unmute added audio') : t('ปิดเสียงไฟล์ที่เพิ่ม', 'Mute added audio');
    note.textContent = active
      ? t('เปิดเสียงในแถบวิดีโอเพื่อกลับไปใช้เสียงเดิม ไฟล์ที่เพิ่มใช้กับเรื่องนี้บนเครื่องนี้เท่านั้น',
          'Unmute the video to return to its original audio. Added files stay on this device for this film only.')
      : t('แสดงเฉพาะแทร็กที่เบราว์เซอร์อ่านได้ ไฟล์ที่เพิ่มใช้กับเรื่องนี้บนเครื่องนี้เท่านั้น',
          'Only tracks exposed by your browser are listed. Added files stay on this device for this film only.');
    showFeedback();
  }
  for (const list of [video.audioTracks, video.textTracks]) {
    for (const event of ['change','addtrack','removetrack']) list?.addEventListener(event, refresh);
  }
  button.addEventListener('click', () => {
    report('');
    refresh();
    dialog.showModal();
  });
  function reset() {
    ++generation;
    if (dialog.open) dialog.close();
    releaseAudio();
    sounds.length = 0;
    buffering = muted = false;
    for (const [node, url] of subtitles) {
      node.onload = node.onerror = null;
      node.remove();
      URL.revokeObjectURL(url);
    }
    subtitles.clear();
    report('');
    refresh();
  }
  refresh();
  return {reset, refresh, attachSubtitles};
}
