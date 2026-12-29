/* ============================================================
   ME MEET — dashboard interactions
   Phase 1: theme, language (AR/EN + RTL/LTR), calendar, menus
   ============================================================ */
(function () {
  'use strict';

  var html = document.documentElement;

  /* ---------- Theme ---------- */
  var themeToggle = document.getElementById('themeToggle');
  var sunIcon = themeToggle ? themeToggle.querySelector('.ic-sun') : null;
  var moonIcon = themeToggle ? themeToggle.querySelector('.ic-moon') : null;

  function applyTheme(theme) {
    html.setAttribute('data-theme', theme);
    var dark = theme === 'dark';
    if (sunIcon && moonIcon) {
      sunIcon.style.display = dark ? 'none' : 'block';
      moonIcon.style.display = dark ? 'block' : 'none';
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0B0320' : '#190638');
    try { localStorage.setItem('memmet.theme', theme); } catch (e) {}
  }

  var savedTheme = null;
  try { savedTheme = localStorage.getItem('memmet.theme'); } catch (e) {}
  applyTheme(savedTheme || 'light');

  if (themeToggle) {
    themeToggle.addEventListener('click', function () {
      applyTheme(html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
  }

  /* ---------- Language ---------- */
  var EN = {
    'nav.label': 'Main menu',
    'nav.dashboard': 'Dashboard',
    'nav.instant': 'Instant meeting',
    'nav.calendar': 'My calendar',
    'nav.board': 'Whiteboard',
    'nav.recordings': 'Recordings',
    'nav.people': 'Participants',
    'nav.analytics': 'Analytics',
    'nav.adminLabel': 'Administration',
    'nav.admin': 'Admin',
    'nav.settings': 'Settings',
    'profile.name': 'Miss Menna',
    'profile.role': 'Platform owner · Super Admin',
    'status.online': 'Online',
    'search.ph': 'Search a meeting or a participant…',
    'menu.account': 'Profile',
    'menu.settings': 'Account settings',
    'menu.admin': 'Owner console',
    'menu.logout': 'Sign out',
    'demo.strong': 'Phase 1 build — interface only.',
    'demo.text': 'Every number, name and meeting here is demo data for review; there are no real accounts or live meetings yet.',
    'hero.eyebrow': 'ME MEET · Meetings & learning',
    'hero.title1': 'Your meetings and teaching',
    'hero.title2': 'in one place',
    'hero.word1': 'Meet',
    'hero.word2': 'Learn',
    'hero.word3': 'Collaborate',
    'hero.word4': 'Achieve',
    'hero.desc': 'One room for the class and the meeting: clean audio, a shared whiteboard, screen sharing and recording — calm and fast on laptop, tablet and phone.',
    'hero.cta1': 'Start a meeting',
    'hero.cta2': 'Schedule a meeting',
    'mock.live': 'Live',
    'mock.host': 'Miss Menna · Host',
    'mock.s1': 'Salma',
    'mock.s2': 'Youssef',
    'quick.title': 'Start here',
    'quick.sub': 'Five ways in, in one tap',
    'quick.all': 'All tools',
    'qa.1.t': 'Instant meeting',
    'qa.1.d': 'A room ready, no waiting',
    'qa.2.t': 'Schedule a meeting',
    'qa.2.d': 'Smart calendar and reminders',
    'qa.3.t': 'Share your screen',
    'qa.3.d': 'Whole screen or one window',
    'qa.4.t': 'Whiteboard',
    'qa.4.d': 'Draw and teach together',
    'qa.5.t': 'Join with a code',
    'qa.5.d': 'Enter by link or room number',
    'stats.title': 'My quick stats',
    'stats.1': 'Meetings today',
    'stats.2': 'Active participants',
    'stats.3': 'Collaboration hours',
    'stats.4': 'Saved recordings',
    'stats.delta': '+18% vs. last week',
    'meet.title': 'Upcoming meetings',
    'meet.sub': 'Today and tomorrow',
    'meet.all': 'View all',
    'meet.join': 'Join',
    'meet.today': 'Today',
    'meet.tomorrow': 'Tomorrow',
    'meet.p3': '3 participants',
    'meet.p4': '4 participants',
    'meet.p6': '6 participants',
    'meet.locked': 'Password protected',
    'meet.1': 'Maths class — Grade 9',
    'meet.2': 'Platform team meeting',
    'meet.3': 'Lesson: differentiation',
    'meet.4': 'Whiteboard workshop',
    't.am': 'AM',
    't.pm': 'PM',
    'cal.legend1': 'Class',
    'cal.legend2': 'Meeting',
    'cal.legend3': 'Recording',
    'feat.title': 'Platform features',
    'feat.note': 'Built in phases — each one documented after it is tested',
    'feat.1.t': 'AI noise reduction',
    'feat.1.d': 'On the host mic only, three levels, without touching student voices.',
    'feat.1.tag': 'Phase 6',
    'feat.2.t': 'Screen sharing',
    'feat.2.d': 'Full screen, a window or a tab, with system audio where supported.',
    'feat.2.tag': 'Phase 7',
    'feat.3.t': 'Shared whiteboard',
    'feat.3.d': 'Pen, shapes, text and ruler — everyone draws with you live.',
    'feat.3.tag': 'Phase 8',
    'feat.4.t': 'Lesson recording',
    'feat.4.d': 'High-quality local recording with protected access.',
    'feat.4.tag': 'Phase 9',
    'feat.5.t': 'Roles and permissions',
    'feat.5.d': 'Owner, admin, host, teacher, student and guest — with an audit log.',
    'feat.5.tag': 'Phase 11',
    'feat.6.t': 'Calendar and scheduling',
    'feat.6.d': 'Recurring meetings, invites, reminders and time zones.',
    'feat.6.tag': 'Phase 10',
    'foot.copy': '© 2026 ME MEET — All rights reserved',
    'foot.ds': 'Design system',
    'foot.privacy': 'Privacy',
    'foot.terms': 'Terms'
  };

  var AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  var EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var AR_DOW = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
  var EN_DOW = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  var i18nNodes = [];
  var placeholderNodes = [];

  function collect() {
    i18nNodes = [];
    placeholderNodes = [];
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      i18nNodes.push({ el: el, key: el.getAttribute('data-i18n'), ar: el.textContent });
    });
    document.querySelectorAll('[data-i18n-ph]').forEach(function (el) {
      placeholderNodes.push({ el: el, key: el.getAttribute('data-i18n-ph'), ar: el.getAttribute('placeholder') });
    });
  }

  var lang = 'ar';
  try { lang = localStorage.getItem('memmet.lang') || 'ar'; } catch (e) {}

  function applyLang(next) {
    lang = next === 'en' ? 'en' : 'ar';
    html.setAttribute('lang', lang);
    html.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    i18nNodes.forEach(function (n) {
      n.el.textContent = lang === 'en' ? (EN[n.key] || n.ar) : n.ar;
    });
    placeholderNodes.forEach(function (n) {
      n.el.setAttribute('placeholder', lang === 'en' ? (EN[n.key] || n.ar) : n.ar);
    });
    document.querySelectorAll('.seg button[data-lang]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-lang') === lang);
    });
    try { localStorage.setItem('memmet.lang', lang); } catch (e) {}
    renderCalendar();
  }

  collect();
  applyLang(lang);
  // renderCalendar() runs after its own definitions below

  document.querySelectorAll('.seg button[data-lang]').forEach(function (b) {
    b.addEventListener('click', function () { applyLang(b.getAttribute('data-lang')); });
  });

  /* ---------- Calendar ---------- */
  var grid = document.getElementById('calGrid');
  var title = document.getElementById('calTitle');
  var view = { y: 2026, m: 11 }; // December 2026

  var TODAY = { y: 2026, m: 11, d: 30 };

  // demo events: 'YYYY-M-D': type (1 class, 2 meeting, 3 recording)
  var EVENTS = {
    '2026-11-30': 2, '2026-11-31': 1, '2026-11-28': 1, '2026-11-22': 2,
    '2026-11-18': 1, '2026-11-15': 3, '2026-11-10': 2, '2026-11-8': 1,
    '2026-11-6': 1, '2026-11-3': 2, '2026-11-1': 3,
    '2026-10-27': 1, '2026-10-24': 2, '2026-10-20': 1,
    '2027-0-4': 2, '2027-0-11': 1, '2027-0-19': 3
  };

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function renderCalendar() {
    if (!grid || !title) return;
    var y = view.y, m = view.m;
    title.textContent = (lang === 'en' ? EN_MONTHS[m] : AR_MONTHS[m]) + ' ' + (lang === 'en' ? y : String(y));

    var first = new Date(y, m, 1);
    // week starts Saturday
    var offset = (first.getDay() + 1) % 7;
    var daysInMonth = new Date(y, m + 1, 0).getDate();
    var daysInPrev = new Date(y, m, 0).getDate();

    var cells = [];
    var dows = lang === 'en' ? EN_DOW : AR_DOW;
    dows.forEach(function (d) {
      cells.push('<div class="cal__dow">' + d + '</div>');
    });

    var total = Math.ceil((offset + daysInMonth) / 7) * 7;
    for (var i = 0; i < total; i++) {
      var dayNum, muted = false, cy = y, cm = m, cd;
      if (i < offset) {
        dayNum = daysInPrev - offset + i + 1;
        muted = true;
        cm = m - 1; cy = y;
        if (cm < 0) { cm = 11; cy = y - 1; }
        cd = dayNum;
      } else if (i >= offset + daysInMonth) {
        dayNum = i - offset - daysInMonth + 1;
        muted = true;
        cm = m + 1; cy = y;
        if (cm > 11) { cm = 0; cy = y + 1; }
        cd = dayNum;
      } else {
        dayNum = i - offset + 1;
        cd = dayNum;
      }
      var key = cy + '-' + cm + '-' + cd;
      var hasEvent = Object.prototype.hasOwnProperty.call(EVENTS, key) && !muted;
      var isToday = !muted && cy === TODAY.y && cm === TODAY.m && cd === TODAY.d;
      var cls = 'cal__day' + (muted ? ' is-muted' : '') + (hasEvent ? ' has-event' : '') + (isToday ? ' is-today' : '');
      cells.push('<div class="' + cls + '">' + dayNum + (hasEvent ? '<i class="cal__dot"></i>' : '') + '</div>');
    }
    grid.innerHTML = cells.join('');
  }

  renderCalendar();

  var prev = document.getElementById('calPrev');
  var next = document.getElementById('calNext');
  if (prev) prev.addEventListener('click', function () {
    view.m--; if (view.m < 0) { view.m = 11; view.y--; } renderCalendar();
  });
  if (next) next.addEventListener('click', function () {
    view.m++; if (view.m > 11) { view.m = 0; view.y++; } renderCalendar();
  });

  /* ---------- Mobile sidebar ---------- */
  var sidebar = document.getElementById('sidebar');
  var scrim = document.getElementById('scrim');
  var menuToggle = document.getElementById('menuToggle');

  function closeSidebar() {
    if (sidebar) sidebar.classList.remove('is-open');
    if (scrim) scrim.classList.remove('is-on');
  }
  if (menuToggle) menuToggle.addEventListener('click', function () {
    var open = sidebar.classList.toggle('is-open');
    if (scrim) scrim.classList.toggle('is-on', open);
  });
  if (scrim) scrim.addEventListener('click', closeSidebar);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeSidebar(); closeMenu(); }
  });

  /* ---------- Account menu ---------- */
  var accountBtn = document.getElementById('accountBtn');
  var accountMenu = document.getElementById('accountMenu');
  function closeMenu() {
    if (accountMenu) accountMenu.classList.remove('is-open');
    if (accountBtn) accountBtn.setAttribute('aria-expanded', 'false');
  }
  if (accountBtn && accountMenu) {
    accountBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = accountMenu.classList.toggle('is-open');
      accountBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('click', function (e) {
      if (!accountMenu.contains(e.target) && !accountBtn.contains(e.target)) closeMenu();
    });
  }

  /* ---------- Nav active state ---------- */
  document.querySelectorAll('.nav__item').forEach(function (item) {
    item.addEventListener('click', function (e) {
      e.preventDefault();
      document.querySelectorAll('.nav__item').forEach(function (i) { i.classList.remove('is-active'); });
      item.classList.add('is-active');
      closeSidebar();
    });
  });

  /* ---------- Search shortcut ---------- */
  var search = document.getElementById('globalSearch');
  document.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (search) search.focus();
    }
  });
})();
