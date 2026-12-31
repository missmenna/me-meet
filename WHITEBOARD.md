# تركيب السبورة التعاونية في ME MEET

الوحدة جاهزة ومتجرّبة ومستقلة تمامًا عن التطبيق — مفيش أي اعتماديات ولا build step.
المستودع: https://github.com/missmenna/me-meet-whiteboard · الرخصة MIT · ملك ميس منة.

## ١) الملفات

انسخي ملفين بس من المستودع إلى مجلد الـvendor في me-meet:

```
me-meet/vendor/meet-whiteboard/meet-whiteboard.js
me-meet/vendor/meet-whiteboard/meet-whiteboard.css
```

`index.html` و`peerjs.min.js` في المستودع بتاعين صفحة التجربة بس — مش محتاجينهم في me-meet.

## ٢) مكان السبورة في شاشة الاجتماع

```html
<link rel="stylesheet" href="vendor/meet-whiteboard/meet-whiteboard.css" />
<section id="whiteboardPane" class="meeting-pane" hidden>
  <div id="whiteboard"></div>
</section>
<script src="vendor/meet-whiteboard/meet-whiteboard.js"></script>
```

`.meeting-pane` لازم يكون ليه ارتفاع فعلي (مثال: `height: 100%` أو `flex: 1`)،
لأن السبورة بتاخد ارتفاع الحاوية. لو الحاوية بارتفاع صفر، مش هيبان حاجة.

## ٣) التشغيل داخل الاجتماع

```js
let whiteboard = null;

function openWhiteboard() {
  if (whiteboard) { whiteboard.destroy(); whiteboard = null; }
  whiteboard = MeetWhiteboard.create({
    container: '#whiteboard',
    room: meetingId,                    // غرفة الاجتماع = غرفة السبورة
    user: {
      id: currentUser.id,
      name: currentUser.displayName,
      color: currentUser.color || '#A64DFF'
    },
    readOnly: currentUser.role === 'student',   // الطلاب يتفرجوا بس
    persist: true,
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    transport: MeetWhiteboard.transports.bridge({
      send:      (msg) => meeting.broadcast('whiteboard', msg),
      subscribe: (cb)  => meeting.on('whiteboard', cb)
    })
  });
}
```

`meeting.broadcast(channel, msg)` و`meeting.on(channel, cb)` هما الدالتين اللي عندك في محرك
الاجتماع: أي رسالة JSON توصل لكل المشاركين في نفس الغرفة. مفيش أي وسيط خارجي ومفيش تكلفة.

لو محرك الاجتماع بيستخدم `RTCDataChannel` مباشرة:

```js
const transport = MeetWhiteboard.transports.bridge({
  send: (msg) => {
    const raw = JSON.stringify(msg);
    Object.values(peerChannels).forEach(ch => { if (ch.readyState === 'open') ch.send(raw); });
  },
  subscribe: (cb) => {
    const handler = (ev) => { try { cb(JSON.parse(ev.data)); } catch (e) {} };
    Object.values(peerChannels).forEach(ch => ch.addEventListener('message', handler));
    return () => Object.values(peerChannels).forEach(ch => ch.removeEventListener('message', handler));
  }
});
```

## ٤) أزرار الواجهة

- زر «السبورة» في شريط الاجتماع → `openWhiteboard()`.
- إغلاق السبورة → `whiteboard.destroy()` (بيحفظ تلقائيًا قبل ما يقفل).
- «السماح للطلاب بالكتابة» → `whiteboard.setReadOnly(false)`.
- تغيير المظهر مع التطبيق → `whiteboard.setTheme('dark'|'light')`.
- حفظ نسخة عند المدرس → `whiteboard.exportPNG()` أو `whiteboard.toJSON()`.

## ٥) الحفظ

- تلقائي في `localStorage` بمفتاح `memmet.wb.<room>` بعد ٥٠٠ms من آخر تعديل.
- للربط بقاعدة البيانات بعدين: `wb.toJSON()` بيرجّع `{ objects: [...] }`، و`wb.loadJSON(data, true)` بيرجّعها.
- الملفات المصدّرة بنفس الصيغة، فتقدر تخزّن السبورة كـJSON في صف الاجتماع.

## ٦) الحالة والتزامن

- `wb.stats()` بيرجّع عدد العناصر وعدد المشاركين والحالة.
- `wb.on('status', fn)` للتوصيل، `wb.on('change', fn)` لأي تعديل، `wb.on('saved', fn)` للحفظ.
- اللي داخل جديد بياخد نسخة كاملة من أقدم مشارك في الغرفة تلقائيًا.
- الحضور بيتمسح بعد ١٦ ثانية من غير نبضة.

## ٧) اللي اتجرّب فعليًا (٣٠ ديسمبر ٢٠٢٦)

- متصفحين منفصلين تمامًا على نفس الغرفة: الرسم والمسح والتراجع والحضور والمؤشرات كلهم اتزامنوا.
- تابين على نفس الجهاز، ودخول متأخر بعد ما السبورة فيها محتوى (استلم النسخة كاملة).
- لمس على محاكاة موبايل ٣٩٠×٨٤٤ (رسم فعلي بأحداث لمس).
- إعادة تحميل الصفحة رجّعت السبورة من الحفظ التلقائي.
- صفر أخطاء كونسول.

## ٨) تنازلات معروفة

1. الممحاة بتحذف العنصر كامل، مش ممحاة بكسل.
2. مفيش ضغط بالقلم ولا تدوير للأشكال.
3. تحرير النص في صندوق فوق الكانفس.
4. لسه ماتجربتش على تابلت A6/A07 حقيقية ولا سفاري — الاختبار كان على Chrome بمحاكاة لمس.
5. قناة `peerjs` في صفحة التجربة للعرض بس — في me-meet استخدمي `bridge`.
