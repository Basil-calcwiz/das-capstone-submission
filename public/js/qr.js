// Vendored minimal QR Code Generator (ISO/IEC 18004 / Kazuhiko Arase compact port)
// Pure JavaScript, zero dependencies, ES module.

const PAD0 = 0xec;
const PAD1 = 0x11;

// Galois Field GF(256) tables for Reed-Solomon error correction
const EXP_TABLE = new Uint8Array(256);
const LOG_TABLE = new Uint8Array(256);
for (let i = 0, x = 1; i < 256; i++) {
  EXP_TABLE[i] = x;
  LOG_TABLE[x] = i;
  x = (x << 1) ^ (x >= 128 ? 0x11d : 0);
}

function glog(n) {
  if (n < 1) throw new Error(`glog(${n})`);
  return LOG_TABLE[n];
}

function gexp(n) {
  while (n < 0) n += 255;
  while (n >= 256) n -= 255;
  return EXP_TABLE[n];
}

function rsMultiply(p1, p2) {
  const result = new Uint8Array(p1.length + p2.length - 1);
  for (let i = 0; i < p1.length; i++) {
    for (let j = 0; j < p2.length; j++) {
      result[i + j] ^= gexp(glog(p1[i]) + glog(p2[j]));
    }
  }
  return result;
}

function rsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    poly = rsMultiply(poly, new Uint8Array([1, gexp(i)]));
  }
  return poly;
}

function rsCompute(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      const lcoef = glog(coef);
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gexp(gen[j] + lcoef);
      }
    }
  }
  return res.slice(data.length);
}

// Version table capacities for Byte Mode with Low (L) Error Correction
// [version, totalCodewords, ecCodewords, dataCodewords]
const VERSIONS = [
  null,
  [1, 26, 7, 19],
  [2, 44, 10, 34],
  [3, 70, 15, 55],
  [4, 100, 20, 80],
  [5, 134, 26, 108],
  [6, 172, 36, 136],
  [7, 196, 40, 156],
  [8, 242, 48, 194],
  [9, 292, 60, 232],
  [10, 346, 72, 274],
];

function selectVersion(byteLength) {
  for (let v = 1; v <= 10; v++) {
    const dataCapacity = VERSIONS[v][3];
    // 4 bits mode + 8/16 bits length + data
    const charCountBits = v < 10 ? 8 : 16;
    const requiredBits = 4 + charCountBits + byteLength * 8;
    if (requiredBits <= dataCapacity * 8) {
      return v;
    }
  }
  throw new Error(`Data too large for QR generator (max 274 bytes): got ${byteLength} bytes`);
}

class BitBuffer {
  constructor() {
    this.buffer = [];
    this.length = 0;
  }
  put(num, length) {
    for (let i = 0; i < length; i++) {
      this.putBit(((num >>> (length - i - 1)) & 1) === 1);
    }
  }
  putBit(bit) {
    const bufIndex = Math.floor(this.length / 8);
    if (this.buffer.length <= bufIndex) {
      this.buffer.push(0);
    }
    if (bit) {
      this.buffer[bufIndex] |= 0x80 >>> (this.length % 8);
    }
    this.length++;
  }
}

function createQrMatrix(text) {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(text);
  const version = selectVersion(bytes.length);
  const [, totalCodewords, ecCodewords, dataCapacity] = VERSIONS[version];

  const bb = new BitBuffer();
  bb.put(0b0100, 4); // Byte mode indicator
  bb.put(bytes.length, version < 10 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) {
    bb.put(bytes[i], 8);
  }

  // End of message terminator
  const maxDataBits = dataCapacity * 8;
  const termBits = Math.min(4, maxDataBits - bb.length);
  bb.put(0, termBits);

  // Pad to whole byte
  while (bb.length % 8 !== 0) {
    bb.putBit(false);
  }

  // Pad bytes
  let padToggle = false;
  while (bb.length < maxDataBits) {
    bb.put(padToggle ? PAD1 : PAD0, 8);
    padToggle = !padToggle;
  }

  const dataBytes = new Uint8Array(dataCapacity);
  for (let i = 0; i < dataCapacity; i++) {
    dataBytes[i] = bb.buffer[i] || 0;
  }

  const ecBytes = rsCompute(dataBytes, ecCodewords);
  const finalCodewords = new Uint8Array(totalCodewords);
  finalCodewords.set(dataBytes, 0);
  finalCodewords.set(ecBytes, dataCapacity);

  // Build module matrix
  const moduleCount = version * 4 + 17;
  const matrix = Array.from({ length: moduleCount }, () => new Array(moduleCount).fill(null));

  function setPattern(row, col, pattern) {
    for (let r = 0; r < pattern.length; r++) {
      for (let c = 0; c < pattern[r].length; c++) {
        matrix[row + r][col + c] = pattern[r][c] === 1;
      }
    }
  }

  // Position detection patterns (7x7)
  const finder = [
    [1, 1, 1, 1, 1, 1, 1],
    [1, 0, 0, 0, 0, 0, 1],
    [1, 0, 1, 1, 1, 0, 1],
    [1, 0, 1, 1, 1, 0, 1],
    [1, 0, 1, 1, 1, 0, 1],
    [1, 0, 0, 0, 0, 0, 1],
    [1, 1, 1, 1, 1, 1, 1],
  ];
  setPattern(0, 0, finder);
  setPattern(0, moduleCount - 7, finder);
  setPattern(moduleCount - 7, 0, finder);

  // Separators around finders
  for (let i = 0; i < 8; i++) {
    if (i < moduleCount) {
      if (matrix[7]) matrix[7][i] = false;
      if (matrix[i]) matrix[i][7] = false;
      if (matrix[7]) matrix[7][moduleCount - 8 + i] = false;
      if (matrix[i]) matrix[i][moduleCount - 8] = false;
      if (matrix[moduleCount - 8]) matrix[moduleCount - 8][i] = false;
      if (matrix[moduleCount - 8 + i]) matrix[moduleCount - 8 + i][7] = false;
    }
  }

  // Timing patterns
  for (let i = 8; i < moduleCount - 8; i++) {
    const val = i % 2 === 0;
    if (matrix[6][i] === null) matrix[6][i] = val;
    if (matrix[i][6] === null) matrix[i][6] = val;
  }

  // Dark module
  matrix[moduleCount - 8][8] = true;

  // Format info area reservation
  for (let i = 0; i < 9; i++) {
    if (matrix[8][i] === null) matrix[8][i] = false;
    if (matrix[i][8] === null) matrix[i][8] = false;
    if (moduleCount - 1 - i >= 0) {
      if (matrix[8][moduleCount - 1 - i] === null) matrix[8][moduleCount - 1 - i] = false;
      if (matrix[moduleCount - 1 - i][8] === null) matrix[moduleCount - 1 - i][8] = false;
    }
  }

  // Fill data with standard zig-zag pattern
  let bitIndex = 0;
  const totalBits = finalCodewords.length * 8;
  for (let right = moduleCount - 1; right > 0; right -= 2) {
    if (right === 6) right--; // Skip vertical timing column
    for (let vert = 0; vert < moduleCount; vert++) {
      for (let c = 0; c < 2; c++) {
        const col = right - c;
        const upward = ((right + 1) >> 1) % 2 === 1;
        const row = upward ? moduleCount - 1 - vert : vert;

        if (matrix[row][col] === null) {
          let bit = false;
          if (bitIndex < totalBits) {
            const byte = finalCodewords[Math.floor(bitIndex / 8)];
            bit = ((byte >>> (7 - (bitIndex % 8))) & 1) === 1;
            bitIndex++;
          }
          // Mask pattern 0: (row + col) % 2 === 0
          const mask = (row + col) % 2 === 0;
          matrix[row][col] = mask ? !bit : bit;
        }
      }
    }
  }

  // Format bits for L error correction and mask 0 (0b01000)
  // Precomputed BCH format bits for L-0: 0x77c4 (15 bits)
  const formatBits = 0x77c4;
  for (let i = 0; i < 15; i++) {
    const bit = ((formatBits >>> (14 - i)) & 1) === 1;
    if (i < 6) matrix[8][i] = bit;
    else if (i < 8) matrix[8][i + 1] = bit;
    else matrix[14 - i][8] = bit;

    if (i < 8) matrix[moduleCount - 1 - i][8] = bit;
    else matrix[8][moduleCount - 15 + i] = bit;
  }

  return matrix;
}

/**
 * Generate an SVG string representing the QR code for `text`.
 * @param {string} text
 * @param {object} [options]
 * @param {number} [options.size=200]
 * @param {string} [options.color='#000000']
 * @param {string} [options.bgColor='#ffffff']
 * @returns {string} SVG XML markup
 */
export function generateQrSvg(text, { size = 200, color = '#000000', bgColor = '#ffffff' } = {}) {
  const matrix = createQrMatrix(text);
  const count = matrix.length;
  const padding = 2; // Quiet zone
  const totalSize = count + padding * 2;

  let pathData = '';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (matrix[r][c]) {
        pathData += `M${c + padding},${r + padding}h1v1h-1z `;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalSize} ${totalSize}" width="${size}" height="${size}" shape-rendering="crispEdges">
  <rect width="${totalSize}" height="${totalSize}" fill="${bgColor}" />
  <path d="${pathData}" fill="${color}" />
</svg>`;
}

/**
 * Render a QR code into a DOM container element using pure SVG DOM nodes (zero innerHTML).
 * @param {HTMLElement} container
 * @param {string} text
 * @param {object} [options]
 */
export function renderQrCode(container, text, { size = 200, color = '#000000', bgColor = '#ffffff' } = {}) {
  if (!container) return;
  const matrix = createQrMatrix(text);
  const count = matrix.length;
  const padding = 2;
  const totalSize = count + padding * 2;

  let pathData = '';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (matrix[r][c]) {
        pathData += `M${c + padding},${r + padding}h1v1h-1z `;
      }
    }
  }

  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${totalSize} ${totalSize}`);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Ticket QR Code');

  const rect = document.createElementNS(NS, 'rect');
  rect.setAttribute('width', String(totalSize));
  rect.setAttribute('height', String(totalSize));
  rect.setAttribute('fill', bgColor);

  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', pathData);
  path.setAttribute('fill', color);

  svg.append(rect, path);
  container.replaceChildren(svg);
}

export default {
  generateQrSvg,
  renderQrCode,
};
