const gridSize = 32;
const pixelScale = 2;

const ink = {
  o: '#19172e', E: '#201932', F: '#ffd4a4', f: '#ffe9bd', S: '#be795f', r: '#ed9a80',
  W: '#fff4e4', D: '#343653', G: '#696588', g: '#a5a0c1', a: '#353355',
  k: '#8eeeff', b: '#47b2fd', n: '#fdb5d4', t: '#fbdd73',
  Y: '#e89c5c', M: '#71466b', P: '#b5a4dc', c: '#615986', C: '#c6c4f2',
  V: '#5c5bb6', l: '#a1edc6', m: '#f06e91',
};

const designs = {
  nay: {
    colors: { h: '#e48c3b', i: '#ffcc66', H: '#fff2ae', j: '#f6a746', J: '#ffc46b', d: '#bb5a4a', A: '#fff0a5', u: '#653e62' },
    face: [
      '.......ooooo......',
      '....oooiiHiiioo...',
      '...oiHHiiiiiihho..',
      '..oiHiiHiiiiihhho.',
      '.oiiiihiiihhihhho.',
      '.oiiihhhihhhihhhho',
      '.ohhhiFhihhFhihhho',
      '.ohiifFFhFffFhho..',
      'ohSfEfFFFFEfFfSo..',
      'oFSFFFFFFFFFFFSo..',
      '.oSFrFFFfFFFrrSo..',
      '..oSFFFFEEFFFFo...',
      '...oSFFFFFFFFo....',
      '....ooSSSSSoo.....',
      '......ooooo.......',
    ],
    eyes: { left: 4, right: 10, row: 8 },
  },
  taithai: {
    colors: { h: '#1f335a', i: '#325374', H: '#5990a8', F: '#e9ad86', f: '#ffd1a5', S: '#ad645b', r: '#df8e7c', j: '#51c8a8', J: '#aeffe0', d: '#398a8d', A: '#fff0c7', u: '#405675' },
    face: [
      '.....oooooooo.....',
      '...ooiiHHiiihho...',
      '..oiHHiiiiiihhho..',
      '.oiHiiiiihhhhhhho.',
      '.oiiiihhhhhhhhhho.',
      'oiiiihhiiihhhhhho.',
      'ohhihhFhhihFhhiho.',
      '.ohhFfFFhFffFhho..',
      'oDoFEfFFFFEfFFSo..',
      'oAoffFFFFFFFFFSo..',
      '.oSrrFFFfFFFFrSo..',
      '..oSFFFEWFFFFFo...',
      '...oSFFFFFFFFo....',
      '....ooSSSSSoo.....',
      '......ooooo.......',
    ],
    eyes: { left: 4, right: 10, row: 8 },
  },
  phone: {
    colors: { h: '#55437f', i: '#7959af', H: '#ac80e5', F: '#f7bfab', f: '#ffddc8', S: '#b77981', r: '#e590aa', j: '#ad77e8', J: '#dab5ff', d: '#7859ad', A: '#ffbbd9', u: '#544771' },
    face: [
      '.....oooooooo.....',
      '...ooAAJJJJJooo...',
      '..oAJhHHihihhJJo..',
      '.oAJhHiiiiiihhhdo.',
      '.oJhhiiiihhhhhhdo.',
      '.odhhhiihhhhhhhdo.',
      'oohhhhifhFhFhhihoo',
      'oJohiFfFhFfFFhhoJo',
      'odofEfFFFFEfFFFodo',
      'odoffFFFFFFFFFFodo',
      '.ooSrrFFfFFrrrSoo.',
      '..oSFFFFEWFFFFo...',
      '...oSFFFFFFFFo....',
      '....ooSSSSSoo.....',
      '......ooooo.......',
    ],
    eyes: { left: 4, right: 10, row: 8 },
  },
};

const jacket = [
  '....oooooooo....',
  '...oJJJSSJjjoo..',
  '..oJJjjfFjjjdjo.',
  '.oJJjjjddjjjdjjo',
  '.oJjdjjAjjjdjjdo',
  'oJjdjjAAAijdjddo',
  'ojddjjjAijjddFSo',
  'oFodjjjjjjjdoFo',
  'oSooddddddodoSo',
  '.o.oDuddDuoo.o.',
  '...oDuo.Duo....',
  '...oGDo.oGDo...',
  '..oWGDooWGDoo..',
  '..oooo.ooooo...',
];

const seatedJacket = jacket.slice(0, 5);

const raisedLeft = [
  '.ooo....',
  'oFfSo...',
  'oFSSo...',
  '.oSoo...',
  '.oJJdo..',
  '..ojjdo.',
  '...ojjdo',
  '....oooo',
];

const raisedRight = [
  '....ooo.',
  '...oSfFo',
  '...oSSFo',
  '...ooSo.',
  '..oJjdo.',
  '.oJjdo..',
  'ojddo...',
  'oooo....',
];

const mic = [
  '..ooo...',
  '.oGgDo..',
  'oGGgDoo.',
  'oGgDaao.',
  '.oDaaao.',
  '..ooaao.',
  '...oao..',
  '...oGo..',
  '...oGo..',
  '..oGao..',
  '.ooaaao.',
  'ooooooo.',
];

const flag = [
  '.oooooooo',
  'oWtWtWtWo',
  'oWtWtWtWo',
  'oWWtWtWto',
  'oWooooooo',
  'oWo......',
  'oWo......',
  'oWo......',
  'oWo......',
];

const couch = [
  '...oooooooooooooooooooooo...',
  '..oGggGGGGGGGGGGGGGGGGGGo...',
  '.ooGGGGGGGGGGGGGGGGGGGDDooo.',
  'oGgDDaDDDDDDDDDDDDDDaDDGoGGo',
  'oGGDDaDDDDDDDDDDDDDDaDDGoGDo',
  'oGGDGGGGGGGGGGGGGGGGGGGGoGDo',
  'oGGGooooooooooooooooooooGGDo',
  'oDDGGGGGGGGGGGGGGGGGGGGDDDao',
  'oaaDDDDDDDDDDDDDDDDDDDDDaaao',
  '.oooooooooooooooooooooooooo.',
  '..oaao.................oaao.',
  '..oooo.................oooo.',
];

const lounging = [
  '..oooooo............',
  '.oJjjjjjoo...oooo...',
  'oJJJJjjjddo.ouDGgo..',
  'oJJJJJJjjdoouuDGGGo.',
  'oJJJJjjjjdduuDoooooo',
  '.oJJJJjjjddDuDDGGgGo',
  '..ooJJjjddDuoooGWDoo',
  '....ooooooo....ooo..',
];

const controller = [
  '.oooooooo.',
  'ogGGGGGgGDo',
  'oGWaDkznDo',
  'oGWaDDknDo',
  'oGGDDDDDDo',
  '.oo.ooo.oo',
];

const desk = [
  '..ooooooooooooooooooooooo..',
  '.oGggGGGGGGGGGGGGGGGGGGGDo.',
  '.ooooooooooooooooooooooooo.',
  '..oGGGGGGGGGGGGGGGGGGGGDo..',
  '..oDaaDDDDDDDDDDDDDDDDDDo..',
  '..oDaooooooooooooooooDDDo..',
  '..oGDo...............oDDo..',
  '..oooo...............oooo..',
];

const forearms = [
  '.ooo.....oooooooooo.',
  'oJjdo...oFffffSSjjdo',
  'oJJdo....oFFSSjdddDo',
  '.oooo.....ooooooooo',
];

const blanket = [
  '...ooooooooooooo.....',
  '..oJJJJJJJJJJJJJoo...',
  '.oJjjjjdjjjjdjjjJuoo.',
  'oJjjjjdjjjjdjjjjjjuo.',
  'oJdjjdjjjjdjjjjjdddo.',
  '.oddddddddddddddddo..',
  '..oooooooooooooooo...',
];

const raisedArm = [
  '...ooo...',
  '..oFfSo..',
  '..oFFSo..',
  '..ooSoo..',
  '..oJJdo..',
  '...ojjdo.',
  '...oJjdo.',
  '....ojjdo',
  '....ojjdo',
  '.....oooo',
];

const bowl = [
  '..ooooooooo..',
  '.otYtYtYtYto.',
  'oWfWfWfWfWfWo',
  '.oWWWWWWWWWo.',
  '..oPCCCCCco..',
  '...ooooooo...',
];

const mug = [
  '.oooooooo.',
  'oWfWWWWWo.',
  'oWWWWWPooo',
  'oWnWnWPo.o',
  'oWWWWWPooo',
  'oCCCCCco..',
  '.oooooo...',
];

const laptop = [
  '.oooooooooo.',
  'ocPPPPPPPPPo',
  'ocCCCCCCCCPo',
  'ocCCVVCCCCPo',
  'ocCCVlCCCCPo',
  'ocCCCCCCCCPo',
  'oVccccccccVo',
  '.ooooooooooo',
  'ooooGGGGGGoo',
];

const fan = [
  '...ooooo...',
  '..oPgGgPo..',
  '.oPgGaGgPo.',
  'oPgGaaaGgPo',
  'oPGaDoDaGPo',
  'oPgGaaaGgPo',
  '.oPgGaGgPo.',
  '..oPgGgPo..',
  '...ooooo...',
  '....oGo....',
  '....oGo....',
  '...ooGoo...',
  '..oGGGGGo..',
  '..ooooooo..',
];

const camera = [
  '....oo.....',
  '.ooooo.o...',
  'oGggGooGooo',
  'oGMGGooCPGo',
  'oGGGDoocDGo',
  '.ooooo..ooo',
  '...oGo.....',
  '..oGGo.....',
  '..oaoGo....',
  '.oao.oGo...',
  '.oo...oo...',
];

const steamFrames = [
  ['..C', '.P.', 'C..', '.P.'],
  ['.C.', '..P', '.C.', 'P..'],
  ['C..', '.P.', '..C', '.P.'],
  ['.C.', 'P..', '.C.', '..P'],
];

function paint(context, rows, colors, x, y) {
  for (const [row, line] of rows.entries()) {
    for (const [column, symbol] of Array.from(line).entries()) {
      const color = colors[symbol];
      if (!color) continue;
      context.fillStyle = color;
      context.fillRect((x + column) * pixelScale, (y + row) * pixelScale, pixelScale, pixelScale);
    }
  }
}

function drawFace(context, design, colors, x, y, expression) {
  paint(context, design.face, colors, x, y);

  const { left, right, row } = design.eyes;
  if (expression === 'blink') {
    paint(context, ['FE'], colors, x + left, y + row);
    paint(context, ['FE'], colors, x + right, y + row);
  }
  if (expression === 'tired') {
    paint(context, ['EEF', 'rFF'], colors, x + left - 1, y + row);
    paint(context, ['EEF', 'rFF'], colors, x + right - 1, y + row);
    paint(context, ['oE'], colors, x + 7, y + 11);
  }
  if (expression === 'smile') {
    paint(context, ['oWo', '.o.'], colors, x + 7, y + 11);
  }
  if (expression === 'sleep' || expression === 'yawn') {
    paint(context, ['EF', 'FF'], colors, x + left, y + row);
    paint(context, ['EF', 'FF'], colors, x + right, y + row);
    paint(context, expression === 'yawn' ? ['.E.', 'EoE', '.E.'] : ['EE'], colors, x + 7, y + 11);
  }
}

function drawStanding(context, design, colors, state, frame) {
  const bob = frame % 2;
  const happy = state === 'goal';
  const live = state === 'live';

  if (happy) {
    paint(context, raisedLeft, colors, 3, 12 - bob);
    paint(context, raisedRight, colors, 21, 12 - bob);
  }
  paint(context, jacket, colors, 8, 14 - (happy ? bob : 0));
  drawFace(context, design, colors, 7, 3 - bob, happy ? 'smile' : frame === 3 ? 'blink' : 'normal');

  if (live) {
    paint(context, mic, colors, 24, 17);
    paint(context, frame % 2 ? ['..k', '.b.', 'k..'] : ['.k.', '..b', '.k.'], colors, 28, 11);
  }
  if (happy) {
    paint(context, ['.t.', 'tWt', '.t.'], colors, 2, 6 - bob);
    paint(context, ['.n..k'], colors, 21, 3 + bob);
    paint(context, flag, colors, 23, 3 - bob);
  }
}

function drawGaming(context, design, colors, frame) {
  paint(context, couch, colors, 2, 17);
  paint(context, lounging, colors, 10, 18);
  drawFace(context, design, colors, 3, 7 + (frame % 2), frame === 3 ? 'blink' : 'smile');
  paint(context, controller, { ...colors, z: frame % 2 ? colors.n : colors.k }, 15, 22);
  paint(context, ['F....F', 'S....S'], colors, 17, 23);
  paint(context, ['.tt.', 'tWWt', '.tt.'], colors, 25 + (frame % 2), 10 - (frame % 2));
}

function drawAtDesk(context, design, colors, tired, frame) {
  const bob = frame % 2;
  const faceY = tired ? 8 + bob : 9 + bob;

  paint(context, seatedJacket, colors, 8, faceY + 10);
  drawFace(context, design, colors, 7, faceY, tired ? 'tired' : frame === 3 ? 'blink' : 'normal');
  paint(context, desk, colors, 3, 22);

  if (tired) {
    paint(context, forearms, colors, 6, 20);
    paint(context, ['..k.', '.kk.', '.kb.', '..b.'], colors, 25, 12 + bob);
    paint(context, ['k'], colors, 28, 15 + frame);
  } else {
    paint(context, ['ooo', 'oFG', 'oSS'], colors, 21, 22);
    paint(context, ['.g..g..g'], colors, 22, 10);
  }
}

function drawSnack(context, design, colors, state, frame) {
  const sip = frame === 1 || frame === 2;
  const coffee = state === 'coffee';
  const faceY = 6 + Number(sip);
  const propY = coffee ? 21 - Number(sip) * 4 : 22;

  paint(context, seatedJacket, colors, 8, 17);
  drawFace(context, design, colors, 6, faceY, sip ? 'sleep' : 'smile');
  paint(context, desk, colors, 3, 23);

  if (coffee) {
    paint(context, ['oFfSo', '.oFFSo', '..ooo'], colors, 16, propY + 3);
    paint(context, mug, colors, 19, propY);
    paint(context, steamFrames[frame], colors, 24, propY - 5);
  } else {
    paint(context, bowl, colors, 14, propY);
    paint(context, sip ? ['.t.', '.Yt', '..Y'] : ['Yt...', '.Yt..', '..Yt.', '...Yt'], colors, 17, sip ? 19 : 20);
    paint(context, ['oFfSo', '.oSSo'], colors, 12, sip ? 18 : 21);
    paint(context, steamFrames[frame], colors, 26, 16);
  }
}

function drawNap(context, design, colors, frame) {
  paint(context, couch, colors, 2, 17);
  paint(context, ['..oooooo..', '.oPPCCCPo.', 'oPCCCCCcco', '.oooooooo.'], colors, 3, 18);
  drawFace(context, design, colors, 3, 7 + Number(frame === 2), 'sleep');
  paint(context, blanket, colors, 9, 19);
  paint(context, ['CC', '.C', 'CC'], colors, 22 + frame, 9 - frame);
  paint(context, ['PPP', '..P', '.P.', 'PPP'], colors, 27, 4 - Number(frame % 2));
}

function drawEquipment(context, design, colors, state, frame) {
  const nod = frame % 2;
  const faceX = state === 'chat' ? 5 : 7;
  const faceY = state === 'fan' ? 7 + nod : 6;
  paint(context, seatedJacket, colors, 7, 17);
  drawFace(context, design, colors, faceX, faceY, state === 'fan' ? 'sleep' : frame === 3 ? 'blink' : 'smile');
  paint(context, desk, colors, 3, 24);

  switch (state) {
    case 'miccheck':
      paint(context, mic, { ...colors, g: '#bfe5f2' }, 21 + nod, 15 - nod);
      paint(context, ['.FfSo', 'oFFSo', '.ooo.'], colors, 20 + nod, 21);
      paint(context, nod ? ['....k', '..k.k', 'k.k.k'] : ['.....', '....k', 'k.k.k'], colors, 26, 7);
      break;
    case 'chat':
      paint(context, laptop, colors, 18, 18);
      paint(context, ['Ffo', '.oo'], colors, 16, 22 + nod);
      paint(context, ['.oooooo.', 'oCCCCCCo', nod ? 'oCVCVCCo' : 'oCVCCVCo', 'oCCCCCCo', '.oCCooo.', '..oo....'], colors, 23, 3 - nod);
      break;
    case 'fan':
      paint(context, fan, colors, 20, 12);
      paint(context, nod ? ['.G.', 'GCG', '.G.'] : ['G.G', '.C.', 'G.G'], colors, 24, 15);
      paint(context, nod ? ['..kk', 'k...'] : ['kk..', '..kk'], colors, 20 - nod, 10 + nod);
      break;
    case 'camera':
      paint(context, camera, colors, 20, 15);
      paint(context, ['oFfSo', '.ooo.'], colors, 17, 17 + nod);
      paint(context, ['m'], colors, 22, 18);
      if (nod) paint(context, ['.n.', 'nmn', '.n.'], colors, 27, 11);
      break;
  }
}

function drawExercise(context, design, colors, state, frame) {
  const stretch = state === 'stretch';
  const dancingRight = frame >= 2;
  const sway = stretch ? 0 : dancingRight ? 1 : -1;
  const bob = frame % 2;
  const upper = stretch ? 7 - bob : 10 - bob;
  paint(context, jacket, colors, 8 + sway, 14 - bob);
  if (stretch) {
    paint(context, raisedArm, colors, 2, upper);
    paint(context, raisedArm.map((row) => Array.from(row).reverse().join('')), colors, 21, upper);
    paint(context, ['.g..', 'g...', '..g.'], colors, 1, 5 - bob);
    paint(context, ['..g.', '...g', '.g..'], colors, 27, 5 - bob);
  } else {
    paint(context, raisedLeft, colors, 3 + sway, upper + (dancingRight ? 4 : 0));
    paint(context, raisedRight, colors, 21 + sway, upper + (dancingRight ? 0 : 4));
    paint(context, ['..n', '..n', '..n', '.nn', 'nn.'], colors, 27, 3 + bob);
    paint(context, ['..k', '.kk', '..k', '.kk'], colors, 2, 7 - bob);
  }
  drawFace(context, design, colors, 7 + sway, 3 - bob, stretch ? 'yawn' : 'smile');
}

export function drawSprite(canvas, character, state, frame = 0) {
  const resolution = gridSize * pixelScale;
  if (canvas.width !== resolution) canvas.width = resolution;
  if (canvas.height !== resolution) canvas.height = resolution;
  const context = canvas.getContext('2d');
  if (!context) return;

  const design = designs[character] ?? designs.nay;
  const colors = { ...ink, ...design.colors };
  context.clearRect(0, 0, resolution, resolution);
  context.imageSmoothingEnabled = false;
  paint(context, ['..aaaaaaaaaaaaa..', 'aaaaaaaaaaaaaaaaa'], colors, 8, 28);

  if (state === 'gaming') {
    drawGaming(context, design, colors, frame);
  } else if (state === 'tired' || state === 'waiting') {
    drawAtDesk(context, design, colors, state === 'tired', frame);
  } else if (state === 'coffee' || state === 'ramen') {
    drawSnack(context, design, colors, state, frame);
  } else if (state === 'nap') {
    drawNap(context, design, colors, frame);
  } else if (state === 'miccheck' || state === 'chat' || state === 'fan' || state === 'camera') {
    drawEquipment(context, design, colors, state, frame);
  } else if (state === 'dance' || state === 'stretch') {
    drawExercise(context, design, colors, state, frame);
  } else {
    drawStanding(context, design, colors, state, frame);
  }
}
