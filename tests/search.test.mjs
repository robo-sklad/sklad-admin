import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scriptMatch = html.match(/<script>([\s\S]*)<\/script>/);
assert.ok(scriptMatch, 'index.html must contain an inline script');
const script = scriptMatch[1];

function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing function ${name}`);
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`unclosed function ${name}`);
}

function extractConst(src, name) {
  const start = src.indexOf(`const ${name} =`);
  assert.notEqual(start, -1, `missing const ${name}`);
  const end = src.indexOf(';\n', start);
  assert.notEqual(end, -1, `unclosed const ${name}`);
  return src.slice(start, end + 1);
}

const prelude = [
  extractConst(script, 'PRODUCT_CATS'),
  extractConst(script, 'CATALOG_CATS'),
  extractConst(script, 'COLLS'),
  'const S = { procurement: null };',
  extractConst(script, 'norm'),
  extractFunction(script, 'emptyProc'),
  extractFunction(script, 'procOf'),
  'const titleOf = it => String(it.data[COLLS[it.coll].titleKey] || it.data.title || it.data.model || it.data.name || \'(без названия)\');',
  extractFunction(script, 'catLabel'),
  extractFunction(script, 'hayOf'),
  script.slice(script.indexOf('/* SEARCH_BEGIN */'), script.indexOf('/* SEARCH_END */'))
].join('\n');

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(prelude + '\nthis.matches = matches; this.searchRank = searchRank; this.hayOf = hayOf;', ctx);

const { matches, searchRank } = ctx;

function item(coll, data, extra = {}) {
  return { coll, name: extra.name || `${data.sku || data.id || 'item'}.json`, sku: extra.sku, data };
}

const catalog = [
  item('products', { sku: '30577', id: 'rezak-plazmennyy-lgk', slug: 'rezak-plazmennyy-lgk', title: 'Резак плазменный LGK IGBT', cat: 'lasers', brand: 'HUAYUAN', short: 'Инверторный аппарат воздушно-плазменной резки' }),
  item('products', { sku: '30500', id: 'ustroystvo-chpu-nw990tdca', slug: 'ustroystvo-chpu-nw990tdca', title: 'Устройство ЧПУ NW-990TDca для токарного станка', cat: 'controllers' }),
  item('products', { sku: '30501', id: 'kontroller-zk-smc01', slug: 'kontroller-zk-smc01', title: 'Контроллер одноосевой ZK-SMC01', cat: 'controllers' }),
  item('products', { sku: '30502', id: 'mufta-enkodera-e69', slug: 'mufta-enkodera-e69', title: 'Муфта энкодера E69-C06B, 6×6 мм', cat: 'mechanics' }),
  item('products', { sku: '30503', id: 'mufta-hb', slug: 'mufta-hb', title: 'Муфта кулачковая HB, 25–40 мм', cat: 'mechanics' }),
  item('products', { sku: '30504', id: 'mufta-ks19', slug: 'mufta-ks19', title: 'Муфта упругая KS19-24-06-06D, 6×6 мм', cat: 'mechanics' }),
  item('products', { sku: '30305', id: 'rezec-tokarnyy', slug: 'rezec-tokarnyy', title: 'Резец токарный с пластиной (ЧПУ)', cat: 'tools' }),
  item('products', { sku: '30570', id: 'zatyazhka-bt40', slug: 'zatyazhka-bt40', title: 'Устройство затяжки оправок BT40', cat: 'tools' }),
  item('products', { sku: '30576', id: 'stanok-plazmennoy-rezki', slug: 'stanok-plazmennoy-rezki', title: 'Станок плазменной резки ЧПУ с THC', cat: 'lasers' }),
  item('products', { sku: '30116', id: 'hj-558723052681', slug: 'blok-pitaniya-mean-well', title: 'Блок питания: 24/36/48 В', cat: 'electronics' }),
  item('spindles', { sku: '20011', id: 'shpindel-22', slug: 'shpindel-22', model: 'Шпиндель 2.2 кВт', title: 'Шпиндель 2.2 кВт' }),
  item('catalog', { sku: '40100', id: 'freza-6mm', slug: 'freza-6mm', title: 'Фреза 6 мм', cat: 'tools' }),
  item('machines', { sku: '50001', id: 'stanok-tokarnyy', slug: 'stanok-tokarnyy', title: 'Токарный станок', category: 'токарные' })
];

function found(q) {
  return catalog.filter(it => matches(it, q)).sort((a, b) => searchRank(a, q) - searchRank(b, q));
}

test('exact numeric SKU 30577 matches only that article, not every SKU containing 305', () => {
  const hits = found('30577');
  assert.deepEqual(hits.map(it => it.data.sku), ['30577']);
  assert.equal(hits[0].data.title, 'Резак плазменный LGK IGBT');
});

test('numeric prefix 3057 matches SKUs that contain those digits', () => {
  const hits = found('3057');
  assert.deepEqual(hits.map(it => it.data.sku).sort(), ['30570', '30576', '30577']);
});

test('numeric substring 305 matches SKUs containing 305 and does not use fuzzy truncation', () => {
  const hits = found('305');
  const skus = hits.map(it => it.data.sku);
  assert.ok(skus.includes('30577'));
  assert.ok(skus.includes('30500'));
  assert.ok(skus.includes('30305'));
  assert.equal(skus.includes('20011'), false);
  assert.equal(hits[0].data.sku.startsWith('305') || hits[0].data.sku === '305', true);
});

test('exact SKU match ranks ahead of other numeric hits', () => {
  const hits = found('30577');
  assert.equal(searchRank(hits[0], '30577'), 0);
  const mixed = [
    item('products', { sku: '130577', id: 'other', title: 'Другой товар' }),
    item('products', { sku: '30577', id: 'rezak', title: 'Резак плазменный LGK IGBT' })
  ].filter(it => matches(it, '30577')).sort((a, b) => searchRank(a, '30577') - searchRank(b, '30577'));
  assert.deepEqual(mixed.map(it => it.data.sku), ['30577', '130577']);
});

test('Russian title search still finds couplings and machine-related cards', () => {
  const couplings = found('муфта');
  assert.deepEqual(couplings.map(it => it.data.sku).sort(), ['30502', '30503', '30504']);
  const machines = found('станки');
  assert.ok(machines.some(it => it.data.sku === '30500'));
  assert.ok(machines.some(it => it.coll === 'machines'));
});

test('Latin brand/model search still works', () => {
  assert.deepEqual(found('LGK').map(it => it.data.sku), ['30577']);
  assert.ok(found('NW-990').some(it => it.data.sku === '30500'));
});

test('mixed text and numeric query still uses title digits', () => {
  const hits = found('муфта 6');
  assert.ok(hits.some(it => it.data.sku === '30502'));
  assert.ok(hits.some(it => it.data.sku === '30504'));
  assert.equal(hits.some(it => it.data.sku === '30503'), false);
});

test('numeric query does not flood results via last-two-digit fuzzy match', () => {
  const hayHitsIfFuzzy = catalog.filter(it => {
    const hay = ctx.hayOf(it);
    const t = '30577';
    return hay.includes(t) || hay.includes(t.slice(0, -2));
  });
  assert.ok(hayHitsIfFuzzy.length > 1, 'fixture must reproduce the old fuzzy flood');
  assert.equal(found('30577').length, 1);
});
