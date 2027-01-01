/* ME MEET — جلسات محلية آمنة (بدون سيرفر وبدون أي خدمة مدفوعة)
   كلمة السر بتتخزن كـ hash بـ PBKDF2-SHA256 + salt عشوائي، مش نص عادي.
   الجلسة بتتحفظ في localStorage وبترجع لوحدها عند إعادة الفتح. */
(function (global) {
  'use strict';
  var USERS = 'mm.users';
  var SESSION = 'mm.session';
  var ITER = 120000;

  function read(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function b64(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))); }
  function unb64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function norm(email) { return String(email || '').trim().toLowerCase(); }

  function derive(password, saltB64) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']).then(function (key) {
      return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(saltB64), iterations: ITER, hash: 'SHA-256' }, key, 256);
    }).then(b64);
  }
  function newSalt() { var a = new Uint8Array(16); crypto.getRandomValues(a); return b64(a); }
  function token() { var a = new Uint8Array(24); crypto.getRandomValues(a); return b64(a); }

  var Auth = {
    supported: !!(global.crypto && crypto.subtle && global.TextEncoder),

    users: function () { return read(USERS, {}); },

    signup: function (opts) {
      var self = this;
      var name = String((opts && opts.name) || '').trim();
      var email = norm(opts && opts.email);
      var password = String((opts && opts.password) || '');
      if (!self.supported) return Promise.reject(new Error('المتصفح ده مش بيدعم التشفير — افتحي المنصة في كروم أو سفاري'));
      if (name.length < 2) return Promise.reject(new Error('اكتبي اسمك'));
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Promise.reject(new Error('الإيميل مش صحيح'));
      if (password.length < 8) return Promise.reject(new Error('كلمة السر لازم ٨ حروف على الأقل'));
      var users = self.users();
      if (users[email]) return Promise.reject(new Error('فيه حساب بالإيميل ده — سجّلي الدخول'));
      var salt = newSalt();
      return derive(password, salt).then(function (hash) {
        users[email] = { name: name, email: email, salt: salt, hash: hash, createdAt: Date.now() };
        write(USERS, users);
        return self._start(email);
      });
    },

    login: function (opts) {
      var self = this;
      var email = norm(opts && opts.email);
      var password = String((opts && opts.password) || '');
      var users = self.users();
      var u = users[email];
      if (!u) return Promise.reject(new Error('مفيش حساب بالإيميل ده على الجهاز — اعملي حساب جديد'));
      return derive(password, u.salt).then(function (hash) {
        if (hash !== u.hash) throw new Error('كلمة السر مش صح');
        return self._start(email);
      });
    },

    _start: function (email) {
      var users = this.users();
      var u = users[email];
      if (!u) return null;
      var s = { email: email, name: u.name, token: token(), at: Date.now() };
      write(SESSION, s);
      return s;
    },

    current: function () {
      var s = read(SESSION, null);
      if (!s || !s.email) return null;
      var u = this.users()[s.email];
      if (!u) return null;
      return { email: s.email, name: u.name, at: s.at };
    },

    logout: function () { try { localStorage.removeItem(SESSION); } catch (e) {} },

    require: function (redirect) {
      var s = this.current();
      if (!s) { location.replace(redirect || 'login.html'); return null; }
      return s;
    }
  };

  global.MMAuth = Auth;
})(window);
