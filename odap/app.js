/* 오답노트 (태블릿용)
   - 기록은 이 태블릿 브라우저 안에만 저장됩니다(localStorage, 사진은 IndexedDB). 서버로 보내지 않습니다.
   - 같은 주소의 다른 페이지(루틴보드)와 섞이지 않게 모든 저장 이름 앞에 "odap_"을 붙였습니다.
   - 아이 화면 문구는 반말, 부모님 화면 문구는 존댓말입니다. */
(function () {
  'use strict';
  var KEY = 'odap_v1';
  var $app = document.getElementById('app');
  var photoInput = document.getElementById('photoInput');
  var backupInput = document.getElementById('backupInput');

  // ---------- 저장 ----------
  function load() {
    try { var d = JSON.parse(localStorage.getItem(KEY)); if (d && d.notes) return d; } catch (e) {}
    return { owner: null, names: { first: '첫째', second: '둘째' }, pin: '', notes: [], books: { first: [], second: [] } };
  }
  var db = load();
  if (!db.books) db.books = { first: [], second: [] };
  // 루틴보드가 읽는 알림용 값: 아이별로 가장 가까운 다시 풀 날. 예) {"first":"2026-12-19","second":null}
  var DUE_KEY = 'odap_due';
  function writeDue() {
    var o = { first: null, second: null };
    db.notes.forEach(function (n) {
      var d = n.status === 'waiting' ? n.due : n.status === 'needsReason' ? n.created : null;
      if (d && (!o[n.child] || d < o[n.child])) o[n.child] = d;
    });
    try { localStorage.setItem(DUE_KEY, JSON.stringify(o)); } catch (e) {}
  }
  // 루틴보드 단원평가에서 틀린 문제가 들어오는 곳 (README의 "odap_inbox" 참고)
  var INBOX_KEY = 'odap_inbox';
  function takeInbox() {
    var raw; try { raw = JSON.parse(localStorage.getItem(INBOX_KEY) || '[]'); } catch (e) { raw = []; }
    if (!Array.isArray(raw) || !raw.length) return 0;
    var have = {}; db.notes.forEach(function (n) { have[n.id] = true; });
    var added = 0;
    raw.forEach(function (q) {
      if (!q || (q.child !== 'first' && q.child !== 'second') || !q.question) return;
      var id = 'q_' + String(q.id || (q.set + '_' + q.qid + '_' + (q.date || ''))).replace(/[^\w가-힣.-]/g, '_');
      if (have[id]) return; have[id] = true;
      db.notes.push({
        id: id, kind: 'quiz', child: q.child, created: /^\d{4}-\d{2}-\d{2}$/.test(q.date || '') ? q.date : today(),
        source: String(q.set || '단원평가'), qid: String(q.qid || ''), question: String(q.question),
        choices: Array.isArray(q.choices) ? q.choices.map(String).slice(0, 8) : null,
        answer: q.answer, picked: q.picked, image: typeof q.image === 'string' && !/^(javascript|data):/i.test(q.image) ? q.image : '',
        page: '', num: '', hasPhoto: false, reason: '', blankA: '', blankB: '', alone: true,
        due: today(), status: 'needsReason', tries: [], parent: { checked: false, memo: '' }
      });
      added++;
    });
    if (save()) { try { localStorage.setItem(INBOX_KEY, '[]'); } catch (e) {} }
    return added;
  }
  function isRight(n, i) {
    if (typeof n.answer === 'number') return i === n.answer;
    return n.choices && norm(n.choices[i]) === norm(n.answer);
  }
  function answerText(n, v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number' && n.choices && n.choices[v] != null) return (v + 1) + '번 ' + n.choices[v];
    return String(v);
  }
  function save() {
    writeDue();
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
    catch (e) { toast('저장할 자리가 모자라. 엄마 아빠한테 말해 줘.'); return false; }
  }
  if (navigator.storage && navigator.storage.persist) { try { navigator.storage.persist(); } catch (e) {} }

  // 사진: IndexedDB
  var idb = null;
  function openIdb() {
    return new Promise(function (res) {
      if (idb) return res(idb);
      if (!window.indexedDB) return res(null);
      var r = indexedDB.open('odap_photos', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('p'); };
      r.onsuccess = function () { idb = r.result; res(idb); };
      r.onerror = function () { res(null); };
    });
  }
  function putPhoto(id, data) {
    return openIdb().then(function (d) {
      if (!d) return false;
      return new Promise(function (res) {
        var t = d.transaction('p', 'readwrite'); t.objectStore('p').put(data, id);
        t.oncomplete = function () { res(true); }; t.onerror = function () { res(false); };
      });
    });
  }
  function getPhoto(id) {
    return openIdb().then(function (d) {
      if (!d) return null;
      return new Promise(function (res) {
        var r = d.transaction('p').objectStore('p').get(id);
        r.onsuccess = function () { res(r.result || null); }; r.onerror = function () { res(null); };
      });
    });
  }
  function delPhoto(id) {
    return openIdb().then(function (d) {
      if (!d) return; d.transaction('p', 'readwrite').objectStore('p').delete(id);
    });
  }
  function shrink(file) {
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var max = 1200, w = img.width, h = img.height, s = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(); };
      img.src = url;
    });
  }

  // ---------- 날짜 ----------
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function today() { return ymd(new Date()); }
  function addDays(n) { var d = new Date(); d.setDate(d.getDate() + n); return ymd(d); }
  var WD = ['일', '월', '화', '수', '목', '금', '토'];
  function nice(s) { if (!s) return ''; var p = s.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]); return (+p[1]) + '월 ' + (+p[2]) + '일 (' + WD[d.getDay()] + ')'; }

  // ---------- 도움 ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function uid() { return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function nm(c) { return (db.names && db.names[c]) || (c === 'first' ? '첫째' : '둘째'); }
  function toast(t) { var el = document.createElement('div'); el.className = 'toast'; el.textContent = t; document.body.appendChild(el); setTimeout(function () { el.remove(); }, 2600); }
  function norm(s) { return String(s || '').replace(/\s+/g, '').replace(/[,.]/g, '').toLowerCase(); }
  function dueNotes(c) { var t = today(); return db.notes.filter(function (n) { return n.child === c && n.status === 'waiting' && n.due <= t; }); }

  var REASONS = {
    second: ['계산하다가 실수했어', '문제를 잘못 읽었어', '어떻게 푸는지 몰랐어', 'cm, 개 같은 단위나 문제 속 약속을 놓쳤어', '잘 모르겠어'],
    first: ['계산 실수', '문제를 잘못 읽음', '방법을 몰랐음', '단위나 조건을 놓침', '잘 모르겠음']
  };
  var PRESET = ['수학익힘책', '수학 교과서'];
  function booksFor(c) { return PRESET.concat(db.books[c] || []); }

  // ---------- 화면 상태 ----------
  var S = { view: 'start', child: null, draft: null, step: 0, note: null, rs: null, ptab: null, pfilter: 'todo' };
  function go(view, extra) { S.view = view; if (extra) for (var k in extra) S[k] = extra[k]; render(); window.scrollTo(0, 0); }

  function render() {
    var v = VIEWS[S.view] || VIEWS.start;
    $app.className = S.view.indexOf('parent') === 0 ? 'parent' : '';
    $app.innerHTML = v();
    afterRender();
  }
  var after = [];
  function afterRender() { var a = after; after = []; a.forEach(function (f) { f(); }); }
  function showPhoto(id, sel) {
    after.push(function () {
      getPhoto(id).then(function (src) { var el = document.querySelector(sel); if (el && src) { el.src = src; el.hidden = false; } });
    });
  }

  var VIEWS = {};

  // ---------- 처음: 누구 태블릿? ----------
  VIEWS.start = function () {
    if (db.owner && !S.pickAnyway) { S.child = db.owner; return VIEWS.home(); }
    return '' +
      '<h1>누가 쓸 거야?</h1><p class="sub">이름을 눌러 봐.</p>' +
      '<div class="grid2" style="margin-top:22px">' +
      '<button class="btn who" data-act="pick" data-c="first"><span class="em">🙂</span>' + esc(nm('first')) + '</button>' +
      '<button class="btn who blue" data-act="pick" data-c="second"><span class="em">😄</span>' + esc(nm('second')) + '</button>' +
      '</div>' +
      (db.owner ? '' : '<p class="small center" style="margin-top:18px">한 번 고르면 다음부터는 바로 열려.</p>') +
      parentDoor();
  };
  function parentDoor() {
    return '<div class="center" style="margin-top:40px"><button class="link hold" id="pdoor">부모님 (2초 꾹 누르기)<span class="fill"></span></button></div>';
  }

  // ---------- 아이 첫 화면 ----------
  VIEWS.home = function () {
    var c = S.child, due = dueNotes(c), mine = db.notes.filter(function (n) { return n.child === c; });
    var h = '<div class="top"><h1>' + esc(nm(c)) + ', 안녕!</h1></div>';
    var nr = db.notes.filter(function (n) { return n.child === c && n.status === 'needsReason'; });
    if (nr.length) {
      h += '<div class="card due"><h2>단원평가에서 틀린 문제가 ' + nr.length + '개 있어.</h2>' +
        '<p>왜 틀렸는지만 골라 보자. 금방 끝나!</p>' +
        '<button class="btn" data-act="qreason" data-id="' + nr[0].id + '">이유 고르러 가기</button></div>';
    }
    if (due.length) {
      h += '<div class="card due"><h2>오늘 다시 풀 문제가 ' + due.length + '개 있어!</h2>' +
        '<p>노트는 안 보고, 문제만 다시 풀어 보는 거야.</p>' +
        '<button class="btn green" data-act="resolve" data-id="' + due[0].id + '">다시 풀러 가기</button></div>';
    } else {
      var next = mine.filter(function (n) { return n.status === 'waiting'; }).sort(function (a, b) { return a.due < b.due ? -1 : 1; })[0];
      h += '<p class="sub">' + (next ? '다음 다시 풀기는 ' + nice(next.due) + '이야.' : '오늘 다시 풀 문제는 없어.') + '</p>';
    }
    h += '<button class="btn" data-act="new">✏️ 틀린 문제 적기</button>';
    h += '<button class="btn light" data-act="mylist">내 노트 보기 (' + mine.length + ')</button>';
    h += '<div class="center" style="margin-top:28px"><a class="link" href="../">루틴보드로 돌아가기</a> <button class="link" data-act="switch">다른 사람이야</button></div>';
    h += parentDoor();
    return h;
  };

  // ---------- 새 노트 (거의 누르기만) ----------
  function stepsFor(c) {
    if (S.draft && S.draft.quiz) return c === 'second' ? ['reason', 'when'] : ['reason', 'blank', 'when'];
    return c === 'second'
      ? ['book', 'page', 'num', 'photo', 'reason', 'alone', 'when']
      : ['book', 'page', 'num', 'photo', 'reason', 'blank', 'alone', 'when'];
  }
  function dots(n, i) { var s = '<div class="dots">'; for (var k = 0; k < n; k++) s += '<i class="' + (k <= i ? 'on' : '') + '"></i>'; return s + '</div>'; }
  function wizTop() {
    var st = stepsFor(S.child);
    return '<div class="top"><button class="back" data-act="wback">← 뒤로</button>' + dots(st.length, S.step) + '</div>';
  }
  function keypad(field, unit) {
    var v = S.draft[field] || '';
    var h = '<div class="pad-show">' + (v ? esc(v) + '<small>' + unit + '</small>' : '<span class="ph">숫자를 눌러 봐</span>') + '</div><div class="pad">';
    ['1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (k) { h += '<button data-act="key" data-f="' + field + '" data-v="' + k + '">' + k + '</button>'; });
    h += '<button class="del" data-act="key" data-f="' + field + '" data-v="del">지우기</button>' +
      '<button data-act="key" data-f="' + field + '" data-v="0">0</button>' +
      '<button class="ok" data-act="next"' + (v ? '' : ' disabled') + '>다음</button></div>' +
      '<button class="btn light small-btn" data-act="skipnum" data-f="' + field + '">잘 모르겠어</button>';
    return h;
  }
  VIEWS.wiz = function () {
    var d = S.draft, c = S.child, kind = stepsFor(c)[S.step], h = wizTop();
    if (kind === 'book') {
      h += '<h2>어느 책에 있는 문제야?</h2>';
      booksFor(c).forEach(function (s) { h += '<button class="choice" data-act="book" data-v="' + esc(s) + '">' + esc(s) + '</button>'; });
      if (S.addingBook) {
        h += '<div class="card"><label class="f">새 책 이름 (한 번만 넣으면 다음부터는 누르기만 하면 돼)</label>' +
          '<input type="text" id="newbook" placeholder="예: 우등생 해법수학"><button class="btn" data-act="addbook">넣기</button></div>';
        after.push(function () { var el = document.getElementById('newbook'); if (el) el.focus(); });
      } else {
        h += '<button class="choice add" data-act="showaddbook">+ 다른 책</button>';
      }
    } else if (kind === 'page') {
      h += '<h2>몇 쪽이야?</h2>' + keypad('page', '쪽');
    } else if (kind === 'num') {
      h += '<h2>몇 번 문제야?</h2>' + keypad('num', '번');
    } else if (kind === 'photo') {
      h += '<h2>문제를 사진으로 찍어 둘까?</h2><p class="sub">내가 푼 게 같이 보이게 찍으면 더 좋아. 안 찍어도 돼.</p>';
      h += '<img class="photo" id="pv" hidden alt="찍은 문제">';
      if (d.photo) after.push(function () { var el = document.getElementById('pv'); el.src = d.photo; el.hidden = false; });
      h += '<button class="btn blue" data-act="takephoto">📷 ' + (d.photo ? '다시 찍기' : '사진 찍기') + '</button>';
      h += '<button class="btn' + (d.photo ? '' : ' light') + '" data-act="next">' + (d.photo ? '다음' : '안 찍고 넘어가기') + '</button>';
    } else if (kind === 'reason') {
      if (d.quiz) h += quizCard(d.quiz, 'qimg', true);
      h += '<h2>왜 틀렸을까? 하나 골라 봐</h2>';
      REASONS[c].forEach(function (r) { h += '<button class="choice' + (d.reason === r ? ' on' : '') + '" data-act="reason" data-v="' + esc(r) + '">' + esc(r) + '</button>'; });
    } else if (kind === 'blank') {
      h += '<h2>한 줄로 채워 볼래?</h2>' +
        '<p class="sub">키보드에 있는 🎤 마이크를 누르고 말하면 글자로 들어가. 짧게 해도 되고, 건너뛰어도 돼.</p>' +
        '<div class="blank">나는<input type="text" id="ba" value="' + esc(d.blankA) + '" placeholder="내가 생각한 것">' +
        '라고 생각했는데, 사실은<input type="text" id="bb" value="' + esc(d.blankB) + '" placeholder="몰라도 돼">였다.</div>' +
        '<button class="btn" data-act="next">다음</button>' +
        '<button class="btn light small-btn" data-act="skip">건너뛰기</button>';
    } else if (kind === 'alone') {
      h += '<h2>혼자 했어?</h2><div class="grid2">' +
        '<button class="choice' + (d.alone === true ? ' on' : '') + '" data-act="alone" data-v="1">혼자 했어</button>' +
        '<button class="choice' + (d.alone === false ? ' on' : '') + '" data-act="alone" data-v="0">도움 받았어</button></div>';
    } else if (kind === 'when') {
      h += '<h2>언제 다시 풀어 볼까?</h2><p class="sub">그날은 노트를 안 보고 풀 거야.</p>' +
        '<button class="choice" data-act="when" data-v="2">이틀 뒤 · ' + nice(addDays(2)) + '</button>' +
        '<button class="choice" data-act="when" data-v="3">사흘 뒤 · ' + nice(addDays(3)) + '</button>';
    }
    return h;
  };
  function grab() {
    var d = S.draft; if (!d) return;
    var v = function (id) { var el = document.getElementById(id); return el ? el.value.trim() : null; };
    var x = v('ba'); if (x !== null) d.blankA = x;
    x = v('bb'); if (x !== null) d.blankB = x;
  }
  function finishNote(days) {
    var d = S.draft;
    if (d.quiz) {
      var q = d.quiz;
      q.reason = d.reason; q.blankA = d.blankA || ''; q.blankB = d.blankB || ''; q.due = addDays(days); q.status = 'waiting';
      if (!save()) return;
      return go('saved', { note: q, draft: null });
    }
    var n = {
      id: d.id, child: S.child, created: today(), source: d.source, page: d.page || '', num: d.num || '',
      hasPhoto: !!d.photo, reason: d.reason, blankA: d.blankA || '', blankB: d.blankB || '',
      alone: d.alone, due: addDays(days), status: 'waiting', tries: [], parent: { checked: false, memo: '' }
    };
    var go2 = function () {
      db.notes.push(n);
      if (!save()) { db.notes.pop(); return; }
      go('saved', { note: n, draft: null });
    };
    if (d.photo) putPhoto(n.id, d.photo).then(function (ok) { if (!ok) { n.hasPhoto = false; toast('사진은 저장하지 못했어.'); } go2(); });
    else go2();
  }
  VIEWS.saved = function () {
    var n = S.note, nr = db.notes.filter(function (x) { return x.child === S.child && x.status === 'needsReason'; });
    return '<div class="cheer">👍</div><p class="big">다 적었어! 잘했어.</p>' +
      '<p class="center">' + nice(n.due) + '에 다시 풀어 보자.<br>그날은 노트 안 보고 푸는 거야.</p>' +
      (nr.length ? '<button class="btn" data-act="qreason" data-id="' + nr[0].id + '" style="margin-top:30px">다음 문제 이유 고르기 (' + nr.length + '개 남았어)</button>' : '') +
      '<button class="btn' + (nr.length ? ' light' : '') + '" data-act="home" style="margin-top:' + (nr.length ? '6' : '30') + 'px">처음으로</button>' +
      (n.kind === 'quiz' ? '' : '<button class="btn light" data-act="new">하나 더 적기</button>');
  };

  // ---------- 문제 보여 주기 ----------
  function quizCard(n, imgId, showPicked) {
    var h = '<div class="card prob"><span class="small">' + esc(n.source) + (n.qid ? ' · ' + esc(n.qid) : '') + '</span>' +
      '<p style="font-size:26px;font-weight:700;margin:6px 0">' + esc(n.question) + '</p>';
    if (n.image) h += '<img class="photo" src="' + esc(n.image) + '" alt="문제 그림">';
    if (showPicked && n.picked != null && n.picked !== '') h += '<p class="sub">내가 고른 답: ' + esc(answerText(n, n.picked)) + '</p>';
    return h + '</div>';
  }
  function where(n) { if (n.kind === 'quiz') return esc(n.source) + (n.qid ? ' · ' + esc(n.qid) : ''); return esc(n.source) + (n.page ? ' ' + esc(n.page) + '쪽' : '') + (n.num ? ' ' + esc(n.num) + '번' : ''); }
  function probBlock(n, imgId) {
    var h = '<div class="card prob center"><p style="font-size:34px;font-weight:800;margin:8px 0">' + where(n) + '</p>';
    if (n.hasPhoto) { h += '<img class="photo" id="' + imgId + '" hidden alt="문제 사진"><p class="small">사진에 예전에 쓴 답이 보이면 손으로 가리고 풀어 봐.</p>'; showPhoto(n.id, '#' + imgId); }
    return h + '</div>';
  }
  function oldNote(n) {
    var h = '<div class="card">';
    if (n.reason) h += '<div class="kv"><span>그때 고른 이유</span>' + esc(n.reason) + '</div>';
    if (n.blankA || n.blankB) h += '<div class="kv"><span>그때 쓴 한 줄</span>나는 ' + esc(n.blankA || '___') + '라고 생각했는데, 사실은 ' + esc(n.blankB || '___') + '였다.</div>';
    h += '<div class="kv"><span>그때</span>' + (n.alone === false ? '도움 받았어' : '혼자 했어') + '</div>';
    return h + '</div>';
  }

  // ---------- 다시 풀기 ----------
  function findNote(id) { for (var i = 0; i < db.notes.length; i++) if (db.notes[i].id === id) return db.notes[i]; return null; }
  VIEWS.rs1 = function () {
    var n = S.note;
    if (n.kind === 'quiz' && n.choices && n.choices.length) {
      var h = '<div class="top"><button class="back" data-act="home">← 처음으로</button></div>' +
        '<h2>' + (S.rs.retried ? '한 번 더! 천천히 다시 읽어 봐.' : '노트는 덮어 두고,<br>이 문제를 다시 풀어 봐.') + '</h2>' + quizCard(n, 'rsimg', false);
      n.choices.forEach(function (ch, i) { h += '<button class="choice" data-act="rspick" data-i="' + i + '">' + (i + 1) + '. ' + esc(ch) + '</button>'; });
      return h;
    }
    if (n.kind === 'quiz') {
      return '<div class="top"><button class="back" data-act="home">← 처음으로</button></div>' +
        '<h2>노트는 덮어 두고,<br>이 문제를 다시 풀어 봐.</h2>' + quizCard(n, 'rsimg', false) +
        '<p class="center">공책에 풀고, 엄마 아빠한테 보여 줘.</p>' +
        '<div class="grid2"><button class="btn green" data-act="rsright">맞았대!</button><button class="btn light" data-act="rswrong">틀렸대</button></div>';
    }
    return '<div class="top"><button class="back" data-act="home">← 처음으로</button></div>' +
      '<h2>' + (S.rs.retried ? '한 번 더!' : '노트는 덮어 두고,<br>이 문제만 다시 풀어 봐.') + '</h2>' + probBlock(n, 'rsimg') +
      '<p class="center">공책에 풀고, 엄마 아빠한테 보여 줘.</p>' +
      '<div class="grid2"><button class="btn green" data-act="rsright">맞았대!</button><button class="btn light" data-act="rswrong">틀렸대</button></div>';
  };
  VIEWS.rsRight = function () {
    var n = S.note, c = S.child, h = '<div class="cheer">🎉</div><p class="big">맞았어! 대단한데?</p><h2 style="margin-top:20px">이제 처음 쓴 노트를 열어 보자.</h2>' + oldNote(n);
    if (n.kind === 'quiz' && n.picked != null && n.picked !== '') h = h.replace('<div class="card"><div class="kv">', '<div class="card"><div class="kv"><span>그때 고른 답</span>' + esc(answerText(n, n.picked)) + '</div><div class="kv">');
    if (c === 'second') {
      h += '<h3>처음엔 이렇게 골랐는데, 지금 보니 어때?</h3><p class="sub">엄마 아빠한테 말로 해 줘. 생각만 해 봐도 돼.</p>' +
        '<button class="btn green" data-act="rssave">말했어!</button>';
    } else {
      h += '<h3>처음에 쓴 이유랑 오늘 푼 방법, 뭐가 달라졌어?</h3>' +
        '<p class="sub">🎤 눌러서 말로 넣어도 되고, 그냥 엄마 아빠한테 말해도 돼.</p>' +
        '<input type="text" id="cmp" placeholder="짧게 한 줄">' +
        (!n.blankB ? '<label class="f">처음에 비워 둔 "사실은 ___였다"도 채워 볼래?</label><input type="text" id="bb2" placeholder="몰라도 돼">' : '') +
        '<button class="btn green" data-act="rssave">끝!</button>';
    }
    return h;
  };
  VIEWS.rsWrongOnce = function () {
    return '<div class="cheer">🤔</div><p class="big">괜찮아, 헷갈릴 수 있어.</p>' +
      '<p class="center">' + (S.note.kind === 'quiz' && S.note.choices ? '문제를 천천히 다시 읽고 한 번 더 골라 볼래?' : '엄마 아빠한테 힌트 하나만 달라고 해서 한 번 더 풀어 볼래?') + '</p>' +
      '<button class="btn" data-act="rsretry" style="margin-top:24px">한 번 더 풀어 볼래</button>' +
      '<button class="btn light" data-act="rsgiveup">다음에 할래</button>';
  };
  VIEWS.rsEnd = function () {
    var n = S.note;
    if (S.rs.result === 'right') return '<div class="cheer">⭐</div><p class="big">오늘 다시 풀기 끝!</p><p class="center">이 문제는 이제 자신 있지?</p>' + endBtns();
    if (n.status === 'together') return '<div class="cheer">🤝</div><p class="big">이 문제는 엄마 아빠랑 같이 보자.</p><p class="center">혼자 세 번이나 해 본 거, 그것도 대단한 거야.</p>' + endBtns();
    return '<div class="cheer">💪</div><p class="big">' + nice(n.due) + '에 한 번 더 해 보자.</p><p class="center">오늘 해 본 것만으로도 머리가 기억하고 있어.</p>' + endBtns();
  };
  function endBtns() {
    var due = dueNotes(S.child);
    return (due.length ? '<button class="btn green" data-act="resolve" data-id="' + due[0].id + '" style="margin-top:28px">다음 문제 다시 풀기 (' + due.length + '개 남았어)</button>' : '') +
      '<button class="btn' + (due.length ? ' light' : '') + '" data-act="home" style="margin-top:' + (due.length ? '6' : '28') + 'px">처음으로</button>';
  }
  function recordTry(result, compare, extraBlank) {
    var n = S.note;
    n.tries.push({ date: today(), result: result, retry: !!S.rs.retried, compare: compare || '', picks: S.rs.picks || null });
    if (extraBlank && !n.blankB) n.blankB = extraBlank;
    if (result === 'right') { n.status = 'done'; n.doneOn = today(); }
    else {
      var wrongDays = n.tries.filter(function (t) { return t.result === 'wrong'; }).length;
      if (wrongDays >= 3) n.status = 'together'; else n.due = addDays(3);
    }
    n.parent.checked = false; // 새 기록이 생겼으니 부모님 확인 목록에 다시 올림
    save();
    S.rs.result = result;
    go('rsEnd');
  }

  // ---------- 내 노트 ----------
  VIEWS.mylist = function () {
    var c = S.child, list = db.notes.filter(function (n) { return n.child === c; }).slice().reverse();
    var h = '<div class="top"><button class="back" data-act="home">← 처음으로</button></div><h2>내 노트</h2>';
    if (!list.length) h += '<p class="sub">아직 적은 노트가 없어. 틀린 문제가 생기면 적어 보자!</p>';
    list.forEach(function (n) {
      h += '<div class="card"><b>' + where(n) + '</b> <span class="small">' + nice(n.created) + '</span><br>';
      if (n.status === 'needsReason') {
        h += '<p>왜 틀렸는지 아직 안 골랐어.</p><button class="btn small-btn" data-act="qreason" data-id="' + n.id + '">지금 고르기</button>';
      } else if (n.status === 'waiting') {
        h += '<p class="lock">🔒 ' + nice(n.due) + '에 다시 풀 거라서 지금은 닫아 뒀어.</p>';
      } else {
        if (n.status === 'done') h += '<span class="tag g">다시 풀어서 맞혔어</span>';
        if (n.status === 'together') h += '<span class="tag y">엄마 아빠랑 같이 보기</span>';
        if (n.reason) h += '<div class="kv"><span>고른 이유</span>' + esc(n.reason) + '</div>';
        if (n.blankA || n.blankB) h += '<div class="kv"><span>내가 쓴 한 줄</span>나는 ' + esc(n.blankA || '___') + '라고 생각했는데, 사실은 ' + esc(n.blankB || '___') + '였다.</div>';
        var last = n.tries.filter(function (t) { return t.compare; }).pop();
        if (last) h += '<div class="kv"><span>다시 풀고 한 생각</span>' + esc(last.compare) + '</div>';
      }
      h += '</div>';
    });
    return h;
  };

  // ---------- 부모님 화면 ----------
  VIEWS.parentPin = function () {
    return '<div class="top"><button class="back" data-act="home">← 나가기</button></div><h2>부모님 비밀번호</h2>' +
      '<input type="password" inputmode="numeric" id="pin" autocomplete="off"><button class="btn" data-act="pinok">들어가기</button>';
  };
  function noteMd(n) {
    var L = [], c = n.child, ck = function (on) { return on ? '[x]' : '[ ]'; };
    L.push('# ' + nm(c) + ' 오답노트 (태블릿에서 옮김)', '', '- 날짜: ' + n.created, '- 단원: ', '- 오늘 단계: 1단계 (' + (c === 'second' ? '말로 + 고르기' : '고르기 + 빈칸 문장') + ')', '');
    if (n.kind === 'quiz') L.push('## 틀린 문제', n.source + (n.qid ? ' ' + n.qid : '') + ': ' + n.question + (n.choices ? '\n보기: ' + n.choices.map(function (x, i) { return (i + 1) + ') ' + x; }).join('  ') : ''), '', '## 내가 쓴 답', answerText(n, n.picked), '');
    else L.push('## 틀린 문제', n.source + (n.page ? ' ' + n.page + '쪽' : '') + (n.num ? ' ' + n.num + '번' : '') + (n.hasPhoto ? ' (사진은 태블릿에 있음)' : ''), '');
    if (n.kind !== 'quiz') {
      if (c === 'second') L.push('## 내가 쓴 답', '', '');
      else L.push('## 내가 쓴 답과 풀이', '', '');
    }
    L.push('## 왜 틀렸는지 골라요'); REASONS[c].forEach(function (r) { L.push('- ' + ck(n.reason === r) + ' ' + r); }); L.push('');
    if (c === 'first') L.push('## 빈칸 채우기', '나는 ' + (n.blankA || '________________') + '라고 생각했는데, 사실은 ' + (n.blankB || '________________') + '였다.', '');
    L.push('## 혼자 했나요', '- ' + ck(n.alone === true) + ' 혼자 했어요', '- ' + ck(n.alone === false) + ' 도와줬어요', '');
    L.push('## 다시 풀 날', n.status === 'waiting' ? n.due : '(끝남)', '');
    L.push('## 다시 푼 결과');
    if (!n.tries.length) L.push('(다시 푼 날 채워요)');
    n.tries.forEach(function (t) { L.push('- ' + t.date + ': 노트 덮고 다시 풀기 → ' + (t.result === 'right' ? '맞음' : '틀림') + (t.retry ? ' (힌트 뒤 한 번 더)' : '') + (t.compare ? ' / 아이가 한 말: ' + t.compare : '')); });
    L.push('', '---', '', '## 부모 확인용 (아이에게 보여 주지 않아요)', '- 정답: ' + (n.kind === 'quiz' ? answerText(n, n.answer) : ''), '- 확인 상태: ' + (n.parent.checked ? '부모 확인함' : ''), '- 부모 참고: ' + (n.parent.memo || ''));
    return L.join('\n');
  }
  function copyText(t) {
    var done = function () { toast('복사했어요. PC 공부폴더의 오답노트에 붙여 넣으면 됩니다.'); };
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(done, function () { fallback(t); done(); });
    fallback(t); done();
  }
  function fallback(t) { var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} ta.remove(); }

  VIEWS.parent = function () {
    if (!S.ptab) S.ptab = db.owner || 'first';
    var c = S.ptab, all = db.notes.filter(function (n) { return n.child === c; }).slice().reverse();
    var todo = all.filter(function (n) { return !n.parent.checked; });
    var list = S.pfilter === 'todo' ? todo : all;
    var h = '<div class="top"><button class="back" data-act="home">← 아이 화면으로</button><button class="link" data-act="psettings">설정·백업</button></div>' +
      '<h1>부모님 화면</h1>' +
      '<div class="tabs"><button data-act="ptab" data-c="first" class="' + (c === 'first' ? 'on' : '') + '">' + esc(nm('first')) + '</button>' +
      '<button data-act="ptab" data-c="second" class="' + (c === 'second' ? 'on' : '') + '">' + esc(nm('second')) + '</button></div>' +
      '<div class="tabs"><button data-act="pfilter" data-v="todo" class="' + (S.pfilter === 'todo' ? 'on' : '') + '">확인할 것 ' + todo.length + '</button>' +
      '<button data-act="pfilter" data-v="all" class="' + (S.pfilter === 'all' ? 'on' : '') + '">전체 ' + all.length + '</button></div>';
    if (!list.length) h += '<p class="sub">' + (S.pfilter === 'todo' ? '확인할 노트가 없습니다.' : '아직 노트가 없습니다.') + '</p>';
    list.forEach(function (n) {
      var st = n.status === 'needsReason' ? '<span class="tag y">아이가 이유 고르기 전</span>' : n.status === 'waiting' ? '<span class="tag">다시 풀 날 ' + nice(n.due) + '</span>' : n.status === 'done' ? '<span class="tag g">다시 풀어 맞힘</span>' : '<span class="tag y">함께 보기 필요</span>';
      h += '<div class="card"><div>' + st + (n.alone === false ? '<span class="tag p">도움 받음</span>' : '<span class="tag">혼자 함</span>') + ' <span class="small">' + nice(n.created) + '</span></div>' +
        '<p style="font-size:24px"><b>' + where(n) + '</b></p>';
      if (n.kind === 'quiz') {
        h += '<div class="kv"><span>문제</span>' + esc(n.question) + '</div>' +
          '<div class="kv"><span>아이가 고른 답 → 정답</span>' + esc(answerText(n, n.picked) || '-') + ' → ' + esc(answerText(n, n.answer) || '-') + '</div>';
      }
      if (n.hasPhoto) { h += '<img class="photo thumb" id="pi_' + n.id + '" hidden alt="문제 사진">'; showPhoto(n.id, '#pi_' + n.id); }
      h += '<div class="kv"><span>고른 이유</span>' + esc(n.reason || '-') + '</div>';
      if (n.blankA || n.blankB) h += '<div class="kv"><span>빈칸 문장</span>나는 ' + esc(n.blankA || '___') + '라고 생각했는데, 사실은 ' + esc(n.blankB || '___') + '였다.</div>';
      n.tries.forEach(function (t) { h += '<div class="kv"><span>다시 풀기 ' + nice(t.date) + '</span>' + (t.result === 'right' ? '맞음' : '틀림') + (t.retry ? ' (한 번 더 풀어서)' : '') + (t.compare ? '<br>“' + esc(t.compare) + '”' : '') + '</div>'; });
      h += '<hr><label class="f">짧은 메모 (선택, 아이에게는 안 보입니다)</label><input type="text" data-pf="memo" data-id="' + n.id + '" value="' + esc(n.parent.memo) + '">' +
        '<div class="row" style="margin-top:12px"><button class="btn ' + (n.parent.checked ? 'light' : 'green') + '" data-act="pcheck" data-id="' + n.id + '">' + (n.parent.checked ? '확인함 ✓ (취소)' : '확인했어요') + '</button>' +
        '<button class="btn light" data-act="pcopy" data-id="' + n.id + '">글로 복사</button></div>' +
        (n.status !== 'waiting' ? '<button class="link" data-act="preopen" data-id="' + n.id + '">사흘 뒤에 다시 풀게 하기</button> ' : '') +
        '<button class="link" data-act="pdel" data-id="' + n.id + '" style="color:var(--red)">삭제</button></div>';
    });
    return h;
  };
  VIEWS.psettings = function () {
    return '<div class="top"><button class="back" data-act="toparent">← 부모님 화면</button></div><h1>설정·백업</h1>' +
      '<div class="card"><h3>이 태블릿은 누구 것인가요?</h3><p class="small">고르면 열 때 바로 그 아이 화면이 나옵니다.</p><div class="tabs">' +
      '<button data-act="setowner" data-c="first" class="' + (db.owner === 'first' ? 'on' : '') + '">' + esc(nm('first')) + '</button>' +
      '<button data-act="setowner" data-c="second" class="' + (db.owner === 'second' ? 'on' : '') + '">' + esc(nm('second')) + '</button>' +
      '<button data-act="setowner" data-c="" class="' + (!db.owner ? 'on' : '') + '">매번 고르기</button></div></div>' +
      '<div class="card"><h3>화면에 보일 이름</h3><p class="small">이 태블릿 안에만 저장됩니다.</p><div class="row">' +
      '<input type="text" id="n1" value="' + esc(nm('first')) + '"><input type="text" id="n2" value="' + esc(nm('second')) + '"></div>' +
      '<button class="btn small-btn" data-act="savenames">이름 저장</button></div>' +
      '<div class="card"><h3>저장된 책 이름</h3><p class="small">아이가 "+ 다른 책"으로 넣은 이름입니다. 잘못 넣은 이름은 여기서 지우세요.</p>' + bookRows() + '</div>' +
      '<div class="card"><h3>부모님 화면 비밀번호 (선택)</h3><p class="small">비워 두면 "부모님" 글자를 2초 꾹 눌러 들어옵니다.</p>' +
      '<input type="password" inputmode="numeric" id="newpin" autocomplete="off" placeholder="' + (db.pin ? '설정됨 (바꾸려면 새로 입력)' : '숫자 4자리 등') + '">' +
      '<div class="row"><button class="btn small-btn" data-act="savepin">저장</button>' + (db.pin ? '<button class="btn light small-btn" data-act="clearpin">비밀번호 없애기</button>' : '') + '</div></div>' +
      '<div class="card"><h3>모두 글로 복사</h3><p class="small">두 아이의 노트를 PC 공부폴더 양식 그대로 복사합니다.</p>' +
      '<button class="btn light small-btn" data-act="copyall">모두 글로 복사</button></div>' +
      '<div class="card"><h3>백업</h3><p class="small">노트는 이 태블릿 브라우저에만 있습니다. 인터넷 사용 기록을 지우면 함께 지워질 수 있으니, 가끔 백업 파일을 저장해 두세요. (사진은 백업에 들어가지 않습니다)</p>' +
      '<div class="row"><button class="btn light small-btn" data-act="backup">백업 파일 저장</button><button class="btn light small-btn" data-act="restore">백업 불러오기</button></div></div>';
  };

  function bookRows() {
    var h = '';
    ['first', 'second'].forEach(function (c) {
      (db.books[c] || []).forEach(function (b, i) { h += '<div class="row" style="align-items:center"><span>' + esc(nm(c)) + ' · ' + esc(b) + '</span><button class="link" style="flex:0 0 auto;white-space:nowrap" data-act="delbook" data-c="' + c + '" data-i="' + i + '">지우기</button></div>'; });
    });
    return h || '<p class="small">아직 없습니다.</p>';
  }

  // ---------- 누르기 ----------
  $app.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    var a = b.getAttribute('data-act'), id = b.getAttribute('data-id');
    switch (a) {
      case 'pick': S.child = b.getAttribute('data-c'); S.pickAnyway = false; if (!db.owner) { db.owner = S.child; save(); } go('home'); break;
      case 'switch': S.pickAnyway = true; go('start'); break;
      case 'home': S.draft = null; S.pickAnyway = false; go(S.child ? 'home' : 'start'); break;
      case 'new': S.draft = { id: uid() }; S.step = 0; go('wiz'); break;
      case 'mylist': go('mylist'); break;
      case 'wback': grab(); S.addingBook = false; if (S.step === 0) { S.draft = null; go('home'); } else { S.step--; go('wiz'); } break;
      case 'next': case 'skip': grab(); S.step++; go('wiz'); break;
      case 'book': S.draft.source = b.getAttribute('data-v'); S.addingBook = false; S.step++; go('wiz'); break;
      case 'showaddbook': S.addingBook = true; render(); break;
      case 'addbook': {
        var nb = (document.getElementById('newbook').value || '').trim(); if (!nb) break;
        var bl = db.books[S.child] || (db.books[S.child] = []);
        if (booksFor(S.child).indexOf(nb) < 0) bl.push(nb);
        save(); S.draft.source = nb; S.addingBook = false; S.step++; go('wiz'); break;
      }
      case 'key': {
        var f = b.getAttribute('data-f'), k = b.getAttribute('data-v'), cur = S.draft[f] || '';
        if (k === 'del') cur = cur.slice(0, -1); else if (cur.length < 4 && !(cur === '' && k === '0')) cur += k;
        S.draft[f] = cur; render(); break;
      }
      case 'skipnum': S.draft[b.getAttribute('data-f')] = ''; S.step++; go('wiz'); break;
      case 'delbook': db.books[b.getAttribute('data-c')].splice(+b.getAttribute('data-i'), 1); save(); render(); break;
      case 'reason': S.draft.reason = b.getAttribute('data-v'); S.step++; go('wiz'); break;
      case 'alone': S.draft.alone = b.getAttribute('data-v') === '1'; S.step++; go('wiz'); break;
      case 'when': grab(); finishNote(+b.getAttribute('data-v')); break;
      case 'takephoto': grab(); photoInput.value = ''; photoInput.click(); break;
      case 'resolve': S.note = findNote(id); S.rs = { retried: false }; go('rs1'); break;
      case 'rsright': go('rsRight'); break;
      case 'rspick': {
        var i = +b.getAttribute('data-i');
        S.rs.picks = (S.rs.picks || []).concat([i]);
        if (isRight(S.note, i)) go('rsRight');
        else if (S.rs.retried) recordTry('wrong'); else go('rsWrongOnce');
        break;
      }
      case 'qreason': { var qn = findNote(id); S.draft = { id: qn.id, quiz: qn, reason: qn.reason }; S.step = 0; go('wiz'); break; }
      case 'rswrong': if (S.rs.retried) recordTry('wrong'); else go('rsWrongOnce'); break;
      case 'rsretry': S.rs.retried = true; go('rs1'); break;
      case 'rsgiveup': recordTry('wrong'); break;
      case 'rssave': {
        var cmp = (document.getElementById('cmp') || {}).value || '', bb2 = document.getElementById('bb2');
        recordTry('right', cmp.trim(), bb2 ? bb2.value.trim() : '');
        break;
      }
      // 부모님
      case 'pinok': if ((document.getElementById('pin').value || '') === db.pin) go('parent'); else toast('비밀번호가 맞지 않아요.'); break;
      case 'toparent': go('parent'); break;
      case 'ptab': S.ptab = b.getAttribute('data-c'); go('parent'); break;
      case 'pfilter': S.pfilter = b.getAttribute('data-v'); go('parent'); break;
      case 'pcheck': { var n = findNote(id); n.parent.checked = !n.parent.checked; save(); render(); toast(n.parent.checked ? '확인 표시했어요.' : '확인을 취소했어요.'); break; }
      case 'pcopy': copyText(noteMd(findNote(id))); break;
      case 'preopen': { var n2 = findNote(id); n2.status = 'waiting'; n2.due = addDays(3); save(); render(); toast(nice(n2.due) + '에 다시 풀기로 잡았어요.'); break; }
      case 'pdel': if (confirm('이 노트를 지울까요? 되돌릴 수 없습니다.')) { db.notes = db.notes.filter(function (x) { return x.id !== id; }); delPhoto(id); save(); render(); } break;
      case 'psettings': go('psettings'); break;
      case 'setowner': db.owner = b.getAttribute('data-c') || null; if (db.owner) S.child = db.owner; save(); render(); break;
      case 'savenames': db.names = { first: document.getElementById('n1').value.trim() || '첫째', second: document.getElementById('n2').value.trim() || '둘째' }; save(); toast('이름을 저장했어요.'); render(); break;
      case 'savepin': { var p = document.getElementById('newpin').value; if (!p) { toast('비밀번호를 입력해 주세요.'); break; } db.pin = p; save(); toast('비밀번호를 저장했어요.'); render(); break; }
      case 'clearpin': db.pin = ''; save(); toast('비밀번호를 없앴어요.'); render(); break;
      case 'copyall': copyText(db.notes.map(noteMd).join('\n\n\n')); break;
      case 'backup': {
        var blob = new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' });
        var aEl = document.createElement('a'); aEl.href = URL.createObjectURL(blob); aEl.download = '오답노트_백업_' + today() + '.json';
        document.body.appendChild(aEl); aEl.click(); setTimeout(function () { URL.revokeObjectURL(aEl.href); aEl.remove(); }, 1000);
        break;
      }
      case 'restore': backupInput.value = ''; backupInput.click(); break;
    }
  });
  // 부모님 입력칸은 입력하는 대로 저장
  $app.addEventListener('change', function (e) {
    var el = e.target, f = el.getAttribute && el.getAttribute('data-pf'); if (!f) return;
    var n = findNote(el.getAttribute('data-id')); if (!n) return;
    n.parent[f] = el.value.trim(); save(); toast('저장했어요.');
  });
  // 1단계 입력값이 바뀌면 다음 버튼 상태 유지
  photoInput.addEventListener('change', function () {
    var f = photoInput.files && photoInput.files[0]; if (!f || !S.draft) return;
    shrink(f).then(function (data) { S.draft.photo = data; render(); }, function () { toast('사진을 못 읽었어. 다시 찍어 볼래?'); });
  });
  backupInput.addEventListener('change', function () {
    var f = backupInput.files && backupInput.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var d = JSON.parse(r.result); if (!d || !Array.isArray(d.notes)) throw 0;
        var have = {}; db.notes.forEach(function (n) { have[n.id] = true; });
        var add = d.notes.filter(function (n) { return n && n.id && !have[n.id]; });
        add.forEach(function (n) { n.hasPhoto = false; db.notes.push(n); });
        save(); toast('노트 ' + add.length + '개를 불러왔어요.'); render();
      } catch (e) { toast('백업 파일을 읽지 못했어요.'); }
    };
    r.readAsText(f);
  });

  // 부모님 문: 2초 꾹 누르기 (비밀번호가 있으면 비밀번호 화면)
  var holdT = null;
  function holdStart(e) {
    var b = e.target.closest && e.target.closest('#pdoor'); if (!b) return;
    e.preventDefault();
    var fill = b.querySelector('.fill'); fill.style.transition = 'width 2s linear'; fill.style.width = '100%';
    holdT = setTimeout(function () { holdT = null; go(db.pin ? 'parentPin' : 'parent'); }, 2000);
  }
  function holdEnd() {
    if (holdT) { clearTimeout(holdT); holdT = null; var f = document.querySelector('#pdoor .fill'); if (f) { f.style.transition = 'none'; f.style.width = '0'; } }
  }
  $app.addEventListener('pointerdown', holdStart);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) { $app.addEventListener(t, holdEnd); });
  $app.addEventListener('contextmenu', function (e) { if (e.target.closest && e.target.closest('#pdoor')) e.preventDefault(); });

  // 날짜가 바뀐 뒤 다시 열었을 때 첫 화면 새로 그리기
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { takeInbox(); if (S.view === 'home' || S.view === 'start') render(); } });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () {});
  }
  if (db.owner) S.child = db.owner;
  var qc = (location.search.match(/[?&]c=(first|second)/) || [])[1];
  if (qc) { S.child = qc; S.view = 'home'; S.pickAnyway = false; }
  $app.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.id === 'newbook') { e.preventDefault(); var b = document.querySelector('[data-act=addbook]'); if (b) b.click(); }
  });
  takeInbox();
  writeDue();
  render();
})();
