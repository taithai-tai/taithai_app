// Public video IDs in episode order. Source: https://www.youtube.com/playlist?list=PLcPoqjZsEFNQ
// Only the private room imports this file. No media files or player resources are stored here.
export const bleach = Object.freeze({
  key: 'youtube:PLcPoqjZsEFNQ',
  name: 'บลีช เทพมรณะ [พากย์ไทย]',
  videos: Object.freeze([
    'z_69_Iz1Bqg', 'Jcb97paEk80', 'LWp1kGiYLWg', 'DQjcsg4-__s', 'q7_tubBwm0k',
    'Wr9mv9DrDs4', 'TPgz4Ffyn84', 'IPIG8ujGHYI', 'ejZ9I9rj0cs', 'EoydxiqTD90',
    'ovIsJ5dVFWU', 'D07AoCbWveU', '6qIUIghPA2w', 'C5Ojl8R7-08', 'Yk87J278BsA',
    'qIHQUBOZ9Vs', 'gpONhzKU6LA', 'yzAuVgJ-frc', '3d__yYxx2Dw', 'WvqKezLr9sU',
    'YOK5g9FLv4U', 'pP6WG1k8nMI', 'Iu_SYXtXcJw', 'EBz4BFwjNU8', 'H59vso0QaAo',
    '2mwozb8u2qY', 'M1W5SLTgXGY', 'oNvtpPBkjPA', 's_nlz2dNFao', 'cBv4KYyn0sM',
    'dLiQodgZ5bU', 'RnxDe_e2-gk', 'wGxR18enP3Y', 'IYY5wOD3pvw', 'BktzN67DbEs',
    'f9Arya2zoq4', 'zNwncBxnq7U', '13gS8UqzfSg', '5x8Otw5wGmI', '89nJblwOxCc',
    'umD-Fe0sJB4', 'iv8pRzT8dCI', '8Js2sThFsRE', 'Y55aOEO4ivg', 'yovTh7K3ds8',
    'wo5WeUmRDdg', '8KZd98608lA', 'hRKvN7kAhP8', 'Z7yS28OIMD0', 'Hb6c74fuuQo',
    'ehD8CfzieRE'
  ])
});

export function episodeURL(number, play = false) {
  if (!Number.isInteger(number) || number < 1 || number > bleach.videos.length) return null;
  const id = bleach.videos[number - 1];
  if (!/^[\w-]{11}$/.test(id)) return null;
  const url = new URL('https://www.youtube-nocookie.com/embed/' + id);
  url.searchParams.set('playsinline', '1');
  url.searchParams.set('rel', '0');
  if (play) url.searchParams.set('autoplay', '1');
  return url.href;
}

// Treat the series as one library entry. Individual episodes stay out of the file queue.
export function withSeries(rows, enabled) {
  if (!enabled || rows.some(item => item.key === bleach.key)) return rows;
  return [bleach, ...rows];
}

export function matchesTitle(item, query) {
  const name = item === bleach ? item.name + ' bleach ani-one youtube' : item.name;
  return name.toLowerCase().includes(query);
}

export function bindSeries({ $, t, getOwner }) {
  const modal = $('seriesDialog');
  const list = $('episodeGrid');
  const host = $('episodePlayer');
  const count = bleach.videos.length;
  let selected = 0;
  const label = n => t('ตอนที่ ', 'Episode ') + n;
  const storageKey = uid => 'taiflix:last-episode:' + uid + ':' + bleach.key;

  function last(uid) {
    try {
      const n = Number(localStorage.getItem(storageKey(uid)));
      if (episodeURL(n)) return n;
    } catch { /* Choosing an episode does not depend on storage access. */ }
    return 1;
  }

  function card(open) {
    const row = document.createElement('li');
    row.className = 'posterRow seriesRow';
    const button = document.createElement('button');
    button.className = 'card';
    button.type = 'button';
    button.id = 'bleachCard';
    button.setAttribute('aria-haspopup', 'dialog');
    button.onclick = open;
    const art = document.createElement('span');
    art.className = 'cover';
    art.setAttribute('aria-hidden','true');
    const mark = document.createElement('b');
    mark.textContent = 'BLEACH';
    const source = document.createElement('small');
    source.textContent = 'YouTube';
    art.append(mark,source,$('watch').querySelector('svg').cloneNode(true));
    const name = document.createElement('strong');
    name.textContent = t('บลีช เทพมรณะ','BLEACH');
    const meta = document.createElement('small');
    meta.textContent = t('พากย์ไทย · '+count+' ตอน','Thai dub · '+count+' episodes');
    button.setAttribute('aria-label', name.textContent+' · '+meta.textContent+' · YouTube');
    button.append(art,name,meta);
    row.append(button);
    return row;
  }

  function clear() {
    host.replaceChildren();
    list.replaceChildren();
    $('episodeNumber').textContent = '';
    selected = 0;
  }
  function close() {
    clear();
    modal.close();
  }
  modal.addEventListener('close', () => { if (!modal.open) clear(); });
  $('seriesClose').onclick = close;

  function select(n, play = true) {
    const uid = getOwner();
    const url = episodeURL(n, play);
    if (!uid || !url || !modal.open || n === selected) return;
    selected = n;
    const frame = document.createElement('iframe');
    frame.title = bleach.name + ' · ' + label(n) + ' · YouTube';
    frame.allowFullscreen = true;
    frame.allow = "autoplay; encrypted-media; picture-in-picture; camera 'none'; microphone 'none'; geolocation 'none'";
    // Identify the embedding site to YouTube without sending the private path or query.
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.src = url;
    host.replaceChildren(frame);
    $('episodeNumber').textContent = label(n) + ' / ' + count;
    $('episodePrev').disabled = n === 1;
    $('episodeNext').disabled = n === count;
    for (const btn of list.children) {
      if (Number(btn.value) === n) btn.setAttribute('aria-current','true');
      else btn.removeAttribute('aria-current');
    }
    const active = list.children[n - 1];
    list.scrollTop = active.offsetTop - (list.clientHeight - active.offsetHeight) / 2;
    modal.scrollTop = 0;
    if (play) {
      try { localStorage.setItem(storageKey(uid), String(n)); } catch { /* Session only. */ }
    }
  }
  $('episodePrev').onclick = () => select(selected - 1);
  $('episodeNext').onclick = () => select(selected + 1);
  list.onclick = e => {
    const btn = e.target.closest('button');
    if (btn) select(Number(btn.value));
  };

  function open() {
    const uid = getOwner();
    if (!uid || modal.open) return;
    clear();
    list.replaceChildren(...bleach.videos.map((_, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.value = String(i + 1);
      btn.textContent = btn.value.padStart(2,'0');
      btn.setAttribute('aria-label',label(i+1));
      return btn;
    }));
    $('seriesClose').setAttribute('aria-label', t('ปิดเครื่องเล่น','Close player'));
    $('episodePrev').setAttribute('aria-label', t('ตอนก่อนหน้า','Previous episode'));
    $('episodeNext').setAttribute('aria-label', t('ตอนถัดไป','Next episode'));
    modal.showModal();
    select(last(uid), false);
  }
  return { open, close, card };
}
