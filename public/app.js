// 화면 두 개: / (업체 찾기)와 /d/<id> (진단서). 데이터는 우리 서버 /api만 부른다.
const app = document.getElementById('app');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const n = (v) => Number(v).toLocaleString('ko-KR');
const week = (d) => (d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일 주` : '');

async function api(path) {
  const r = await fetch(path);
  const body = await r.json().catch(() => ({ code: 'INTERNAL' }));
  if (!r.ok || body.code) throw Object.assign(new Error(body.code || 'INTERNAL'), body, { status: r.status });
  return body;
}

function route() {
  const m = location.pathname.match(/^\/d\/([^/]+)$/);
  if (m) return showReport(decodeURIComponent(m[1]));
  showHome();
}

function go(path) {
  history.pushState(null, '', path);
  route();
  window.scrollTo(0, 0);
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-nav]');
  if (!a || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  go(a.getAttribute('href'));
});
addEventListener('popstate', route);

/* ---------- 업체 찾기 ---------- */

function showHome() {
  document.title = 'AI 노출 진단서';
  app.innerHTML = `
    <section class="intro">
      <h1>손님이 AI에게 물을 때,<br>우리 가게 이름이 나오나요?</h1>
      <p class="lede">ChatGPT, 네이버 AI 브리핑, Claude, Gemini, 구글 AI 개요, 네이버 AI탭. 이 여섯 AI가 이번 주 우리 업종 질문에 누구를 답했는지 한 장으로 보여 드립니다.</p>
      <form class="search" role="search">
        <label for="q" class="sr">업체 이름이나 홈페이지 주소</label>
        <input id="q" name="q" type="search" placeholder="업체 이름 또는 홈페이지 주소" autocomplete="off" minlength="2" maxlength="100" required>
        <button type="submit">찾기</button>
      </form>
      <div id="results"></div>
    </section>
    <section class="how">
      <h2>진단서에 들어가는 것</h2>
      <ol>
        <li><b>AI별 성적</b> 최근 4주, 각 AI의 답 몇 개 중 몇 번 우리 이름이 나왔는지.</li>
        <li><b>놓친 질문</b> 많이 묻는 질문인데 우리 이름이 한 번도 안 나온 것과, 그 자리에 나온 곳.</li>
        <li><b>빈 출처</b> AI가 우리 업종을 답할 때 인용하는 사이트 가운데 우리가 빠진 곳.</li>
        <li><b>이번 주 할 일 3가지</b> 위 숫자에서 바로 손댈 수 있는 것만.</li>
      </ol>
    </section>`;
  const form = app.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    find(form.q.value.trim());
  });
  form.q.focus();
}

async function find(q) {
  const box = document.getElementById('results');
  if (q.length < 2) return;
  box.innerHTML = `<p class="muted">찾는 중…</p>`;
  try {
    const { items } = await api('/api/search?q=' + encodeURIComponent(q));
    if (!items.length) {
      box.innerHTML = `<p class="empty">“${esc(q)}”은(는) 아직 측정 대상에 없습니다. 다른 이름(간판 이름, 영문)이나 홈페이지 주소로 찾아보세요.</p>`;
      return;
    }
    box.innerHTML = `<ul class="hits">${items
      .map(
        (it) => `<li><a data-nav href="/d/${encodeURIComponent(it.id)}">
          <span class="hit-name">${esc(it.name)}</span>
          <span class="hit-meta">${esc(it.categories.join(' · '))}${it.website ? ` · ${esc(it.website.replace(/^https?:\/\//, ''))}` : ''}</span>
        </a></li>`,
      )
      .join('')}</ul>`;
  } catch (err) {
    box.innerHTML = errorBlock(err, () => find(q));
    bindRetry(box, () => find(q));
  }
}

/* ---------- 진단서 ---------- */

let retryTimer;

async function showReport(id) {
  clearInterval(retryTimer);
  app.innerHTML = skeleton();
  try {
    const r = await api('/api/report/' + encodeURIComponent(id));
    if (r.to) {
      // 합쳐진 업체: 새 주소로 바꾼다
      history.replaceState(null, '', '/d/' + encodeURIComponent(r.to.id));
      return showReport(r.to.id);
    }
    document.title = `${r.entity.name} · AI 노출 진단서`;
    app.innerHTML = r.unmeasured ? unmeasured(r) : report(r);
  } catch (err) {
    app.innerHTML = `<section class="paper">${errorBlock(err)}</section>`;
    bindRetry(app, () => showReport(id));
  }
}

function skeleton() {
  return `<section class="paper loading" aria-busy="true">
    <p class="muted">여섯 AI의 이번 주 답을 모으는 중입니다. 처음 보는 업체는 10초쯤 걸립니다.</p>
    ${'<div class="bone"></div>'.repeat(6)}
  </section>`;
}

function unmeasured(r) {
  return `<section class="paper">
    <p class="doc-kind">AI 노출 진단서</p>
    <h1>${esc(r.entity.name)}</h1>
    <p class="empty">이 업체는 아직 어느 업종 순위에도 들지 않아 진단할 숫자가 없습니다. 측정은 매주 일요일에 새로 돕니다.</p>
    <p><a data-nav href="/">다른 업체 찾기</a></p>
  </section>`;
}

function report(r) {
  const c = r.category;
  const move = r.rankMove
    ? r.rankMove.to < r.rankMove.from
      ? `<span class="up">지난주 ${r.rankMove.from}위에서 ${r.rankMove.from - r.rankMove.to}계단 올랐습니다</span>`
      : r.rankMove.to > r.rankMove.from
        ? `<span class="down">지난주 ${r.rankMove.from}위에서 ${r.rankMove.to - r.rankMove.from}계단 내려갔습니다</span>`
        : `<span>지난주와 같은 자리입니다</span>`
    : '';
  return `<article class="paper">
    <header class="doc-head">
      <p class="doc-kind">AI 노출 진단서 · ${esc(week(r.measuredWeek))} 측정</p>
      <h1>${esc(r.entity.name)}</h1>
      <p class="rank"><span class="num">${c.rank}</span><span class="of">/ ${n(c.total)}위</span> <span class="cat">${esc(c.name)}</span></p>
      <p class="rank-note">${move}</p>
      ${r.partial.length ? `<p class="warn">이번에는 일부(${esc(r.partial.join(', '))})를 읽지 못해 비어 있습니다.</p>` : ''}
    </header>

    ${todo(r.actions)}
    ${surfaces(r)}
    ${missed(r.missed)}
    ${gaps(r)}
    ${co(r.coMentions)}

    <p class="source">출처: <a href="https://www.genrank.com/ko-kr/c/${encodeURIComponent(c.key)}" rel="noopener">GenRank.com ‘${esc(c.name)}’ 순위</a>, ${esc(week(r.measuredWeek))} 측정. 이 진단서는 AI 답에 이름이 나온 횟수를 셀 뿐, 업체의 품질을 평가하거나 추천하지 않습니다.</p>

    <footer class="doc-foot">
      <button type="button" class="ghost" onclick="print()">인쇄 · PDF로 저장</button>
      <button type="button" class="ghost" data-copy>링크 복사</button>
      <a data-nav href="/">다른 업체 찾기</a>
    </footer>
  </article>`;
}

function todo(actions) {
  if (!actions.length) return '';
  return `<section class="block todo">
    <h2>이번 주 할 일 ${actions.length}가지 <small>이 앱의 해석</small></h2>
    <ol>${actions
      .map((a) => `<li><p class="todo-title">${esc(a.title)}</p><p>${esc(a.why)}</p>${a.tip ? `<p class="tip">${esc(a.tip)}</p>` : ''}</li>`)
      .join('')}</ol>
  </section>`;
}

function surfaces(r) {
  const w = r.window ? `${week(r.window.from_week)} ~ ${week(r.window.to_week)}` : '최근 4주';
  return `<section class="block">
    <h2>AI별 성적 <small>${esc(w)}</small></h2>
    <table class="grid">
      <thead><tr><th scope="col">AI</th><th scope="col">우리 이름</th><th scope="col">가장 많이 나온 곳</th></tr></thead>
      <tbody>${r.surfaces
        .map((s) => {
          if (!s.measured) return `<tr><th scope="row">${esc(s.name)}</th><td colspan="2" class="muted">측정 안 됨</td></tr>`;
          const zero = s.mentions === 0;
          return `<tr>
            <th scope="row">${esc(s.name)}</th>
            <td><span class="num ${zero ? 'down' : ''}">${n(s.mentions)}</span><span class="of">/ 답 ${n(s.trials)}개</span>
              <span class="bar" aria-hidden="true"><i style="width:${(s.mentions / s.trials) * 100}%"></i></span></td>
            <td>${s.rival ? `${esc(s.rival.name)} <span class="num-s">${n(s.rival.mentions)}번</span>` : '<span class="muted">없음</span>'}</td>
          </tr>`;
        })
        .join('')}</tbody>
    </table>
  </section>`;
}

function missed(list) {
  const real = list.filter((q) => q.answers);
  if (!real.length) return '';
  return `<section class="block">
    <h2>놓친 질문 <small>많이 묻는 순</small></h2>
    ${real
      .map((q) => {
        const a = q.answers;
        const s = q.signals;
        const vol = s ? `월 검색 네이버 PC ${n(s.naverPc)} · 모바일 ${n(s.naverMobile)} · 구글 ${n(s.google)}` : '';
        return `<div class="q">
          <p class="q-text">“${esc(q.text)}”</p>
          <p class="q-meta">${esc(week(a.weekStart))} AI 답 ${n(a.answers)}개 중 우리 이름 <b class="${a.named ? 'up' : 'down'}">${n(a.named)}번</b>${vol ? ` · ${esc(vol)}` : ''}</p>
          ${a.rivals.length ? `<p class="q-rivals">대신 나온 곳: ${a.rivals.map((x) => `${esc(x.name)} <span class="num-s">${x.count}</span>`).join(', ')}</p>` : ''}
          ${quotes(a.perModel)}
        </div>`;
      })
      .join('')}
  </section>`;
}

function quotes(perModel) {
  const withQuote = perModel.filter((p) => p.quote).slice(0, 2);
  if (!withQuote.length) return '';
  return `<details><summary>AI가 실제로 한 말</summary>${withQuote
    .map((p) => `<blockquote><cite>${esc(p.model)}</cite>${esc(p.quote)}</blockquote>`)
    .join('')}</details>`;
}

function gaps(r) {
  if (!r.gaps.length) return '';
  return `<section class="block">
    <h2>빈 출처 <small>${esc(week(r.citedWeek))} 이 업종 답이 인용한 곳</small></h2>
    <p class="muted">AI가 우리 업종을 답하며 자주 인용한 사이트인데, 최근 4주 우리 이름이 나온 답에서는 인용되지 않은 곳입니다.</p>
    <ul class="list">${r.gaps
      .map(
        (g) => `<li><span class="dom">${esc(g.domain)}</span> <span class="tag">${esc(g.type)}</span>
          <span class="num-s">답 ${n(g.responses)}개가 인용</span>
          ${g.page?.title ? `<br><span class="muted">가장 많이 인용된 쪽: ${esc(g.page.title)}</span>` : ''}</li>`,
      )
      .join('')}</ul>
  </section>`;
}

function co(list) {
  if (!list.length) return '';
  return `<section class="block">
    <h2>같은 답에 함께 나온 곳 <small>최근 4주</small></h2>
    <p class="muted">손님이 AI 답에서 우리와 나란히 보는 비교 대상입니다.</p>
    <ul class="list">${list
      .map((c) => `<li><a data-nav href="/d/${encodeURIComponent(c.id)}">${esc(c.name)}</a> <span class="num-s">답 ${n(c.answers)}개에서 함께</span></li>`)
      .join('')}</ul>
  </section>`;
}

/* ---------- 오류 ---------- */

function errorBlock(err) {
  const code = err.code || err.message;
  if (code === 'RATE_LIMITED' || code === 'QUOTA_EXCEEDED' || code === 'UNAVAILABLE' || err.status === 429) {
    const sec = Number(err.retryAfter) || 60;
    if (code === 'QUOTA_EXCEEDED' || sec > 120)
      return `<p class="warn">오늘 조회할 수 있는 양을 다 썼습니다. 이미 누가 본 진단서는 그대로 열립니다. 새 업체는 내일 다시 와 주세요.</p>`;
    return `<p class="warn">잠깐 요청이 몰렸습니다. <span data-countdown="${sec}">${sec}</span>초 뒤에 저절로 다시 시도합니다.</p>`;
  }
  if (code === 'QUOTA_LOW')
    return `<p class="warn">오늘 남은 조회 양이 적어 새 진단서는 잠시 멈췄습니다. 이미 만들어진 진단서는 열립니다.</p>`;
  if (code === 'GONE' || err.status === 410) return `<p class="empty">이 업체는 측정 목록에서 빠졌습니다. <a data-nav href="/">다른 업체 찾기</a></p>`;
  if (err.status === 404 || code === 'NOT_FOUND') return `<p class="empty">이 주소의 업체를 찾지 못했습니다. <a data-nav href="/">이름으로 찾기</a></p>`;
  return `<p class="warn">불러오지 못했습니다. <button type="button" class="ghost" data-retry>다시 시도</button></p>`;
}

function bindRetry(root, again) {
  root.querySelector('[data-retry]')?.addEventListener('click', again);
  const cd = root.querySelector('[data-countdown]');
  if (!cd) return;
  let left = Number(cd.dataset.countdown);
  clearInterval(retryTimer);
  retryTimer = setInterval(() => {
    left -= 1;
    cd.textContent = left;
    if (left <= 0) {
      clearInterval(retryTimer);
      again();
    }
  }, 1000);
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  await navigator.clipboard.writeText(location.href);
  b.textContent = '복사했습니다';
});

route();
