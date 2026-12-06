import { t } from './preferences.js';
let generatorPromise;

function loadGenerator() {
  if (typeof window.qrcode === 'function') return Promise.resolve(window.qrcode);
  if (!generatorPromise) {
    generatorPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/assets/qrcode.js';
      script.onload = () => typeof window.qrcode === 'function' ? resolve(window.qrcode) : reject(Error('QR_UNAVAILABLE'));
      script.onerror = () => { script.remove(); reject(Error('QR_UNAVAILABLE')); };
      document.head.append(script);
    }).catch(error => {
      generatorPromise = null;
      throw error;
    });
  }
  return generatorPromise;
}

function makeQrCanvas(generator, url) {
  const code = generator(0, 'M');
  code.addData(url);
  code.make();
  const count = code.getModuleCount();
  const cellSize = Math.max(4, Math.floor(480 / (count + 8)));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = cellSize * (count + 8);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', t('QR Code สำหรับเปิดโปรไฟล์', "QR code for this profile"));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.beginPath();
  context.roundRect(0, 0, canvas.width, canvas.height, cellSize * 2.5);
  context.fill();
  context.fillStyle = '#171715';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (code.isDark(row, col)) context.fillRect((col + 4) * cellSize, (row + 4) * cellSize, cellSize, cellSize);
    }
  }
  return canvas;
}

const trigger = document.getElementById('share-qr');
const dialog = document.getElementById('qr-dialog');
if (trigger && dialog) {
  const image = dialog.querySelector('#qr-image');
  const download = dialog.querySelector('#download-qr');
  const note = dialog.querySelector('#qr-url');
  let generation = 0;
  trigger.addEventListener('click', async () => {
    const url = trigger.dataset.url;
    if (!url || dialog.open) return;
    const current = ++generation;
    image.textContent = t('กำลังสร้าง QR Code…', "Generating QR code…");
    note.textContent = url;
    const credit = dialog.querySelector('.qr-credit a');
    if (credit) credit.href='/QR%20Code%20Generator%20/#url='+encodeURIComponent(url);
    download.hidden = true;
    dialog.showModal();
    try {
      const canvas = makeQrCanvas(await loadGenerator(), url);
      if (generation !== current || !dialog.open) return;
      image.replaceChildren(canvas);
      download.href = canvas.toDataURL('image/png');
      download.download = new URL(url).pathname.split('/').filter(Boolean).at(-1) + '-qr.png';
      download.hidden = false;
    } catch {
      if (generation === current && dialog.open) image.textContent = t('สร้าง QR Code ไม่สำเร็จ ปิดแล้วลองอีกครั้ง', "Couldn't generate the QR code. Close and try again");
    }
  });
  dialog.addEventListener('close', () => {
    generation++;
    download.removeAttribute('href');
    image.replaceChildren();
    if (!trigger.hidden) trigger.focus();
  });
}
