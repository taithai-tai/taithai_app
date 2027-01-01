// Public video IDs by episode, starting with Ani-One Thai Dub. Only the private room loads this module.
// Keep the original card key and absolute episode numbers so existing bookmarks still work.
function season(number, first, playlist, ids) {
  return Object.freeze({ number, first, last:first+ids.length-1, playlist, ids:Object.freeze(ids) });
}
const seasons = Object.freeze([
  season(1, 1, 'PLcPoqjZsEFNQ', [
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
  ]),
  season(2, 52, 'PLCk5c6DlYMm4', [
    'mBXZ81qQG5w', 'OHXWpEAPlLw', 'V0l1QSESQCw', 'QVyA9yzCstU', 'DjjxWKhLNpo',
    'E3djXR2R1uc', 'Vp_3JdcyF7M', 'no5aGrjskOQ', '8BEx0BAhORc', '9Jt0-pyNMEE',
    '06Fa9vi7MAg', 'occskYcxMRw', 'RLP8SW5Jz34', '93mCVZ1D_8o', 'yE736sKl4Xk',
    'K65sSktyLs0', 'vs6PLIwj6yk', 'F9sfcsiy0Mc', 'C4-JsopZvPc', 'JxaYKwmuo1w',
    'sil1xwbKj-k', 'OA2EzmmtF-g', '7P-rOr_BSAg', 'imJQUGq4Ohc', 'x4grUUmKXOo',
    'NurgVcKSqbY', '6GcMwR8MKUY', 'lSP3orxFvs8', '65ThKu3RO4w', 'LOoxEcibQfw',
    'fF3bUhBOXQI', 'S2O4MGAe_oQ', 'cNQ9h04TjB8', '1yp9y2AYXJo', 'll3dT2wl_Ro',
    'YHwThEjPNMI', 'mqf94cbdt0Q', 'T5UDwmNvTX8', 'u-bq5rzYWqU', 'WNezY1zTwx8',
    '9lX3bhRRcCc', 'TETCd7sdyxA', 'y4MSzanKOok', 'tguU-T8rMXY', 'xqi1PWUd46I',
    'uY3Ce-qtei8', 'AY1Nn9YYD8U', 'PF85eHwKHdA', 'UPn8FRt0Mf0', 'A7g7X1tvzIo',
    '62yHTJeGnOc', 'lPfbfc17Ce8', '_U_Jyqcbqp0', 'x_mNCRiu8Rw', 'KK5jjm1XHVc',
    'KVIAmA5g2WI', 'JGhkTCI9P-M', 'NsMTQfos-tE'
  ]),
  season(3, 110, 'PLJm2fMKg1xsw', [
    'bcs58WtsQbU', '5nBPC_G16yQ', 'h-nKvUm6TG0', 'gCfLUY_AK7o', 'GlscHMi6cQA',
    'b8X3PLEP2ho', 'ju815fxa0l8', 'JaJj5tEf4Z8', '4Ibintil8Io', 'Ggpant5o1w8',
    'FTK1tWOd0yk', 'BBPXm0pexFs', '31lquVBGOv4', 'h9VAns2gPtc', 'Amo-Sl39N40',
    'k9cTzGqu2vQ', 'DMI6qyiKzyA', '444TiJ51smc', 'AtYYZzVVjQo', 'deq_rKlael8',
    'PBdm0-7bUJ8', '6kTTrvrcUl4', 'pyjfPnLR150', 'qzYVhkEG7NE', 'fT2_BxeKFNY',
    'fe9AIaDnuvQ', 'DxWezOwCViM', 'ZcYA-vWa_Uk', '3bnU_3FECio', '32aSR5e5Igs',
    '_TxLxYG97X8', 'BT8TzvDs24s', 'Ux3VAQN4ZS0', 'vLkDPk2GuTw', 'scuYiyRLsis',
    'qv-DwW49gkk', 'CkxnahFnnUs', 'HwvesDk2odE', 'C9T6xH9uxCw', 'IyRAUzDQzTk',
    'aWOvvZWJl6A', 'xuCWYiGdL50', 'LPis050C7sc', 'xDZF6BJ6-lw', 'W1r4vOXgk6s',
    'zpGvZ0w6HtE', 'euZgM21ZCTc', 'FSRHuL17EAQ', '7P04JIxS_Po', 'JsjICU1y5M4',
    'S5F6CFKwjgY', '6shkA6Al6wo', 'swoAUkVDtEQ', 'EKKUKC7DYL0', '5MZdCrG8Y4o',
    'V3cY_Iiyk08', 'SWrUa_pZWus', 'P4J25X4GmIU'
  ]),
  season(4, 168, 'PLEHLTz-OdkEo', [
    'SO_PgEJThZk', 'SejsGk4D2WE', 'M4OFHKnEY6Y', 'HsujRqE0WOc', 'YfPxry9jAd0',
    '21zNZy1gi6M', '9SXumOktF2Q', 'vUupdHpPYNo', 'xCYTZF0V0Mo', '5PH--6mjHvU',
    'y-0BPHD5Q1w', 'IAtscRhhhPQ', 'KMf_VKwWHfU', 'sRfO6-xu1kQ', '8_80LlYectM',
    'MbIhP39GPLY', 'V4qf4kKsQPc', '2X7iyQ-xRkc', 'otDo_8mEnbc', 't6e550SNHhk',
    'ofEF_UbCBtg', 'NHrKpxlZeKc', 'bdiJEuKhb2U', 'gCF65mJPMr0', 'uxvPgYPOE60',
    '6SumLzsHzQk', 'Nt-z7_KpNEs', 'VqeSHFjrKmg', 'KWqKG7Dhtdg', 'OG87B0gb6G0',
    'K-pLExzgHGU', '74zfykGqggQ', 'XLdUh41E8xE', 'VLapdgBLCtw', 'ScZ76JjiWjo',
    'f0iyGnmtpRw', 'oFMaYuJwjtw', 'xr7OhQDJzSo', '1qX9obXbLc4', 'XQKWzJgRdBA',
    'iAW3hn1T_Rw', 'lRMXP8i14X8', 'pY7GYQ_EK_o', 'O-n7Yh2fiPY', '25-J8bdSO1I',
    'P4sqqUX28AI', 'dFPv2v29Pfo', 'Zq1fYCoub_4', 'k6U8-3JQBGY', 'BHn5p7TgE3w',
    'f7zf4PxVKP8', 'j7qwO3Zxqjw', 'sdHkOLUftUo', '6XyBPcE6tnM', 'fFA9fGEopCg',
    'x-rJANLgm10', '4kD2-zW1444', 'lVC2Se3cJNE', 'gGfyo9U0Vz8', 'zLs643le7bo',
    '0b_DczF-7ig', 'n-DKCGyhcr0'
  ])
]);

function defineSeries(details, seasons) {
  const videos = Object.freeze(seasons.flatMap(s => s.ids));
  const available = Object.freeze(videos.flatMap((id, i) => id ? [i + 1] : []));
  return Object.freeze({...details, seasons:Object.freeze(seasons), videos, available});
}

export const bleach = defineSeries({
  key: 'youtube:PLcPoqjZsEFNQ',
  name: 'บลีช เทพมรณะ [พากย์ไทย]',
  title: 'บลีช เทพมรณะ', english: 'BLEACH',
  cardId: 'bleachCard', channel: 'Ani-One', extra: 'bleach', dubbed: true
}, seasons);

// WND BT CH. Preserve the numbers on the clips, including the unavailable last slot.
// These nulls represent gaps in the visible playlist, not guesses at hidden video IDs.
const soulPlaylist = 'PLjeiPPKrZDXInfpxjVJ0zm95SYRYxPih1';
export const soulEater = defineSeries({
  key: 'youtube:' + soulPlaylist,
  name: 'Soul Eater ยมทูตแสบสายพันธุ์ซ่า',
  title: 'Soul Eater ยมทูตแสบสายพันธุ์ซ่า', english: 'Soul Eater',
  cardId: 'soulEaterCard', channel: 'WND BT CH', extra: 'souleater โซลอีทเตอร์ โซลอีตเตอร์'
}, [season(1, 1, soulPlaylist, [
  'HWL-p1TCtuo', 'beRRYAtcW9w', null, 'Ws5YflYIITU', 'PpRalPVbVz8',
  null, 'vudG9EvXnMM', 'wR9mu1lgSLk', 'GZqib36szio', 'peMkt24Gmcw',
  '29i0a2iPpPs', null, 'O3e5aYx3eQQ', '2CpQ21HYkA4', 'ly5zLTO3098',
  'TkKfUiA4nOY', 'W9dZt9nFR2Y', null, 'vZe-lJzgoys', 'o5XIMNc2ZBM',
  'xwKb9K1EvZ4', null, '9DL0wzd_GpA', null, null,
  null, 'hPekFwc2sWE', 'AsG6ww2Ta_s', '-FxnFZ2Qse8', '-8MTI91yJNA',
  'kuFn1LT1_WY', 'AlSucJ7_imU', 'GzEN0beTl1M', 'KgAgjs36GWc', 'If-i9CuVmU4',
  'XoAGQrWl2cY', 'UOEvIkzQB8Q', null, '5KcDEfhAGvQ', '7qkQPRFz2SQ',
  'dThyqNM-tNo', 'bErn3dq34jY', '4C333JAL6uk', 'p5pDRqsC2r8', 'Bjok557Uewk',
  'OiZPZNL86dU', 'SD3igfwb2Wg', 'NXzokbnkUs4', 'GGSSGaqoVjc', 'pL2WylGcoXg',
  null
])]);

const shows = [bleach, soulEater];
export const isSeries = item => shows.includes(item);

export function seasonOf(n, show = bleach) {
  if (!Number.isInteger(n) || !isSeries(show)) return undefined;
  return show.seasons.find(s => n >= s.first && n <= s.last);
}

export function adjacentEpisode(show, n, step) {
  if (!isSeries(show) || (step !== 1 && step !== -1)) return null;
  const i = show.available.indexOf(n);
  return i < 0 ? null : show.available[i + step] ?? null;
}

export function missingEpisodes(show) {
  const ranges = [];
  for (let i = 0; i < show.videos.length; i++) {
    if (show.videos[i]) continue;
    const first = i + 1;
    while (i + 1 < show.videos.length && !show.videos[i + 1]) i++;
    ranges.push(first === i + 1 ? String(first) : first + '–' + (i + 1));
  }
  return ranges.join(', ');
}

export function episodeURL(number, play = false, show = bleach) {
  if (!isSeries(show) || !Number.isInteger(number) || number < 1 || number > show.videos.length) return null;
  const id = show.videos[number - 1];
  if (!/^[\w-]{11}$/.test(id)) return null;
  const url = new URL('https://www.youtube-nocookie.com/embed/' + id);
  url.searchParams.set('playsinline', '1');
  url.searchParams.set('rel', '0');
  if (play) url.searchParams.set('autoplay', '1');
  return url.href;
}

// Treat the series as one library entry. Individual episodes stay out of the file queue.
export function withSeries(rows, enabled) {
  if (!enabled) return rows;
  return [...shows, ...rows.filter(row => !shows.some(show => show.key === row.key))];
}

export function matchesTitle(item, query) {
  const name = isSeries(item) ? [item.name, item.extra, item.channel, 'youtube'].join(' ') : item.name;
  return name.toLowerCase().includes(query);
}

export function bindSeries({ $, t, getOwner }) {
  const modal = $('seriesDialog');
  const list = $('episodeGrid');
  const host = $('episodePlayer');
  const gaps = $('episodeGaps');
  let show = null;
  const picker = $('seasonPicker');
  let selected = 0, browsing = null;
  const label = n => t('ตอนที่ ', 'Episode ') + n;
  const storageKey = uid => 'taiflix:last-episode:' + uid + ':' + show.key;
  const title = item => t(item.title, item.english);
  const dub = () => t('พากย์ไทย', 'Thai dub');

  function last(uid) {
    try {
      const n = Number(localStorage.getItem(storageKey(uid)));
      if (episodeURL(n, false, show)) return n;
    } catch { /* Choosing an episode does not depend on storage access. */ }
    return show.available[0];
  }

  function card(item, open) {
    const row = document.createElement('li');
    row.className = 'posterRow seriesRow';
    const button = document.createElement('button');
    button.className = 'card';
    button.type = 'button';
    button.id = item.cardId;
    button.setAttribute('aria-haspopup', 'dialog');
    button.onclick = open;
    const art = document.createElement('span');
    art.className = 'cover';
    art.setAttribute('aria-hidden','true');
    const mark = document.createElement('b');
    mark.textContent = item.english.toUpperCase();
    const source = document.createElement('small');
    source.textContent = 'YouTube';
    art.append(mark,source,$('watch').querySelector('svg').cloneNode(true));
    const name = document.createElement('strong');
    name.textContent = title(item);
    const meta = document.createElement('small');
    const count = item.available.length;
    meta.textContent = (item.dubbed ? dub() : item.channel) + ' · ' + count + t(' ตอน', ' episodes');
    button.setAttribute('aria-label', name.textContent+' · '+meta.textContent+' · YouTube');
    button.append(art,name,meta);
    row.append(button);
    return row;
  }

  function clear() {
    host.replaceChildren();
    list.replaceChildren();
    picker.replaceChildren();
    browsing = null;
    show = null;
    $('seriesTitle').textContent = '';
    $('seriesSource').textContent = '';
    gaps.hidden = true;
    gaps.textContent = '';
    $('episodeNumber').textContent = '';
    selected = 0;
  }
  function close() {
    clear();
    modal.close();
  }
  modal.addEventListener('close', () => { if (!modal.open) clear(); });
  $('seriesClose').onclick = close;

  // Browsing a different season changes only the list. Keep the player and bookmark intact.
  function browse(s) {
    if (!show || !s || !modal.open || !getOwner()) return;
    if (s !== browsing) {
      browsing = s;
      list.replaceChildren(...s.ids.map((id, i) => {
        const n = s.first + i;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.value = String(n);
        btn.textContent = btn.value.padStart(2,'0');
        btn.disabled = !id;
        const unavailable = t('ไม่มีในเพลย์ลิสต์', 'Missing from playlist');
        btn.setAttribute('aria-label',id ? label(n) : label(n) + ' · ' + unavailable);
        if (!id) btn.title = unavailable;
        return btn;
      }));
    }
    const playing = seasonOf(selected, show);
    for (const btn of picker.children) {
      btn.setAttribute('aria-pressed', String(Number(btn.value) === s.number));
      btn.toggleAttribute('data-playing', Number(btn.value) === playing?.number);
    }
    for (const btn of list.children) {
      if (Number(btn.value) === selected) btn.setAttribute('aria-current','true');
      else btn.removeAttribute('aria-current');
    }
    const active = list.querySelector('[aria-current]');
    list.scrollTop = active ? active.offsetTop - (list.clientHeight - active.offsetHeight) / 2 : 0;
    modal.scrollTop = 0;
  }

  function select(n, play = true) {
    const uid = getOwner();
    const url = episodeURL(n, play, show);
    if (!uid || !url || !modal.open || n === selected) return;
    selected = n;
    const frame = document.createElement('iframe');
    frame.title = show.name + ' · ' + label(n) + ' · YouTube';
    frame.allowFullscreen = true;
    frame.allow = "autoplay; encrypted-media; picture-in-picture; camera 'none'; microphone 'none'; geolocation 'none'";
    // Identify the embedding site to YouTube without sending the private path or query.
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.src = url;
    host.replaceChildren(frame);
    $('episodeNumber').textContent = label(n) + (gaps.hidden ? ' / ' + show.videos.length : '');
    for (const step of [-1, 1]) {
      const btn = $(step === 1 ? 'episodeNext' : 'episodePrev');
      const target = adjacentEpisode(show, n, step);
      const direction = step === 1 ? t('ตอนถัดไป', 'Next episode') : t('ตอนก่อนหน้า', 'Previous episode');
      btn.disabled = target === null;
      btn.title = target === null ? direction : direction + ' · ' + label(target);
      btn.setAttribute('aria-label',btn.title);
      btn.onclick = () => select(target);
    }
    browse(seasonOf(n, show));
    if (play) {
      try { localStorage.setItem(storageKey(uid), String(n)); } catch { /* Session only. */ }
    }
  }
  list.onclick = e => {
    const btn = e.target.closest('button');
    if (btn) select(Number(btn.value));
  };

  function open(item) {
    const uid = getOwner();
    if (!uid || modal.open || !isSeries(item)) return;
    clear();
    show = item;
    $('seriesTitle').textContent = title(show);
    const info = show.dubbed ? dub() : show.available.length + t(' ตอน', ' episodes');
    $('seriesSource').textContent = [show.channel, info, 'YouTube'].join(' · ');
    const missing = missingEpisodes(show);
    gaps.hidden = !missing;
    if (missing) gaps.textContent = t('ไม่มีในเพลย์ลิสต์ ', 'Missing from playlist ') + missing;
    picker.hidden = show.seasons.length < 2;
    picker.setAttribute('aria-label',t('เลือกซีซัน','Choose season'));
    if (!picker.hidden) picker.replaceChildren(...show.seasons.map(s => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.value = String(s.number);
      btn.setAttribute('aria-controls','episodeGrid');
      const name = document.createElement('span');
      name.textContent = t('ซีซัน ', 'Season ') + s.number;
      const range = document.createElement('small');
      range.textContent = s.first + '–' + s.last;
      btn.append(name,range);
      btn.onclick = () => browse(s);
      return btn;
    }));
    $('seriesClose').setAttribute('aria-label', t('ปิดเครื่องเล่น','Close player'));
    modal.showModal();
    select(last(uid), false);
  }
  return { open, close, card };
}
