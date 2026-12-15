import * as db from './db.js';
import { MEASURES, CATEGORIES, BRANDS, FIT, COLORS, measureKeysFor, unitOf, groupOf } from './measures.js';
import { parseSizeTable } from './sizeParser.js';
import { MAX_BACKUP_BYTES, safeFit, safeItemId, safePhoto, safeProductUrl } from './records.js';
import { extractSizeTable, identifyProduct, getAccessToken, setAccessToken, MAX_CAPTURES } from './extract.js';
import { resizeToJpeg } from './images.js';
import { compareSizes } from './recommend.js';

const view = document.getElementById('view');
const titleEl = document.getElementById('page-title');

// ---------- 유틸 ----------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n == null || n === '' ? '-' : Number(n).toString());
// 측정 이름. cm가 아닌 항목만 단위를 붙인다.
const mlabel = (k) => (MEASURES[k] ? MEASURES[k].label + (unitOf(k) === 'cm' ? '' : ` (${unitOf(k)})`) : k);
// 여러 항목의 공통 단위 (섞여 있으면 빈 문자열)
const unitFor = (keys) => (new Set(keys.map(unitOf)).size === 1 ? unitOf(keys[0]) : '');
const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
const parsedTable = (text) => {
  if (text.length > 20000) return null;
  const table = parseSizeTable(text);
  return table && table.rows.length <= 200 && table.rows.every((row) => row.size.length <= 2048) ? table : null;
};

// 사진이 없을 때 보여 줄 종류별 실루엣 (고정 문자열)
const SILHOUETTE = {
  top: '<path d="M8.5 3.5 4 5.8 2.5 10.2l3 1.1V20.5h13v-9.2l3-1.1L20 5.8l-4.5-2.3c-.6 1.5-2 2.3-3.5 2.3s-2.9-.8-3.5-2.3z"/>',
  pants: '<path d="M6.5 3.5h11l1.2 17h-4.6L12 10l-2.1 10.5H5.3z"/><path d="M6.5 6.5h11"/>',
  shoes: '<path d="M3 17.5V9.5h4l2.2 2.6c1.8.9 4.4 1.3 7.3 1.9 2.4.5 4 1.4 4 2.6v.9z"/><path d="M3 20.5h18"/>',
  etc: '<path d="M10 6a2 2 0 1 1 2.6 1.9c-.4.1-.6.5-.6.9V9.5"/><path d="M12 9.5 2.8 16.2a.9.9 0 0 0 .5 1.6h17.4a.9.9 0 0 0 .5-1.6z"/>',
};
const silhouette = (category) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${SILHOUETTE[groupOf(category)] ?? SILHOUETTE.etc}</svg>`;
const GROUP_LABELS = { top: '상의', pants: '바지', shoes: '신발', etc: '기타' };

// 조회·캡처로 자동으로 채워진 칸을 잠깐 표시
function markFilled(...els) {
  for (const el of els) {
    if (!el) continue;
    el.classList.add('filled');
    clearTimeout(el.filledTimer);
    el.filledTimer = setTimeout(() => el.classList.remove('filled'), 2500);
  }
}

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), 2200);
}

function setTitle(text, tab) {
  titleEl.textContent = text;
  document.title = `${text} · 내 옷장`;
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
}

/** 캡처 버튼 + 상태 문구. 파일(최대 3장)을 고르면 onTable({ table, colors })를 부른다. */
function captureButtonHTML() {
  return `
    <div class="capture">
      <label class="btn">캡처로 읽기<input type="file" accept="image/*" multiple data-capture hidden></label>
      <span class="hint capture-status"></span>
    </div>
    <p class="hint">표가 길면 나눠 찍은 캡처를 최대 ${MAX_CAPTURES}장까지 한 번에 고르세요.</p>`;
}

function bindCapture(root, onTable, getCategory = () => 'etc') {
  const input = root.querySelector('[data-capture]');
  const status = root.querySelector('.capture-status');
  const button = input.closest('.btn');
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    if (!files.length || input.disabled) return;
    if (files.length > MAX_CAPTURES) { toast(`캡처는 ${MAX_CAPTURES}장까지 고를 수 있어요.`); return; }
    input.disabled = true;
    button.classList.add('busy');
    status.textContent = files.length > 1 ? `캡처 ${files.length}장을 읽는 중…` : '사이즈표를 읽는 중…';
    try {
      const result = await extractSizeTable(files, getCategory());
      if (!root.contains(input) || !input.isConnected) return;
      status.textContent = '';
      onTable(result);
      toast(`사이즈 ${result.table.rows.length}개를 읽었어요. 숫자가 맞는지 확인하세요.`);
    } catch (err) {
      status.textContent = err.message;
    } finally {
      input.disabled = false;
      button.classList.remove('busy');
    }
  });
}

function sizeTableHTML(table, { highlight, keys } = {}) {
  const cols = keys ?? table.keys;
  return `
    <div class="table-wrap"><table class="size-table">
      <thead><tr><th>사이즈</th>${cols.map((k) => `<th>${esc(mlabel(k))}</th>`).join('')}</tr></thead>
      <tbody>${table.rows.map((r) => `
        <tr class="${r.size === highlight ? 'hl' : ''}"><td>${esc(r.size)}</td>${cols.map((k) => `<td>${fmt(r.values[k])}</td>`).join('')}</tr>`).join('')}
      </tbody>
    </table></div>`;
}

// ---------- 옷장 목록 ----------
const listState = { q: '', group: 'all' };

async function renderList() {
  setTitle('내 옷장', 'list');
  const items = await db.getAll();
  if (!items.length) {
    view.innerHTML = `
      <div class="empty">
        ${silhouette('etc')}
        <p>아직 등록한 옷이 없어요.</p>
        <a class="btn primary" href="#/new">첫 옷 등록하기</a>
      </div>`;
    return;
  }

  const counts = items.reduce((acc, it) => ((acc[groupOf(it.category)] = (acc[groupOf(it.category)] ?? 0) + 1), acc), Object.create(null));
  if (listState.group !== 'all' && !counts[listState.group]) listState.group = 'all';
  view.innerHTML = `
    <input class="search" type="search" placeholder="브랜드, 품번, 이름, 색상 검색" value="${esc(listState.q)}">
    <div class="chips">
      <button class="chip ${listState.group === 'all' ? 'on' : ''}" data-group="all">전체<small>${items.length}</small></button>
      ${Object.entries(GROUP_LABELS).filter(([g]) => counts[g]).map(([g, label]) =>
        `<button class="chip ${listState.group === g ? 'on' : ''}" data-group="${g}">${label}<small>${counts[g]}</small></button>`).join('')}
    </div>
    <ul class="cards"></ul>`;

  const ul = view.querySelector('.cards');
  const draw = () => {
    const q = listState.q.trim().toLowerCase();
    const shown = items.filter((it) =>
      (listState.group === 'all' || groupOf(it.category) === listState.group) &&
      (!q || [it.brand, it.code, it.name, it.color, it.size, CATEGORIES[it.category]?.label].join(' ').toLowerCase().includes(q)));
    ul.innerHTML = shown.length ? shown.map(cardHTML).join('') : '<li class="muted pad">검색 결과가 없어요.</li>';
  };
  draw();

  view.querySelector('.search').addEventListener('input', (e) => { listState.q = e.target.value; draw(); });
  view.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => {
    listState.group = b.dataset.group;
    view.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  }));
}

function cardHTML(it) {
  const id = safeItemId(it.id);
  const photo = safePhoto(it.photo);
  const fit = safeFit(it.fit);
  return `
    <li><a class="card" href="#/item/${id}">
      <div class="thumb">${photo ? `<img src="${photo}" alt="">` : silhouette(it.category)}</div>
      <div class="brand">${esc(it.brand)}</div>
      <div class="name">${esc(it.name || it.code || CATEGORIES[it.category]?.label)}</div>
      <div class="meta">
        <b>${esc(it.size)}</b>${it.color ? `<span>· ${esc(it.color)}</span>` : ''}
        ${fit ? `<span class="fit fit-${fit}">${FIT[fit]}</span>` : ''}
      </div>
    </a></li>`;
}

// ---------- 상세 ----------
async function renderDetail(id) {
  const it = await db.get(id);
  if (!it) { location.hash = '#/'; return; }
  setTitle(it.name || it.code || '옷 정보', 'list');
  const keys = measureKeysFor(it.category, it.measurements);
  const itemId = safeItemId(it.id);
  const photo = safePhoto(it.photo);
  const fit = safeFit(it.fit);
  const productUrl = safeProductUrl(it.url);

  view.innerHTML = `
    ${photo ? `<div class="hero"><img src="${photo}" alt=""></div>` : ''}
    <section class="panel">
      <div class="brand">${esc(it.brand)} · ${esc(CATEGORIES[it.category]?.label)}</div>
      <h2>${esc(it.name || it.code)}</h2>
      <div class="tags">
        <span class="tag">사이즈<b>${esc(it.size)}</b></span>
        ${it.color ? `<span class="tag">색상<b>${esc(it.color)}</b></span>` : ''}
        ${fit ? `<span class="tag"><span class="fit fit-${fit}">${FIT[fit]}</span></span>` : ''}
      </div>
      <dl class="kv">
        <dt>품번</dt><dd>${esc(it.code) || '-'}</dd>
        ${it.purchasedAt ? `<dt>구매일</dt><dd>${esc(it.purchasedAt)}</dd>` : ''}
        ${it.price ? `<dt>가격</dt><dd>${Number(it.price).toLocaleString()}원</dd>` : ''}
        ${productUrl ? `<dt>상품 링크</dt><dd><a href="${esc(productUrl.href)}" target="_blank" rel="noopener noreferrer">${esc(productUrl.hostname)} 열기</a></dd>` : ''}
      </dl>
      ${it.memo ? `<p class="memo">${esc(it.memo)}</p>` : ''}
    </section>

    <section class="panel">
      <h3>내 사이즈 실측</h3>
      <div class="measure-grid">
        ${keys.map((k) => `<div><span>${esc(MEASURES[k].label)}</span><b>${fmt(it.measurements?.[k])}</b>${it.measurements?.[k] != null ? `<small>${unitOf(k)}</small>` : ''}</div>`).join('')}
      </div>
    </section>

    ${it.sizeTable?.rows?.length ? `
      <section class="panel">
        <details>
          <summary>전체 사이즈표</summary>
          ${sizeTableHTML(it.sizeTable, { highlight: it.size })}
        </details>
      </section>` : ''}

    <div class="actions">
      <a class="btn" href="#/compare?ref=${itemId}">이 옷 기준으로 비교</a>
      <a class="btn primary" href="#/edit/${itemId}">수정</a>
    </div>
    <button class="link danger" id="del">이 옷 삭제</button>`;

  view.querySelector('#del').addEventListener('click', async () => {
    if (!confirm('이 옷을 삭제할까요?')) return;
    await db.remove(it.id);
    toast('삭제했어요.');
    location.hash = '#/';
  });
}

// ---------- 등록 / 수정 ----------
async function renderForm(id) {
  const existing = id ? await db.get(id) : null;
  const it = existing ?? { category: 'etc', measurements: {}, brand: BRANDS[0] };
  setTitle(existing ? '옷 정보 수정' : '옷 등록', existing ? 'list' : 'new');

  let sizeTable = it.sizeTable ?? null;
  let photo = safePhoto(it.photo);
  const brandIsCustom = it.brand && !BRANDS.includes(it.brand);

  view.innerHTML = `
    <form class="form" autocomplete="off">
      <section class="panel">
        <h3><span class="step">1</span>상품 정보</h3>
        <label>브랜드
          <select name="brandSel">
            ${BRANDS.map((b) => `<option ${it.brand === b ? 'selected' : ''}>${b}</option>`).join('')}
            <option value="__custom" ${brandIsCustom ? 'selected' : ''}>직접 입력</option>
          </select>
        </label>
        <label class="brand-custom" ${brandIsCustom ? '' : 'hidden'}>브랜드 이름
          <input name="brandCustom" maxlength="2048" value="${brandIsCustom ? esc(it.brand) : ''}">
        </label>
        <div class="code-row">
          <label>품번 <input name="code" maxlength="2048" value="${esc(it.code)}" placeholder="예: MYKT7102" autocapitalize="characters"></label>
          <button type="button" class="btn" data-act="identify">조회</button>
        </div>
        <p class="identify-status"></p>
        <label>상품명 (선택) <input name="name" maxlength="2048" value="${esc(it.name)}" placeholder="예: 울 블렌드 니트"></label>
        <div class="row2">
          <label>종류
            <select name="category">
              ${Object.entries(CATEGORIES).filter(([k, c]) => !c.legacy || it.category === k).map(([k, c]) =>
                `<option value="${k}" ${it.category === k ? 'selected' : ''}>${c.label}</option>`).join('')}
            </select>
          </label>
          <label>색상
            <input name="color" maxlength="2048" value="${esc(it.color)}" list="colors" placeholder="예: 네이비">
            <datalist id="colors">${COLORS.map((c) => `<option value="${c}">`).join('')}</datalist>
          </label>
        </div>
        <label>상품 링크 (선택) <input name="url" type="url" maxlength="2048" value="${esc(it.url)}" placeholder="https://"></label>
      </section>

      <section class="panel">
        <h3><span class="step">2</span>사이즈표 가져오기</h3>
        <p class="hint">상품 페이지의 <b>실측 사이즈표</b>를 캡처해서 올리거나, 표를 복사해 붙여넣으세요. 내 사이즈를 고르면 아래에 사이즈와 수치가 채워져요. 둘 다 어려우면 아래에 직접 입력하세요.</p>
        ${captureButtonHTML()}
        <textarea name="paste" rows="3" placeholder="또는 여기에 붙여넣기&#10;사이즈  총장  어깨너비  가슴단면  소매길이&#10;100  69  49  57  59.5"></textarea>
        <div class="parse-result"></div>
      </section>

      <section class="panel">
        <h3><span class="step">3</span>내 사이즈 <small class="muted">실측 단위 cm</small></h3>
        <label class="size-field">사이즈 <input name="size" maxlength="2048" value="${esc(it.size)}" placeholder="예: 100, L" required></label>
        <p class="hint">위 사이즈표에서 사이즈를 고르면 사이즈와 수치가 함께 채워져요.</p>
        <div class="measure-inputs"></div>
      </section>

      <section class="panel">
        <h3><span class="step">4</span>착용감 · 기록</h3>
        <div class="seg" role="radiogroup">
          ${Object.entries(FIT).map(([k, label]) => `
            <label><input type="radio" name="fit" value="${k}" ${it.fit === k ? 'checked' : ''}><span>${label}</span></label>`).join('')}
        </div>
        <div class="row2">
          <label>구매일 <input name="purchasedAt" type="date" value="${esc(it.purchasedAt)}"></label>
          <label>가격 (원) <input name="price" type="number" inputmode="numeric" value="${esc(it.price)}"></label>
        </div>
        <label>메모 <textarea name="memo" rows="2" maxlength="10000" placeholder="예: 어깨가 살짝 커서 한 치수 작게 사도 될 듯">${esc(it.memo)}</textarea></label>
        <label>사진 (선택) <input name="photo" type="file" accept="image/*"></label>
        <div class="photo-preview">${photo ? `<img src="${photo}" alt=""><button type="button" class="link" data-act="rm-photo">사진 지우기</button>` : ''}</div>
      </section>

      <div class="actions sticky">
        <button type="button" class="btn" data-act="cancel">취소</button>
        <button type="submit" class="btn primary">저장</button>
      </div>
    </form>`;

  const form = view.querySelector('form');
  const f = form.elements;
  const measureBox = form.querySelector('.measure-inputs');
  const parseBox = form.querySelector('.parse-result');

  const readMeasures = () => Object.fromEntries(
    [...measureBox.querySelectorAll('input')].map((i) => [i.name.slice(2), num(i.value)]).filter(([, v]) => v != null));

  const drawMeasures = (values) => {
    const keys = measureKeysFor(f.category.value, values);
    measureBox.innerHTML = keys.map((k) => `
      <label>${esc(mlabel(k))}
        <input name="m_${k}" type="number" step="any" inputmode="decimal" value="${Number.isFinite(values[k]) ? values[k] : ''}">
      </label>`).join('');
  };
  drawMeasures(it.measurements ?? {});

  const applyRow = (row) => {
    f.size.value = row.size;
    drawMeasures({ ...readMeasures(), ...row.values });
    markFilled(f.size, ...Object.keys(row.values).map((k) => measureBox.querySelector(`[name="m_${k}"]`)));
    parseBox.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('on', b.dataset.size === row.size));
  };

  let colorOptions = [];
  const drawParse = () => {
    if (!sizeTable) { parseBox.innerHTML = ''; return; }
    parseBox.innerHTML = `
      ${sizeTable.halved?.length ? `<p class="hint warn">둘레 값은 단면(÷2)으로 바꿨어요: ${sizeTable.halved.map((k) => esc(mlabel(k))).join(', ')}</p>` : ''}
      ${colorOptions.length ? `<p class="hint">색상을 고르세요</p>
        <div class="chips">${colorOptions.map((c) =>
          `<button type="button" class="chip ${c === f.color.value ? 'on' : ''}" data-color="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      <p class="hint">내 사이즈를 고르세요</p>
      <div class="chips">${sizeTable.rows.map((r) =>
        `<button type="button" class="chip ${r.size === f.size.value ? 'on' : ''}" data-size="${esc(r.size)}">${esc(r.size)}</button>`).join('')}</div>
      ${sizeTableHTML(sizeTable, { highlight: f.size.value })}
      <button type="button" class="link" data-act="clear-table">사이즈표 지우기</button>`;
    parseBox.querySelectorAll('[data-size]').forEach((b) =>
      b.addEventListener('click', () => applyRow(sizeTable.rows.find((r) => r.size === b.dataset.size))));
    parseBox.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', () => {
      f.color.value = b.dataset.color;
      parseBox.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('on', x === b));
    }));
  };
  drawParse();

  const useTable = (table) => {
    sizeTable = table;
    drawParse();
    const match = table.rows.find((r) => r.size.toLowerCase() === f.size.value.trim().toLowerCase());
    if (match) applyRow(match);
  };

  bindCapture(form, ({ table, colors }) => {
    colorOptions = colors;
    f.paste.value = '';
    useTable(table);
  }, () => f.category.value);

  // 품번 조회: 상품명, 종류, (비어 있으면) 상품 링크를 채운다.
  const identifyBtn = form.querySelector('[data-act=identify]');
  const identifyStatus = form.querySelector('.identify-status');
  identifyBtn.addEventListener('click', async () => {
    const brand = f.brandSel.value === '__custom' ? f.brandCustom.value.trim() : f.brandSel.value;
    const code = f.code.value.trim();
    if (!brand || !code) { toast('브랜드와 품번을 먼저 입력하세요.'); return; }
    if (identifyBtn.disabled) return;
    identifyBtn.disabled = true;
    identifyBtn.classList.add('busy');
    identifyStatus.textContent = '상품을 찾는 중… (10~20초)';
    try {
      const found = await identifyProduct(brand, code);
      if (!form.isConnected) return;
      f.name.value = found.name;
      if (f.category.value !== found.category) {
        f.category.value = found.category;
        drawMeasures(readMeasures());
      }
      markFilled(f.name, f.category);
      if (!f.url.value.trim() && safeProductUrl(found.url)) { f.url.value = found.url; markFilled(f.url); }
      identifyStatus.textContent = `${CATEGORIES[found.category].label}(으)로 분류했어요. 다르면 종류를 바꿔 주세요.`;
    } catch (err) {
      identifyStatus.textContent = err.message;
    } finally {
      identifyBtn.disabled = false;
      identifyBtn.classList.remove('busy');
    }
  });

  f.paste.addEventListener('input', () => {
    const text = f.paste.value;
    if (!text.trim()) return;
    const parsed = parsedTable(text);
    if (!parsed) {
      parseBox.innerHTML = '<p class="hint warn">사이즈표를 읽지 못했어요. 표 전체(항목 이름 포함)를 복사했는지 확인하거나 아래에 직접 입력하세요.</p>';
      return;
    }
    colorOptions = [];
    useTable(parsed);
    toast(`사이즈 ${parsed.rows.length}개를 읽었어요.`);
  });

  f.category.addEventListener('change', () => drawMeasures(readMeasures()));
  f.brandSel.addEventListener('change', () => {
    form.querySelector('.brand-custom').hidden = f.brandSel.value !== '__custom';
  });
  f.photo.addEventListener('change', async () => {
    const file = f.photo.files[0];
    if (!file) return;
    try {
      const resized = safePhoto(await resizeToJpeg(file, 640, 0.8));
      if (!resized) throw new Error('사진을 저장할 수 없습니다.');
      photo = resized;
      const preview = new Image();
      preview.src = photo;
      preview.alt = '';
      form.querySelector('.photo-preview').replaceChildren(preview);
    } catch (err) {
      toast(err.message);
    }
  });
  form.addEventListener('click', (e) => {
    const act = e.target.dataset?.act;
    if (act === 'cancel') history.back();
    if (act === 'rm-photo') { photo = null; form.querySelector('.photo-preview').innerHTML = ''; }
    if (act === 'clear-table') { sizeTable = null; colorOptions = []; f.paste.value = ''; drawParse(); }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const brand = f.brandSel.value === '__custom' ? f.brandCustom.value.trim() : f.brandSel.value;
    if (!brand) { toast('브랜드를 입력하세요.'); return; }
    const url = f.url.value.trim();
    if (url && !safeProductUrl(url)) { toast('HTTPS 상품 링크를 입력하세요.'); return; }
    const saved = await db.save({
      ...it,
      brand,
      code: f.code.value.trim().toUpperCase(),
      size: f.size.value.trim(),
      name: f.name.value.trim(),
      category: f.category.value,
      color: f.color.value.trim(),
      url,
      measurements: readMeasures(),
      sizeTable,
      fit: f.fit.value || null,
      purchasedAt: f.purchasedAt.value,
      price: num(f.price.value),
      memo: f.memo.value.trim(),
      photo,
    });
    toast('저장했어요.');
    location.hash = `#/item/${saved.id}`;
  });
}

// ---------- 사이즈 비교 ----------
async function renderCompare(params) {
  setTitle('사이즈 비교', 'compare');
  const items = (await db.getAll()).filter((it) => safeItemId(it.id) && Object.hasOwn(CATEGORIES, it.category) && Object.values(it.measurements ?? {}).some(Number.isFinite));
  if (!items.length) {
    view.innerHTML = '<div class="empty"><p>비교하려면 먼저 실측 수치가 있는 옷을 등록하세요.</p><a class="btn primary" href="#/new">옷 등록</a></div>';
    return;
  }
  const preferred = items.find((it) => it.id === params.get('ref')) ?? items.find((it) => it.fit === 'good') ?? items[0];

  view.innerHTML = `
    <section class="panel">
      <p class="hint">사려는 옷의 사이즈표를 캡처해서 올리거나 붙여넣으면, 기준으로 고른 내 옷과 사이즈별 차이를 보여주고 가장 가까운 사이즈를 추천해요.</p>
      <label>기준 옷 (내 옷장)
        <select name="ref">
          ${Object.entries(CATEGORIES).map(([ck, c]) => {
            const group = items.filter((it) => it.category === ck);
            return group.length ? `<optgroup label="${c.label}">${group.map((it) =>
              `<option value="${safeItemId(it.id)}" ${it.id === preferred.id ? 'selected' : ''}>${esc(it.brand)} ${esc(it.name || it.code)} (${esc(it.size)})${safeFit(it.fit) ? ' · ' + FIT[safeFit(it.fit)] : ''}</option>`).join('')}</optgroup>` : '';
          }).join('')}
        </select>
      </label>
      <label>사려는 옷의 사이즈표</label>
      ${captureButtonHTML()}
      <textarea name="paste" rows="4" placeholder="또는 상품 페이지의 실측 사이즈표를 복사해서 붙여넣으세요"></textarea>
    </section>
    <section class="result"></section>`;

  const refSel = view.querySelector('[name=ref]');
  const paste = view.querySelector('[name=paste]');
  const out = view.querySelector('.result');
  let imageTable = null; // 캡처로 읽은 표. 붙여넣기를 하면 버린다.

  const draw = () => {
    const ref = items.find((it) => it.id === refSel.value);
    const table = imageTable ?? parsedTable(paste.value);
    if (!imageTable && !paste.value.trim()) {
      out.innerHTML = `<section class="panel"><h3>기준: ${esc(ref.name || ref.code)} (${esc(ref.size)})</h3>
        <div class="measure-grid">${measureKeysFor(ref.category, ref.measurements).map((k) =>
          `<div><span>${esc(mlabel(k))}</span><b>${fmt(ref.measurements[k])}</b></div>`).join('')}</div></section>`;
      return;
    }
    if (!table) { out.innerHTML = '<p class="hint warn pad">사이즈표를 읽지 못했어요. 항목 이름(총장, 가슴단면 등)까지 같이 복사해 주세요.</p>'; return; }

    const { keys, rows, best } = compareSizes(table, ref.measurements);
    if (!best) { out.innerHTML = '<p class="hint warn pad">기준 옷과 겹치는 실측값이 없어요. 같은 종류의 옷을 기준으로 골라보세요.</p>'; return; }
    const diffCell = (d) => (d == null ? '-' : `<span class="${d > 0 ? 'plus' : d < 0 ? 'minus' : ''}">${d > 0 ? '+' : ''}${d}</span>`);

    out.innerHTML = `
      <section class="panel">
        <h3>추천 사이즈: <span class="accent">${esc(best.size)}</span></h3>
        <p class="hint">${best.count}개 항목의 평균 차이 ${best.score.toFixed(1)}${unitFor(keys)}${safeFit(ref.fit) && ref.fit !== 'good' ? ` · 기준 옷 착용감이 '${FIT[safeFit(ref.fit)]}'이었으니 감안하세요` : ''}</p>
        <div class="table-wrap"><table class="size-table">
          <thead><tr><th>사이즈</th>${keys.map((k) => `<th>${esc(mlabel(k))}</th>`).join('')}<th>평균차</th></tr></thead>
          <tbody>
            <tr class="ref"><td>내 옷 ${esc(ref.size)}</td>${keys.map((k) => `<td>${fmt(ref.measurements[k])}</td>`).join('')}<td></td></tr>
            ${rows.map((r) => `<tr class="${r === best ? 'hl' : ''}"><td>${esc(r.size)}</td>${keys.map((k) =>
              `<td>${fmt(r.values[k])}<small>${diffCell(r.diffs[k])}</small></td>`).join('')}<td>${r.score?.toFixed(1) ?? '-'}</td></tr>`).join('')}
          </tbody>
        </table></div>
        <p class="hint">+는 내 옷보다 큼, −는 작음${unitFor(keys) ? ` (${unitFor(keys)})` : ''}</p>
      </section>`;
  };

  refSel.addEventListener('change', draw);
  paste.addEventListener('input', () => { imageTable = null; draw(); });
  bindCapture(view, ({ table }) => {
    imageTable = table;
    paste.value = '';
    draw();
  }, () => items.find((it) => it.id === refSel.value)?.category);
  draw();
}

// ---------- 설정 ----------
async function renderSettings() {
  setTitle('설정', 'settings');
  const items = await db.getAll();
  const persisted = await navigator.storage?.persisted?.();
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

  view.innerHTML = `
    <section class="panel">
      <h3>캡처 읽기 (AI)</h3>
      <p class="hint">캡처 이미지와 품번은 Cloudflare Worker를 통해 Claude로 전송돼요. 접근 비밀번호는 이 기기에만 저장돼요.</p>
      <form class="token-form" autocomplete="off">
        <input type="password" name="token" placeholder="접근 비밀번호" maxlength="200" autocomplete="off">
        <div class="actions">
          <button type="submit" class="btn primary">저장</button>
          <button type="button" class="btn" data-act="clear-token">지우기</button>
        </div>
      </form>
      <p class="hint token-status">${getAccessToken() ? '저장됨' : '아직 입력하지 않았어요'}</p>
    </section>
    <section class="panel">
      <h3>백업</h3>
      <p class="hint">데이터는 이 기기 안에만 저장돼요. 기기를 바꾸거나 앱을 지우기 전에 백업 파일을 저장하세요. (등록된 옷 ${items.length}벌)</p>
      <p class="hint">백업은 암호화되지 않은 JSON 파일이에요. 사진, 메모, 실측 수치가 포함돼요.</p>
      <div class="actions">
        <button class="btn" id="export">백업 파일 저장</button>
        <label class="btn">백업 불러오기<input type="file" accept="application/json,.json" id="import" hidden></label>
      </div>
      <p class="hint">저장 공간 보호: ${persisted ? '켜짐' : '꺼짐 (홈 화면에 설치하면 보통 켜져요)'}</p>
    </section>
    <section class="panel">
      <h3>홈 화면에 설치</h3>
      <p class="hint">${isIOS
        ? 'Safari 하단의 공유 버튼 → "홈 화면에 추가"를 누르세요.'
        : '브라우저 메뉴(⋮) → "앱 설치" 또는 "홈 화면에 추가"를 누르세요.'}</p>
    </section>`;

  const tokenForm = view.querySelector('.token-form');
  const tokenStatus = view.querySelector('.token-status');
  tokenForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const token = tokenForm.elements.token.value.trim();
    if (!token) { toast('비밀번호를 입력하세요.'); return; }
    setAccessToken(token);
    tokenForm.elements.token.value = '';
    tokenStatus.textContent = '저장됨';
    toast('접근 비밀번호를 저장했어요.');
  });
  tokenForm.querySelector('[data-act=clear-token]').addEventListener('click', () => {
    setAccessToken('');
    tokenStatus.textContent = '아직 입력하지 않았어요';
  });

  view.querySelector('#export').addEventListener('click', async () => {
    const blob = new Blob([await db.exportJSON()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `closet-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  view.querySelector('#import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('백업 파일은 25 MiB 이하여야 합니다.');
      const n = await db.importJSON(await file.text(), (count) => confirm(`기존 옷 ${count}벌을 백업 내용으로 덮어쓸까요?`));
      if (n === null) return;
      toast(`${n}벌을 불러왔어요.`);
      renderSettings();
    } catch (err) {
      toast(`불러오기 실패: ${err.message}`);
    } finally {
      e.target.value = '';
    }
  });
}

// ---------- 라우터 ----------
async function route() {
  const [path, query = ''] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  const parts = (path || '/').split('/').filter(Boolean);
  window.scrollTo(0, 0);
  try {
    if (!parts.length) await renderList();
    else if (parts[0] === 'new') await renderForm();
    else if (parts[0] === 'edit') await renderForm(parts[1]);
    else if (parts[0] === 'item') await renderDetail(parts[1]);
    else if (parts[0] === 'compare') await renderCompare(params);
    else if (parts[0] === 'settings') await renderSettings();
    else location.hash = '#/';
  } catch (err) {
    console.error(err);
    view.innerHTML = `<p class="hint warn pad">오류가 났어요: ${esc(err.message)}</p>`;
  }
}

window.addEventListener('hashchange', route);
route();
db.requestPersist();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
