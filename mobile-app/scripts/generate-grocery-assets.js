const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let table = [];
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
    table[i] = c;
  }
  let crc = 0 ^ (-1);
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xFF];
  return (crc ^ (-1)) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([len, typeAndData, crc]);
}

function createPng(w, h, getPixel) {
  const sig = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const ihdrChunk = makeChunk('IHDR', ihdr);

  const raw = Buffer.alloc((w * 4 + 1) * h);
  let pos = 0;
  for (let y = 0; y < h; y++) {
    raw[pos++] = 0; // Filter none
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = getPixel(x, y, w, h);
      raw[pos++] = Math.min(255, Math.max(0, Math.round(r)));
      raw[pos++] = Math.min(255, Math.max(0, Math.round(g)));
      raw[pos++] = Math.min(255, Math.max(0, Math.round(b)));
      raw[pos++] = Math.min(255, Math.max(0, Math.round(a)));
    }
  }
  const idatChunk = makeChunk('IDAT', zlib.deflateSync(raw));
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));
  return Buffer.concat([sig, ihdrChunk, idatChunk, iendChunk]);
}

// Distance helper
function dist(x1, y1, x2, y2) {
  return Math.sqrt((x1 - x2) ** 2 + (y1 - y2) ** 2);
}

// Rounded rect distance (for card shapes)
function roundedBoxDist(x, y, cx, cy, halfW, halfH, r) {
  const dx = Math.abs(x - cx) - halfW + r;
  const dy = Math.abs(y - cy) - halfH + r;
  const ax = Math.max(dx, 0);
  const ay = Math.max(dy, 0);
  return Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(dx, dy), 0) - r;
}

const W = 180;
const H = 180;
const targetDir = path.join(__dirname, '..', 'assets', 'groceries');

// 1. Fresh Vegetables (Vibrant Vine Tomatoes & Fresh Leaves)
const vegPng = createPng(W, H, (x, y) => {
  // Rounded card background
  const dBox = roundedBoxDist(x, y, 90, 90, 80, 80, 32);
  if (dBox > 0) return [0, 0, 0, 0];

  // Soft cream-white card surface
  let r = 255, g = 255, b = 255, a = 255;
  const borderDist = Math.abs(dBox);
  if (borderDist < 2) {
    return [230, 230, 225, 255];
  }

  // Shadow under tomatoes
  const shadowD = dist(x, y * 1.5, 90, 165);
  if (shadowD < 45) {
    const shadowFactor = (1 - shadowD / 45) * 0.18;
    r *= (1 - shadowFactor);
    g *= (1 - shadowFactor);
    b *= (1 - shadowFactor);
  }

  // Tomato 1 (Main Red Tomato)
  const dTom1 = dist(x, y, 80, 95);
  if (dTom1 < 42) {
    const highlight = dist(x, y, 68, 80);
    const hFactor = Math.max(0, 1 - highlight / 25);
    return [
      Math.min(255, 220 + hFactor * 35),
      Math.max(0, 35 + hFactor * 80),
      Math.max(0, 30 + hFactor * 70),
      255
    ];
  }

  // Tomato 2 (Secondary Tomato)
  const dTom2 = dist(x, y, 115, 105);
  if (dTom2 < 34) {
    const highlight2 = dist(x, y, 108, 92);
    const hFactor2 = Math.max(0, 1 - highlight2 / 20);
    return [
      Math.min(255, 235 + hFactor2 * 20),
      Math.max(0, 45 + hFactor2 * 70),
      Math.max(0, 35 + hFactor2 * 60),
      255
    ];
  }

  // Green stem / calyx
  const dStem = dist(x, y, 80, 54);
  if (dStem < 12 || (dist(x, y, 70, 58) < 16 && Math.abs(y - 58) < 6) || (dist(x, y, 90, 58) < 16 && Math.abs(y - 58) < 6)) {
    return [34, 150, 60, 255];
  }
  const dStem2 = dist(x, y, 115, 72);
  if (dStem2 < 10 || (dist(x, y, 125, 75) < 12 && Math.abs(y - 75) < 5)) {
    return [40, 160, 68, 255];
  }

  return [r, g, b, a];
});

// 2. Farm Fresh Fruits (Crisp Red Apple & Juicy Orange)
const fruitPng = createPng(W, H, (x, y) => {
  const dBox = roundedBoxDist(x, y, 90, 90, 80, 80, 32);
  if (dBox > 0) return [0, 0, 0, 0];
  let r = 255, g = 255, b = 255, a = 255;
  if (Math.abs(dBox) < 2) return [230, 230, 225, 255];

  // Apple (Left)
  const dApple = dist(x, y, 70, 98);
  if (dApple < 40) {
    const hApple = dist(x, y, 58, 85);
    const fApple = Math.max(0, 1 - hApple / 24);
    return [220 + fApple * 35, 30 + fApple * 60, 40 + fApple * 50, 255];
  }
  // Apple stem
  if (Math.abs(x - 70) < 3 && y >= 50 && y <= 62) {
    return [90, 50, 20, 255];
  }
  // Apple leaf
  const dLeaf = dist(x, y, 80, 56);
  if (dLeaf < 10 && y < 60) return [46, 175, 70, 255];

  // Orange (Right)
  const dOrange = dist(x, y, 118, 102);
  if (dOrange < 36) {
    const hOrg = dist(x, y, 110, 92);
    const fOrg = Math.max(0, 1 - hOrg / 20);
    return [255, 145 + fOrg * 60, 10 + fOrg * 40, 255];
  }

  return [r, g, b, a];
});

// 3. Dairy & Milk (Cold Farm Fresh Milk Bottle & Butter)
const dairyPng = createPng(W, H, (x, y) => {
  const dBox = roundedBoxDist(x, y, 90, 90, 80, 80, 32);
  if (dBox > 0) return [0, 0, 0, 0];
  let r = 255, g = 255, b = 255, a = 255;
  if (Math.abs(dBox) < 2) return [230, 230, 225, 255];

  // Milk Bottle Body
  const dBottle = roundedBoxDist(x, y, 78, 105, 26, 42, 12);
  if (dBottle < 0) {
    // Label on bottle
    if (y >= 92 && y <= 125) {
      return [37, 99, 235, 255]; // JesFi Blue label
    }
    return [245, 248, 255, 255]; // Milky white glass
  }
  // Bottle Neck
  if (Math.abs(x - 78) < 14 && y >= 52 && y <= 66) {
    return [235, 240, 250, 255];
  }
  // Bottle Cap
  if (Math.abs(x - 78) < 17 && y >= 44 && y <= 52) {
    return [37, 99, 235, 255];
  }

  // Butter Block (Right)
  const dButter = roundedBoxDist(x, y, 124, 118, 28, 22, 6);
  if (dButter < 0) {
    return [255, 228, 94, 255]; // Golden creamy butter
  }

  return [r, g, b, a];
});

// 4. Fresh Bakery & Bread (Golden Artisanal Bread Loaf)
const bakeryPng = createPng(W, H, (x, y) => {
  const dBox = roundedBoxDist(x, y, 90, 90, 80, 80, 32);
  if (dBox > 0) return [0, 0, 0, 0];
  let r = 255, g = 255, b = 255, a = 255;
  if (Math.abs(dBox) < 2) return [230, 230, 225, 255];

  // Bread Loaf
  const dLoaf = roundedBoxDist(x, y, 90, 98, 52, 34, 18);
  if (dLoaf < 0) {
    // Crust cuts
    const cut1 = Math.abs((x - 70) - (y - 98) * 0.4);
    const cut2 = Math.abs((x - 90) - (y - 98) * 0.4);
    const cut3 = Math.abs((x - 110) - (y - 98) * 0.4);
    if ((cut1 < 3 || cut2 < 3 || cut3 < 3) && y < 105) {
      return [250, 230, 180, 255]; // Inner warm crumb
    }
    const hLoaf = Math.max(0, 1 - (y - 65) / 50);
    return [205 + hLoaf * 25, 125 + hLoaf * 35, 45 + hLoaf * 20, 255]; // Golden crust
  }

  return [r, g, b, a];
});

// 5. Crunchy Snacks & Packets
const snacksPng = createPng(W, H, (x, y) => {
  const dBox = roundedBoxDist(x, y, 90, 90, 80, 80, 32);
  if (dBox > 0) return [0, 0, 0, 0];
  let r = 255, g = 255, b = 255, a = 255;
  if (Math.abs(dBox) < 2) return [230, 230, 225, 255];

  // Snack Pouch
  const dPouch = roundedBoxDist(x, y, 86, 96, 38, 48, 14);
  if (dPouch < 0) {
    // Pouch branding band
    if (y >= 80 && y <= 116) {
      return [229, 34, 34, 255]; // JesFi Red snack pack
    }
    return [255, 180, 0, 255]; // Vibrant Yellow / Golden pouch
  }

  // Crunchy chips peeking on right
  const dChip = dist(x, y, 128, 114);
  if (dChip < 18) {
    return [245, 195, 65, 255];
  }

  return [r, g, b, a];
});

// 6. Kitchen Staples & Grains
const staplesPng = createPng(W, H, (x, y) => {
  const dBox = roundedBoxDist(x, y, 90, 90, 80, 80, 32);
  if (dBox > 0) return [0, 0, 0, 0];
  let r = 255, g = 255, b = 255, a = 255;
  if (Math.abs(dBox) < 2) return [230, 230, 225, 255];

  // Staples Bag (Chakki Atta / Rice sack)
  const dBag = roundedBoxDist(x, y, 90, 98, 42, 46, 12);
  if (dBag < 0) {
    if (y >= 85 && y <= 118) {
      return [22, 131, 74, 255]; // Eco Green Band
    }
    return [245, 235, 215, 255]; // Natural Jute / Paper Sack
  }

  // Wheat grain ear atop
  if (Math.abs(x - 90) < 4 && y >= 42 && y <= 58) {
    return [210, 160, 60, 255];
  }

  return [r, g, b, a];
});

// 7. Household Essentials (Sparkle Cleaner & Fresh Home)
const householdPng = createPng(W, H, (x, y) => {
  const dBox = roundedBoxDist(x, y, 90, 90, 80, 80, 32);
  if (dBox > 0) return [0, 0, 0, 0];
  let r = 255, g = 255, b = 255, a = 255;
  if (Math.abs(dBox) < 2) return [230, 230, 225, 255];

  // Spray Cleaner Bottle Body
  const dSpray = roundedBoxDist(x, y, 88, 108, 30, 42, 12);
  if (dSpray < 0) {
    if (y >= 96 && y <= 126) {
      return [6, 182, 212, 255]; // Cyan Fresh label
    }
    return [240, 253, 250, 255]; // Translucent clean bottle
  }

  // Trigger Spray Top
  if (Math.abs(x - 88) < 14 && y >= 58 && y <= 72) {
    return [13, 148, 136, 255];
  }
  // Spray nozzle
  if (x >= 64 && x <= 88 && y >= 54 && y <= 64) {
    return [13, 148, 136, 255];
  }

  // Fresh bubbles
  if (dist(x, y, 126, 82) < 12 || dist(x, y, 138, 104) < 9) {
    return [165, 243, 252, 255];
  }

  return [r, g, b, a];
});

fs.writeFileSync(path.join(targetDir, 'fresh-vegetables.png'), vegPng);
fs.writeFileSync(path.join(targetDir, 'farm-fruits.png'), fruitPng);
fs.writeFileSync(path.join(targetDir, 'dairy-milk.png'), dairyPng);
fs.writeFileSync(path.join(targetDir, 'bakery-bread.png'), bakeryPng);
fs.writeFileSync(path.join(targetDir, 'crunchy-snacks.png'), snacksPng);
fs.writeFileSync(path.join(targetDir, 'staples-pulses.png'), staplesPng);
fs.writeFileSync(path.join(targetDir, 'household-clean.png'), householdPng);

console.log('Successfully generated 7 vibrant grocery assets in assets/groceries/!');
