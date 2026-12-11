// Writes public/samples/biology-101-cell-energy.pdf, the first-run sample
// document (src/features/settings/sampleContent.ts).
//
// The PDF is written by hand: four pages of standard Helvetica text, no
// embedded fonts, no dependencies. The trailer /ID is fixed, and pdf.js
// uses /ID[0] as fingerprints[0], so the sample's docId is known without
// loading pdf.js at seed time. tests/seed.test.ts checks it with pdf.js.
//
// The script also prints the page-point boxes of the highlighted words,
// for SAMPLE_HIGHLIGHTS in sampleContent.ts.
//
// Run from the repo root: node scripts/generate-sample-pdf.mjs

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN_X = 72;
const TEXT_W = PAGE_W - 2 * MARGIN_X;
const TOP = 720;

// Helvetica advance widths (1/1000 em) for ASCII 32..126, from the AFM.
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const FONTS = {
  body: { res: 'F1', name: 'Helvetica' },
  bold: { res: 'F2', name: 'Helvetica-Bold' },
  italic: { res: 'F3', name: 'Helvetica-Oblique' },
  mono: { res: 'F4', name: 'Courier' },
};

function textWidth(text, font, size) {
  if (font === 'mono') return text.length * 600 * size / 1000;
  // Bold runs about 5% wider; headings are never wrapped, so this is enough.
  const scale = font === 'bold' ? 1.05 : 1;
  let w = 0;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    w += code >= 32 && code <= 126 ? HELVETICA[code - 32] : 556;
  }
  return w * scale * size / 1000;
}

function wrap(text, font, size, width) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, font, size) > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Block types: h1, sub, h2, p, li (hanging indent), eq (monospace line).
const PAGES = [
  [
    ['h1', 'Biology 101: Cell energy'],
    ['sub', 'Chapter 3 reading. A sample document from Learn Desk.'],
    ['h2', '3.1 Why cells need energy'],
    ['p', 'Every living cell does work. It builds proteins, copies DNA, moves molecules across its membrane and, in muscle cells, contracts. All of this work is paid for with one small molecule: adenosine triphosphate, or ATP.'],
    ['p', 'ATP stores energy in the bonds between its three phosphate groups. When a cell breaks off the last phosphate, ATP becomes ADP and releases a burst of usable energy. The cell then rebuilds ATP from ADP, so the same molecules are used again and again, thousands of times a day.'],
    ['p', 'Cells get the energy to rebuild ATP from food. Plants, algae and some bacteria make their own food from light in a process called photosynthesis. Almost all living things, plants included, then release the energy stored in food through cellular respiration.'],
    ['p', 'The two processes are linked. The products of one are the starting materials of the other, which is why biologists often describe them as two halves of a single cycle of energy.'],
    ['p', 'Try it in Learn Desk: select a word on this page and tap Save. The word is added to Bookmarks with a translation and a link back to this page.'],
  ],
  [
    ['h2', '3.2 Photosynthesis'],
    ['p', 'Photosynthesis takes place in chloroplasts, small green organelles found in the leaves of plants. The green color comes from chlorophyll, a pigment that absorbs red and blue light and reflects green light.'],
    ['p', 'Photosynthesis is the process in which plants use light energy to turn carbon dioxide and water into glucose and oxygen.'],
    ['eq', '6 CO2 + 6 H2O + light energy -> C6H12O6 + 6 O2'],
    ['p', 'The process has two stages. In the light-dependent reactions, chlorophyll captures light and uses its energy to split water. This releases oxygen and produces ATP and NADPH, two energy carriers.'],
    ['p', 'In the Calvin cycle, the chloroplast uses that ATP and NADPH to fix carbon dioxide from the air into sugar. The glucose made here can be burned for energy, stored as starch or used to build cellulose for cell walls.'],
    ['p', 'The oxygen we breathe is a by-product of photosynthesis. Over billions of years, photosynthesis has filled the atmosphere with the oxygen that animals need for respiration.'],
  ],
  [
    ['h2', '3.3 Mitochondria and cellular respiration'],
    ['p', 'Most of the ATP in an animal cell is made in the mitochondria. These bean-shaped organelles are often called the powerhouses of the cell. Each one has two membranes, and the inner membrane is folded into ridges called cristae that give it a large surface for making ATP.'],
    ['p', 'Cellular respiration releases the energy stored in glucose. It happens in three stages:'],
    ['li', '1. Glycolysis splits glucose into two molecules of pyruvate in the cytoplasm and makes 2 ATP.'],
    ['li', '2. The Krebs cycle, inside the mitochondria, breaks pyruvate down to carbon dioxide and loads energy carriers.'],
    ['li', '3. The electron transport chain on the inner membrane uses oxygen to make about 26 to 28 more ATP.'],
    ['eq', 'C6H12O6 + 6 O2 -> 6 CO2 + 6 H2O + about 30 ATP'],
    ['p', 'Aerobic respiration needs oxygen, which is why we breathe. When oxygen runs short, for example in a sprinting muscle, cells switch to fermentation. Fermentation makes only 2 ATP per glucose and produces lactic acid.'],
  ],
  [
    ['h2', '3.4 Review questions'],
    ['li', '1. Which organelle carries out photosynthesis?'],
    ['li', '2. What are the three stages of cellular respiration?'],
    ['li', '3. Why do biologists call mitochondria the powerhouses of the cell?'],
    ['li', '4. Write the overall equation for photosynthesis.'],
    ['li', '5. How many ATP does fermentation make from one glucose molecule?'],
    ['h2', 'Key terms'],
    ['p', 'ATP: the energy currency of the cell.'],
    ['p', 'Chlorophyll: the green pigment that absorbs light.'],
    ['p', "Mitochondria: organelles that make most of the cell's ATP."],
    ['p', 'Glycolysis: the first stage of respiration, in the cytoplasm.'],
    ['p', 'Turn these questions into flashcards on the Import tab, or open the Biology 101 deck to study the sample cards.'],
  ],
];

const STYLE = {
  h1: { font: 'bold', size: 22, before: 0, after: 8 },
  sub: { font: 'italic', size: 12, before: 0, after: 22 },
  h2: { font: 'bold', size: 15, before: 6, after: 10 },
  p: { font: 'body', size: 11.5, before: 0, after: 9, leading: 16 },
  li: { font: 'body', size: 11.5, before: 0, after: 6, leading: 16 },
  eq: { font: 'mono', size: 11, before: 2, after: 12 },
};

// Lays out a page into positioned lines.
function layout(blocks) {
  const lines = [];
  let y = TOP;
  for (const [type, text] of blocks) {
    const s = STYLE[type];
    y -= s.before;
    if (type === 'p' || type === 'li') {
      const prefix = type === 'li' ? text.slice(0, text.indexOf(' ') + 1) : '';
      const indent = textWidth(prefix, s.font, s.size);
      const wrapped = wrap(type === 'li' ? text.slice(prefix.length) : text, s.font, s.size, TEXT_W - indent);
      wrapped.forEach((line, i) => {
        y -= i === 0 ? s.size : s.leading;
        if (i === 0 && prefix) lines.push({ x: MARGIN_X, y, font: s.font, size: s.size, text: prefix.trimEnd() });
        lines.push({ x: MARGIN_X + indent, y, font: s.font, size: s.size, text: line });
      });
    } else {
      y -= s.size;
      const x = type === 'eq' ? MARGIN_X + 24 : MARGIN_X;
      lines.push({ x, y, font: s.font, size: s.size, text });
    }
    y -= s.after;
  }
  if (y < 72) throw new Error(`Page overflows: ${blocks[0][1]}`);
  return lines;
}

function escapePdf(text) {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function contentStream(lines, pageNo, pageCount) {
  const ops = ['0.12 0.11 0.09 rg'];
  for (const l of lines) {
    ops.push(`BT /${FONTS[l.font].res} ${l.size} Tf ${l.x.toFixed(2)} ${l.y.toFixed(2)} Td (${escapePdf(l.text)}) Tj ET`);
  }
  const footer = `Learn Desk sample  |  Biology 101: Cell energy  |  page ${pageNo} of ${pageCount}`;
  ops.push('0.42 0.38 0.34 rg');
  ops.push(`BT /F1 9 Tf ${MARGIN_X} 48 Td (${escapePdf(footer)}) Tj ET`);
  return ops.join('\n');
}

// Page-point box of a word in pdf.js viewport space (scale 1, y down).
function wordBox(lines, word, lineIncludes) {
  const line = lines.find(l => l.text.includes(word) && (!lineIncludes || l.text.includes(lineIncludes)));
  if (!line) throw new Error(`Word not found: ${word}`);
  const before = line.text.slice(0, line.text.indexOf(word));
  const x = line.x + textWidth(before, line.font, line.size);
  const w = textWidth(word, line.font, line.size);
  const round = n => Math.round(n * 100) / 100;
  return { x: round(x), y: round(PAGE_H - line.y - line.size * 0.8), w: round(w), h: round(line.size * 1.05) };
}

const pageLines = PAGES.map(layout);

const objects = [];
const add = body => {
  objects.push(body);
  return objects.length;
};

const catalogId = add(null);
const pagesId = add(null);
const fontIds = {};
for (const [key, f] of Object.entries(FONTS)) {
  fontIds[key] = add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f.name} /Encoding /WinAnsiEncoding >>`);
}
const fontRes = Object.entries(FONTS).map(([key, f]) => `/${f.res} ${fontIds[key]} 0 R`).join(' ');

const pageIds = pageLines.map((lines, i) => {
  const stream = contentStream(lines, i + 1, pageLines.length);
  const contentId = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
  return add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << ${fontRes} >> >> /Contents ${contentId} 0 R >>`);
});
objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
const infoId = add('<< /Title (Biology 101: Cell energy) /Author (Learn Desk) /Subject (Sample reading: photosynthesis, mitochondria and cellular respiration) /Creator (learn-desk scripts/generate-sample-pdf.mjs) >>');

const fileId = createHash('md5').update('learn-desk-sample:biology-101-cell-energy:v1').digest('hex');

let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
const offsets = [];
objects.forEach((body, i) => {
  offsets.push(Buffer.byteLength(pdf, 'latin1'));
  pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
});
const xrefAt = Buffer.byteLength(pdf, 'latin1');
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R /ID [<${fileId}> <${fileId}>] >>\nstartxref\n${xrefAt}\n%%EOF\n`;

const outDir = resolve(process.cwd(), 'public/samples');
mkdirSync(outDir, { recursive: true });
const out = resolve(outDir, 'biology-101-cell-energy.pdf');
writeFileSync(out, Buffer.from(pdf, 'latin1'));

console.log(`wrote ${out} (${Buffer.byteLength(pdf, 'latin1')} bytes, ${pageLines.length} pages)`);
console.log(`docId (pdf.js fingerprints[0]): ${fileId}`);
console.log('highlight boxes:', JSON.stringify({
  mitochondria: { pageIndex: 3, rect: wordBox(pageLines[2], 'mitochondria', 'made in the') },
  respiration: { pageIndex: 3, rect: wordBox(pageLines[2], 'respiration', 'Cellular respiration releases') },
}, null, 2));
