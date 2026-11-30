/** Draw the studio's fixed, native-resolution pixel scenery. */
export function drawStage(canvas) {
  const width = 384;
  const height = 176;
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return;
  context.imageSmoothingEnabled = false;

  const rect = (x, y, w, h, color) => {
    context.fillStyle = color;
    context.fillRect(x, y, w, h);
  };

  rect(0, 0, width, height, "#1d1935");
  rect(0, 0, width, 8, "#18152c");
  rect(0, 8, width, 1, "#292240");
  rect(0, 9, width, 5, "#231d3a");
  rect(0, 126, width, 9, "#18152d");
  rect(0, 128, width, 1, "#302749");

  // Staggered acoustic panels on the two side walls.
  for (const side of [0, 342]) {
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 3; col++) {
        const x = side + col * 15 - (row % 2) * 6;
        const y = 19 + 16 * row;
        rect(x, y, 13, 13, row % 2 ? "#221c39" : "#241d3d");
        rect(x + 1, y + 1, 11, 1, "#2a2243");
        rect(x + 1, y + 11, 11, 1, "#1a162e");
      }
    }
  }

  // Picture window and the evening sky, painted in flat bands.
  rect(35, 16, 314, 108, "#161329");
  rect(37, 18, 310, 104, "#3a2e53");
  rect(40, 21, 304, 97, "#211a3b");
  const skyBands = [
    [23, 18, "#292044"], [41, 17, "#2d2348"], [58, 15, "#32264d"],
    [73, 14, "#392952"], [87, 13, "#422e59"], [100, 16, "#49335e"],
  ];
  for (const [y, h, color] of skyBands) rect(42, y, 300, h, color);

  // Sparse stars and a little waning moon.
  const stars = [
    [51, 34], [63, 51], [78, 29], [91, 57], [110, 38], [127, 30],
    [151, 49], [165, 36], [179, 65], [198, 31], [214, 44], [234, 59],
    [250, 29], [268, 50], [281, 39], [303, 30], [319, 62], [330, 42],
  ];
  for (const [index, [x, y]] of stars.entries()) {
    rect(x, y, 1, 1, index % 4 ? "#63517c" : "#8a73a5");
  }
  rect(96, 42, 3, 1, "#7c668f");
  rect(97, 41, 1, 3, "#7c668f");
  rect(225, 33, 3, 1, "#7b6798");
  rect(226, 32, 1, 3, "#7b6798");
  rect(297, 50, 6, 2, "#776187");
  rect(295, 52, 7, 2, "#776187");
  rect(294, 54, 6, 4, "#776187");
  rect(295, 58, 7, 2, "#776187");
  rect(297, 60, 6, 2, "#776187");
  rect(302, 58, 3, 2, "#776187");

  // Pixel clouds and two layers of the city.
  rect(47, 71, 39, 2, "#34274e");
  rect(53, 69, 19, 2, "#34274e");
  rect(118, 63, 23, 2, "#30254a");
  rect(123, 61, 10, 2, "#30254a");
  rect(241, 71, 34, 2, "#33264e");
  rect(252, 69, 18, 2, "#33264e");
  rect(311, 76, 26, 2, "#372952");
  const farBuildings = [
    [43, 92, 14], [58, 85, 14], [74, 96, 10], [84, 79, 20],
    [105, 86, 17], [124, 94, 17], [141, 78, 19], [162, 101, 16],
    [178, 85, 21], [198, 92, 17], [215, 81, 13], [229, 88, 18],
    [246, 97, 16], [262, 80, 16], [278, 92, 22], [302, 85, 12],
    [314, 97, 13], [327, 89, 14],
  ];
  for (const [index, [x, y, w]] of farBuildings.entries()) {
    rect(x, y, w, 116 - y, index % 2 ? "#392b52" : "#3e2d58");
    if (index % 3 === 1) rect(x + 3, y - 3, w - 6, 3, "#392b52");
    if (index % 5 === 3) rect(x + Math.floor(w / 2), y - 7, 1, 7, "#3e3058");
  }

  const frontBuildings = [
    [42, 99, 16], [57, 105, 19], [76, 92, 15], [92, 104, 22],
    [114, 98, 13], [130, 103, 23], [152, 90, 17], [171, 104, 11],
    [184, 96, 17], [201, 101, 20], [222, 109, 10], [233, 97, 19],
    [253, 91, 14], [267, 106, 20], [288, 99, 18], [307, 102, 16],
    [325, 98, 17],
  ];
  for (const [index, [x, y, w]] of frontBuildings.entries()) {
    rect(x, y, w, 116 - y, index % 2 ? "#2c2245" : "#2f2449");
    if (index % 4 === 2) {
      rect(x + 4, y - 3, w - 8, 3, "#302349");
      rect(x + Math.floor(w / 2), y - 7, 1, 4, "#47315d");
    }
    for (let wy = y + 4; wy < 114; wy += 4) {
      for (let wx = x + 3; wx < x + w - 2; wx += 5) {
        const glow = (wx * 3 + wy + index) % 8;
        if (glow < 5) rect(wx, wy, 2, 1, glow === 0 ? "#795579" : "#593d69");
      }
    }
  }

  // Window mullions, sill, and low stage floor.
  for (const x of [113, 191, 269]) {
    rect(x - 1, 22, 4, 97, "#211a36");
    rect(x, 22, 1, 97, "#3e3157");
  }
  rect(42, 23, 300, 1, "#43345b");
  rect(40, 116, 304, 3, "#2b2243");
  rect(33, 120, 318, 2, "#48375f");
  rect(33, 122, 318, 3, "#241c3c");
  rect(0, 134, width, 42, "#1a1730");
  rect(0, 135, width, 1, "#3a2d50");
  const tileRows = [[136, 141], [141, 149], [149, 160], [160, 176]];
  for (const [row, [start, end]] of tileRows.entries()) {
    for (let y = start; y < end; y++) {
      const scale = 1 + (y - 136) / 55;
      for (let col = -7; col < 7; col++) {
        const left = Math.round(192 + col * 29 * scale);
        const right = Math.round(192 + (col + 1) * 29 * scale);
        const color = (row + col) % 2 === 0 ? "#231d39" : "#201b35";
        rect(left, y, right - left, 1, color);
        if (y === start || col % 3 === 0) rect(left, y, y === start ? right - left : 1, 1, "#2b2341");
      }
    }
  }

  // A monitor and two little audio racks frame the character platforms.
  rect(0, 106, 34, 7, "#221a36");
  rect(0, 106, 35, 2, "#453359");
  rect(0, 112, 31, 29, "#1b172e");
  rect(24, 113, 3, 26, "#352949");
  rect(7, 87, 18, 15, "#17142a");
  rect(8, 88, 16, 12, "#4b3861");
  rect(10, 90, 12, 8, "#262b47");
  for (const [index, amplitude] of [1, 2, 4, 2, 5, 3, 1, 2].entries()) {
    rect(12 + index, 96 - amplitude, 1, amplitude, "#636080");
  }
  rect(14, 102, 4, 4, "#35294a");
  rect(10, 105, 11, 1, "#574068");
  rect(355, 106, 28, 34, "#171329");
  rect(355, 106, 28, 2, "#443354");
  rect(358, 110, 22, 26, "#241d38");
  for (const y of [112, 120, 128]) {
    rect(359, y, 20, 5, "#352746");
    rect(361, y + 2, 2, 1, "#82618c");
    rect(365, y + 2, 1, 1, "#626082");
    rect(370, y + 2, 7, 1, "#251d37");
  }
  rect(361, 98, 16, 6, "#322442");
  rect(364, 96, 10, 2, "#49355b");
  rect(364, 100, 2, 1, "#745879");
  rect(369, 100, 5, 1, "#5c476c");
}
