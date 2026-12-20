// 화면 두 개: / (업체 찾기)와 /d/<id> (진단서). 데이터는 우리 서버 /api만 부른다.
const app = document.getElementById('app');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const n = (v) => Number(v).toLocaleString('ko-KR');
const nn = (v) => (v == null ? '자료 없음' : n(v)); // 값이 없는 칸을 0으로 보이지 않게
const week = (d) => (d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일 주` : '');

async function api(path) {
  const r = await fetch(path);
  const body = await r.json().catch(() => ({ code: 'INTERNAL' }));
  if (body.code === 'MOVED') return body; // 합쳐진 업체: 서버가 새 id를 to에 담아 준다
  if (!r.ok || body.code) throw Object.assign(new Error(body.code || 'INTERNAL'), body, { status: r.status });
  return body;
}

function route() {
  const m = location.pathname.match(/^\/d\/([^/]+)$/);
  if (m) return showReport(decodeURIComponent(m[1]), new URLSearchParams(location.search).get('cat') || '');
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
      <p class="lede">GPT-6 Luna·Claude Haiku 5.5·Gemini 3.5 Flash-Lite와 네이버 AI 브리핑·AI 탭, 구글 AI 개요. GenRank.com이 매주 우리 업종 질문을 이 여섯 AI에 물어 잰 값으로, 우리 이름이 얼마나 나왔고 대신 누가 나왔는지 한 장에 보여 드립니다.</p>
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
        <li><b>놓친 질문</b> GenRank 질문 순위가 높은 우리 업종 질문 가운데, 최근 4주 집계에도 가장 최근 측정 주의 답 글에도 우리 이름이 한 번도 없는 것과, 그 답에 대신 나온 업체 이름.</li>
        <li><b>빈 출처</b> 한 주 동안 AI가 우리 업종을 답하며 많이 인용한 사이트 가운데, GenRank가 집계한 ‘우리 이름이 나온 답의 출처’에 없는 곳.</li>
        <li><b>할 일 최대 3가지</b> 위 숫자 가운데 바로 손댈 수 있는 것만 이 앱이 골라 적습니다.</li>
      </ol>
    </section>`;
  const form = app.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    find(form.q.value.trim());
  });
  form.q.focus();
}

let finding = 0; // 마지막 검색 번호. 늦게 온 앞선 검색 결과는 버린다

async function find(q) {
  const box = document.getElementById('results');
  if (q.length < 2) return;
  const me = ++finding;
  box.innerHTML = `<p class="muted">찾는 중…</p>`;
  try {
    const { items = [], byName } = await api('/api/search?q=' + encodeURIComponent(q));
    if (me !== finding) return;
    if (!items.length) {
      box.innerHTML = `<p class="empty">“${esc(q)}”(으)로는 찾지 못했습니다. 간판에 적힌 업체 이름이나 영문 이름으로 다시 찾아 보세요.</p>`;
      return;
    }
    box.innerHTML = `${byName ? `<p class="muted">홈페이지를 이 주소로 적어 둔 업체가 없어 “${esc(byName)}” 이름으로 찾은 결과입니다. 찾는 업체가 없으면 간판에 적힌 한글 이름으로 찾아 보세요.</p>` : ''}<ul class="hits">${items
      .map(
        (it) => `<li><a data-nav href="/d/${encodeURIComponent(it.id)}">
          <span class="hit-name">${esc(it.name)}</span>
          <span class="hit-meta">${esc(it.categories.join(' · '))}${it.website ? ` · ${esc(it.website.replace(/^https?:\/\//, ''))}` : ''}</span>
          <span class="hit-meta ${it.mentions4w > 0 ? '' : 'muted'}">${it.mentions4w > 0 ? `최근 4주 모든 업종 AI 답에 이름 ${n(it.mentions4w)}번` : it.mentions4w == null ? '최근 4주 집계 자료 없음' : '최근 4주 AI 답에 이름이 나온 적 없음'}</span>
        </a></li>`,
      )
      .join('')}</ul>`;
  } catch (err) {
    if (me !== finding) return;
    box.innerHTML = errorBlock(err, () => find(q));
    bindRetry(box, () => find(q));
  }
}

/* ---------- 진단서 ---------- */

let retryTimer;
let showing = 0; // 마지막으로 연 진단서 번호. 늦게 온 앞선 응답이 화면을 덮지 않게 한다

const reportPath = (id, cat) => '/d/' + encodeURIComponent(id) + (cat ? '?cat=' + encodeURIComponent(cat) : '');

async function showReport(id, cat = '') {
  clearInterval(retryTimer);
  const me = ++showing;
  app.innerHTML = skeleton();
  try {
    const r = await api('/api/report/' + encodeURIComponent(id) + (cat ? '?cat=' + encodeURIComponent(cat) : ''));
    if (me !== showing) return;
    if (r.to?.id) {
      // 합쳐진 업체: 새 주소로 바꾼다
      history.replaceState(null, '', reportPath(r.to.id, cat));
      return showReport(r.to.id, cat);
    }
    document.title = `${r.entity.name} · AI 노출 진단서`;
    app.innerHTML = r.unmeasured ? unmeasured(r) : report(r);
  } catch (err) {
    if (me !== showing) return;
    app.innerHTML = `<section class="paper">${errorBlock(err)}</section>`;
    bindRetry(app, () => showReport(id, cat));
  }
}

function skeleton() {
  return `<section class="paper loading" aria-busy="true">
    <p class="muted">GenRank.com에 저장된 측정 결과를 읽어 진단서를 만드는 중입니다. 처음 보는 업체는 몇 초 걸립니다.</p>
    ${'<div class="bone"></div>'.repeat(6)}
  </section>`;
}

function unmeasured(r) {
  return `<section class="paper">
    <p class="doc-kind">AI 노출 진단서</p>
    <h1>${esc(r.entity.name)}</h1>
    ${r.measuredWeek ? `<p class="doc-kind">GenRank.com ${esc(week(r.measuredWeek))} 측정 기준</p>` : ''}
    <p class="empty">업종 순위에는 아직 없습니다.${r.entity.mentions4w != null ? ` 최근 4주 AI 답에 이름이 나온 횟수는 ${n(r.entity.mentions4w)}번입니다.` : ''} 업종 순위에 들어야 AI별 성적과 놓친 질문을 진단할 수 있습니다.</p>
    ${r.leaders?.list.length ? `<section class="block">
      <h2>‘${esc(r.leaders.name)}’에서 AI 답에 오르는 곳 <small>${esc(week(r.leaders.week))} 순위, ${n(r.leaders.total)}곳 중</small></h2>
      <p class="muted">GenRank 업종 순위(AI별 가중 점수) 상위 ${r.leaders.list.length}곳입니다. 눌러서 그곳의 진단서를 보면, 어떤 질문과 출처에서 이름이 나오는지 알 수 있습니다.</p>
      <ol class="list">${r.leaders.list.map((x) => `<li><a data-nav href="${reportPath(x.id)}">${esc(x.name)}</a> <span class="num-s">${x.rank}위</span></li>`).join('')}</ol>
    </section>` : `<p class="muted">GenRank.com에 이 업체의 업종이 아직 잡혀 있지 않아, 견줄 상위 업체도 보여 드릴 수 없습니다. 같은 업종의 다른 업체 이름으로 찾아보면 그 업종의 순위를 볼 수 있습니다.</p>`}
    <p><a data-nav href="/">다른 업체 찾기</a></p>
  </section>`;
}

function report(r) {
  const c = r.category;
  const move = r.rankMove
    ? r.rankMove.to < r.rankMove.from
      ? `<span class="up">${esc(week(r.rankMove.fromWeek))} ${r.rankMove.from}위에서 ${r.rankMove.from - r.rankMove.to}계단 올랐습니다</span>`
      : r.rankMove.to > r.rankMove.from
        ? `<span class="down">${esc(week(r.rankMove.fromWeek))} ${r.rankMove.from}위에서 ${r.rankMove.to - r.rankMove.from}계단 내려갔습니다</span>`
        : `<span>${esc(week(r.rankMove.fromWeek))}와 같은 자리입니다</span>`
    : '';
  return `<article class="paper">
    <header class="doc-head">
      <p class="doc-kind">AI 노출 진단서 · ${r.measuredWeek ? `${esc(week(r.measuredWeek))} 측정` : '측정 주 정보 없음'}</p>
      <h1>${esc(r.entity.name)}</h1>
      <p class="rank"><span class="of">${n(c.total)}곳 중</span> <span class="num">${c.rank}</span><span class="of">위</span> <span class="cat">${esc(c.name)}</span></p>
      <p class="rank-note">${move}</p>
      ${trendLine(r.trend)}
      ${catSwitch(r)}
      ${r.partial.length ? `<p class="warn">이번에는 일부(${esc(r.partial.join(', '))})를 읽지 못해 비어 있습니다.</p>` : ''}
    </header>

    ${todo(r.actions, r.categories?.length || 0)}
    ${surfaces(r)}
    ${missed(r.missed)}
    ${nearly(r.nearly)}
    ${gaps(r)}
    ${regions(r.regions)}
    ${co(r.coMentions)}

    <p class="source">출처: <a href="https://www.genrank.com/ko-kr/c/${encodeURIComponent(c.key)}" rel="noopener">GenRank.com ‘${esc(c.name)}’ 순위</a>${r.measuredWeek ? `, ${esc(week(r.measuredWeek))} 측정` : ''}. 순위·AI별 횟수·인용 수는 GenRank.com 측정값입니다(AI별 성적은 ${r.window ? esc(week(r.window.from_week)) + '부터 ' : ''}4주 합계, 놓친 질문·빈 출처는 한 주). 놓친 질문의 ‘답 몇 개 중 몇 번’과 ‘대신 나온 이름’, AI별 표에서 고른 ‘가장 많이 나온 곳’은 이 앱이 센 것입니다(대신 나온 이름·가장 많이 나온 곳은 업체 아닌 이름과 우리 지점을 빼고, 우리 이름 횟수에는 우리 지점을 넣음). AI 답에 이름이 나온 횟수를 셀 뿐, 업체의 품질을 평가하거나 추천하지 않습니다.</p>

    <footer class="doc-foot">
      <button type="button" class="ghost" onclick="print()">인쇄 · PDF로 저장</button>
      <button type="button" class="ghost" data-copy>링크 복사</button>
      <a data-nav href="/">다른 업체 찾기</a>
    </footer>
  </article>`;
}

function trendLine(trend) {
  if (trend?.length === 1) return `<p class="trend">순위 <b>${trend[0].rank}위</b> (${esc(week(trend[0].week))}) <span class="muted">— 추이는 2주 이상 쌓이면 보입니다.</span></p>`;
  if (!trend || trend.length < 2) return '<p class="trend muted">이 업종은 주간 순위 추이가 아직 없습니다.</p>';
  return `<p class="trend">순위 추이 ${trend.map((p) => `<span>${esc(week(p.week))} <b>${p.rank}위</b></span>`).join(' → ')}</p>`;
}

function catSwitch(r) {
  if (!r.categories || r.categories.length < 2) return '';
  return `<nav class="chips" aria-label="다른 업종으로 보기">${r.categories
    .map((c) => c.key === r.category.key
      ? `<span class="chip on" aria-current="true">${esc(c.name)} ${c.rank}위</span>`
      : `<a class="chip" data-nav href="${reportPath(r.entity.id, c.key)}">${esc(c.name)} ${c.rank}위</a>`)
    .join('')}</nav>`;
}

function regions(list) {
  if (!list?.length) return '';
  return `<section class="block">
    <h2>지역 질문 순위 <small>지역 지수</small></h2>
    <p class="muted">‘지역 + 업종’ 질문에서 이 업체가 순위에 든 지역입니다. 순위는 그 지역 질문 안의 자리이며, 몇 곳 가운데인지는 GenRank.com이 주지 않습니다.</p>
    <ul class="list">${list.map((g) => `<li>${esc(g.name)} <span class="num-s">질문 ${n(g.questions)}개${g.best ? ` · 가장 좋은 순위 ${g.best}위` : ''}</span></li>`).join('')}</ul>
  </section>`;
}

function todo(actions, cats) {
  if (!actions.length) return '';
  return `<section class="block todo">
    <h2>할 일 ${actions.length}가지 <small>이 앱의 해석</small></h2>
    ${cats > 1 ? '<p class="muted">고른 업종 기준입니다. 위의 업종 칩을 누르면 다른 업종 기준으로 바뀝니다.</p>' : ''}
    <ol>${actions
      .map((a) => `<li><p class="todo-title">${esc(a.title)}</p><p>${esc(a.why)}</p>${a.tip ? `<p class="tip">${esc(a.tip)}</p>` : ''}</li>`)
      .join('')}</ol>
  </section>`;
}

function surfaces(r) {
  const w = r.window ? `${week(r.window.from_week)} ~ ${week(r.window.to_week)}` : '최근 4주';
  if (!r.surfaces.some((s) => s.measured))
    return `<section class="block"><h2>AI별 성적</h2><p class="muted">이 업종에서는 우리 이름의 AI별 측정이 없습니다.${r.categories?.length > 1 ? ' 위의 다른 업종을 눌러 보세요.' : ''}</p></section>`;
  return `<section class="block">
    <h2>AI별 성적 <small>${esc(w)}</small></h2>
    <p class="muted">위 순위는 GenRank의 AI별 가중 점수이고, 이 표는 AI 답 안에 이름이 나온 횟수입니다. 기준이 달라 순위가 높아도 어떤 AI에서는 밀릴 수 있습니다.${r.category.key.startsWith('products-') ? ' 이 업종 순위에는 제품 브랜드가 들어 있어, 판매처라면 제품 브랜드와 나란히 비교됩니다.' : ''}</p>
    <table class="grid">
      <thead><tr><th scope="col">AI</th><th scope="col">우리 이름</th><th scope="col">우리 말고 가장 많이 나온 곳 <small>이 업종 순위 상위 행 가운데 우리 지점·업체가 아닌 브랜드 ${n(r.rivalPool)}곳 중, 한 행의 횟수(제품·지점 행은 브랜드 이름으로 표시, 같은 브랜드 행끼리 더하지 않음)</small></th></tr></thead>
      <tbody>${r.surfaces
        .map((s) => {
          if (!s.measured) return `<tr><th scope="row">${esc(s.name)}</th><td colspan="2" class="muted">측정 안 됨</td></tr>`;
          const zero = s.mentions === 0;
          return `<tr>
            <th scope="row">${esc(s.name)}</th>
            <td><span class="num ${zero ? 'down' : ''}">${n(s.mentions)}</span><span class="of">/ 답 ${n(s.trials)}개</span>
              <span class="bar" aria-hidden="true"><i style="width:${(s.mentions / s.trials) * 100}%"></i></span></td>
            <td>${s.rival ? `${esc(s.rival.name)} <span class="num-s">${n(s.rival.mentions)}번</span>${s.rival.mentions === s.mentions ? ' <span class="tag">우리와 같음</span>' : ''}` : '<span class="muted">비교한 업체 중 이름 나온 곳 없음</span>'}</td>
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
    <h2>놓친 질문 <small>GenRank 질문 순위가 높은 순</small></h2>
    <p class="muted">최근 4주 GenRank 집계에 우리 이름이 없고, 가장 최근 측정 주의 원래 답 글에도 이름이 한 번도 없는 질문입니다.</p>
    ${questions(real)}
  </section>`;
}

function nearly(list) {
  const real = (list || []).filter((q) => q.answers);
  if (!real.length) return '';
  return `<section class="block">
    <h2>답에는 나오지만 GenRank 집계에서 빠진 질문</h2>
    <p class="muted">가장 최근 측정 주 답 글에는 우리 이름이 나왔는데, 최근 4주 GenRank 집계에는 이 업체로 잡히지 않은 질문입니다. GenRank가 그 이름을 제품·지점·구매처로 잡았을 수 있습니다. 답 글에서 우리 업체 이름이 어떻게 쓰였는지 확인해 보세요.</p>
    ${questions(real)}
  </section>`;
}

function questions(real) {
  return `${real
      .map((q) => {
        const a = q.answers;
        const s = q.signals;
        const vol = s && (s.naverPc != null || s.naverMobile != null || s.google != null)
          ? `검색 신호(GenRank.com이 이 질문의 검색 수요로 모은 값) 네이버 PC ${nn(s.naverPc)} · 모바일 ${nn(s.naverMobile)} · 구글 ${nn(s.google)}` : '';
        return `<div class="q">
          <p class="q-text">“${esc(q.text)}”</p>
          <p class="q-meta">${esc(week(a.weekStart))} AI 답 ${n(a.answers)}개 중 우리 이름 <b class="${a.named ? 'up' : 'down'}">${n(a.named)}번</b>${a.noPick ? ` <span class="muted">(우리 이름 없는 답 중 ${n(a.noPick)}개는 업체를 고르지 않은 답)</span>` : ''}${vol ? ` · ${esc(vol)}` : ''}</p>
          ${a.rivals.length ? `<p class="q-rivals">대신 나온 이름(이 업종 순위 상위 50곳 안의 업체·브랜드, 제품·지점 이름은 첫 낱말 브랜드로 묶음, 그 이름이 답 글에 적혔거나 GenRank가 그 답에서 뽑은 답 개수): ${a.rivals.map((x) => `${esc(x.name)} <span class="num-s">${x.count}</span>`).join(', ')}</p>` : ''}
          ${quotes(a.perModel)}
        </div>`;
      })
      .join('')}`;
}

function quotes(perModel) {
  const withQuote = perModel.filter((p) => p.quote).slice(0, 2);
  if (!withQuote.length) return '';
  return `<details><summary>AI가 실제로 한 말</summary>${withQuote
    .map((p) => `<blockquote><cite>${esc(p.model)}${p.mine ? (p.inText === false ? ' · GenRank가 이 답에서 우리를 꼽았지만 글에는 이름이 그대로 없음' : ' · 우리 이름 나옴') : ''}</cite>${esc(p.quote)}</blockquote>`)
    .join('')}</details>`;
}

function gaps(r) {
  if (!r.gaps.length) return '';
  return `<section class="block">
    <h2>빈 출처 <small>${esc(week(r.citedWeek))} 이 업종 답이 인용한 곳</small></h2>
    <p class="muted">그 주 이 업종 AI 답이 많이 인용한 사이트 가운데, GenRank가 집계한 ‘우리 이름이 나온 답의 출처’에는 없는 곳입니다.</p>
    <ul class="list">${r.gaps
      .map(
        (g) => `<li><span class="dom">${esc(g.domain)}</span> ${g.type && g.type !== '기타' ? `<span class="tag">${esc(g.type)}</span>` : ''}
          <span class="num-s">답 ${n(g.responses)}개가 인용</span>
          ${g.page?.title && !/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(g.page.title.trim()) ? `<br><span class="muted">가장 많이 인용된 쪽: ${esc(g.page.title)}</span>` : ''}</li>`,
      )
      .join('')}</ul>
  </section>`;
}

function co(list) {
  if (!list.length) return '';
  return `<section class="block">
    <h2>같은 답에 함께 나온 이름 <small>모든 업종 합산</small></h2>
    <p class="muted">AI 답에서 우리 이름과 같은 답에 함께 나온 이름입니다(쇼핑몰·플랫폼도 섞일 수 있습니다). 업종을 바꿔도 같은 목록입니다(GenRank가 업종을 나누지 않고 줍니다).</p>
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
    if (code === 'UNAVAILABLE')
      return sec > 120
        ? `<p class="warn">GenRank가 잠시 응답하지 않습니다. 몇 분 뒤에 다시 열어 주세요.</p>`
        : `<p class="warn">GenRank가 잠시 응답하지 않습니다. <span data-countdown="${sec}">${sec}</span>초 뒤에 저절로 다시 시도합니다.</p>`;
    if (code === 'QUOTA_EXCEEDED' || sec > 120)
      return `<p class="warn">오늘 조회할 수 있는 양을 다 썼습니다. 최근 6시간 안에 만들어진 진단서는 열립니다. 다른 업체는 내일 다시 와 주세요.</p>`;
    return `<p class="warn">잠깐 요청이 몰렸습니다. <span data-countdown="${sec}">${sec}</span>초 뒤에 저절로 다시 시도합니다.</p>`;
  }
  if (code === 'QUOTA_LOW')
    return `<p class="warn">새 조회는 잠시 멈췄습니다. 이미 만들어진 진단서와 검색 결과는 열립니다.</p>`;
  if (code === 'GONE' || err.status === 410) return `<p class="empty">이 업체는 측정 목록에서 빠졌습니다. <a data-nav href="/">다른 업체 찾기</a></p>`;
  if (code === 'BAD_ID' || code === 'BAD_QUERY' || err.status === 400) return `<p class="empty">주소가 잘못됐습니다. <a data-nav href="/">이름으로 찾기</a></p>`;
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
  try {
    await navigator.clipboard.writeText(location.href);
    b.textContent = '복사했습니다';
  } catch {
    b.textContent = '복사하지 못했습니다. 주소창의 주소를 복사해 주세요';
  }
});

// 인쇄할 때는 접어 둔 ‘AI가 실제로 한 말’도 펼친다
addEventListener('beforeprint', () => document.querySelectorAll('details').forEach((d) => (d.open = true)));

route();
