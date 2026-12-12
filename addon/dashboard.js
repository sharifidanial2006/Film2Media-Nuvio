export function renderDashboardHtml(origin, lanOrigins = []) {
  const addonUrl = `${origin}/manifest.json`;
  const pluginUrl = `${origin}/plugin/manifest.json`;
  const stremioDeepLink = `stremio://${addonUrl.replace(/^https?:\/\//i, '')}`;
  const lanListHtml = lanOrigins
    .map(
      (ip) => `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-white/[0.03] border border-white/10">
        <div class="text-xs text-slate-300 font-mono dir-ltr text-left break-all">http://${ip}/manifest.json</div>
        <button onclick="copyText('http://${ip}/manifest.json', this)" class="px-3 py-1.5 rounded-lg bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 text-xs font-semibold shrink-0">کپی لینک شبکه محلی</button>
      </div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Film2Media • Nuvio Add-on & Plugin</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css" rel="stylesheet" />
  <style>
    body { font-family: 'Vazirmatn', system-ui, sans-serif; background: #07090f; color: #f8fafc; }
    .dir-ltr { direction: ltr; }
  </style>
</head>
<body class="min-h-screen py-8 px-4">
  <div class="max-w-3xl mx-auto space-y-6">
    <div class="rounded-3xl p-6 bg-white/[0.04] border border-white/10 shadow-2xl space-y-3">
      <div class="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 class="text-xl font-bold text-white">افزونه Film2Media برای Nuvio</h1>
          <p class="text-xs text-slate-400 mt-1">لینک‌های مستقیم دوبله فارسی، زیرنویس چسبیده و نسخه اصلی از سایت myf2ms.top</p>
        </div>
        <span class="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">فعال</span>
      </div>

      <div class="grid gap-4 pt-2">
        <div class="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-sm font-bold text-sky-300">۱. لینک Add-on (بخش Addons در Nuvio و Stremio)</span>
            <a href="${stremioDeepLink}" class="text-xs text-sky-400 hover:underline">نصب مستقیم</a>
          </div>
          <div class="flex flex-col sm:flex-row gap-2">
            <input id="addon-url" readonly value="${addonUrl}" class="dir-ltr w-full px-3 py-2 rounded-xl bg-white/[0.05] border border-white/10 text-xs font-mono text-slate-200" />
            <button onclick="copyText(document.getElementById('addon-url').value, this)" class="px-4 py-2 rounded-xl bg-sky-500 text-slate-950 font-bold text-xs shrink-0">کپی لینک</button>
          </div>
        </div>

        <div class="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-2">
          <span class="text-sm font-bold text-violet-300 block">۲. لینک Plugin بومی (بخش Plugins / Providers در Nuvio)</span>
          <div class="flex flex-col sm:flex-row gap-2">
            <input id="plugin-url" readonly value="${pluginUrl}" class="dir-ltr w-full px-3 py-2 rounded-xl bg-white/[0.05] border border-white/10 text-xs font-mono text-slate-200" />
            <button onclick="copyText(document.getElementById('plugin-url').value, this)" class="px-4 py-2 rounded-xl bg-violet-500 text-white font-bold text-xs shrink-0">کپی لینک</button>
          </div>
        </div>

        ${lanListHtml ? `<div class="space-y-2"><span class="text-xs font-semibold text-slate-300 block">لینک شبکه محلی (برای موبایل یا Android TV روی همین وای‌فای):</span>${lanListHtml}</div>` : ''}
      </div>

      <div class="p-3 rounded-xl bg-amber-500/10 border border-amber-400/20 text-xs text-amber-200 leading-relaxed">
        نکته پخش: سرورهای دانلود Film2Media با آی‌پی ایران بدون فیلترشکن سریع‌تر باز می‌شوند (و ممکن است با VPN خطای 503 بدهند).
      </div>
    </div>

    <div class="rounded-3xl p-6 bg-white/[0.04] border border-white/10 space-y-4">
      <h2 class="text-base font-bold text-white">تست زنده استخراج لینک</h2>
      <div class="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <select id="t-type" class="px-3 py-2 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white">
          <option value="movie">فیلم (Movie)</option>
          <option value="series">سریال (Series)</option>
        </select>
        <input id="t-id" value="tt0816692" placeholder="IMDb (tt0816692) یا tmdb:157336" class="dir-ltr sm:col-span-2 px-3 py-2 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white font-mono" />
        <button onclick="runTest()" class="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs">تست دریافت لینک</button>
      </div>
      <div id="t-se" class="grid grid-cols-2 gap-2 hidden">
        <input id="t-season" type="number" value="1" min="1" placeholder="فصل" class="px-3 py-2 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white" />
        <input id="t-episode" type="number" value="1" min="1" placeholder="قسمت" class="px-3 py-2 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white" />
      </div>
      <pre id="t-out" class="dir-ltr text-left text-[11px] font-mono bg-black/50 border border-white/10 rounded-2xl p-4 overflow-x-auto text-slate-300 max-h-96 hidden"></pre>
    </div>
  </div>

  <script>
    const typeEl = document.getElementById('t-type');
    const seEl = document.getElementById('t-se');
    typeEl.addEventListener('change', () => {
      seEl.classList.toggle('hidden', typeEl.value !== 'series');
      if (typeEl.value === 'series' && document.getElementById('t-id').value === 'tt0816692') {
        document.getElementById('t-id').value = 'tt0182576';
      } else if (typeEl.value === 'movie' && document.getElementById('t-id').value === 'tt0182576') {
        document.getElementById('t-id').value = 'tt0816692';
      }
    });

    function copyText(text, btn) {
      navigator.clipboard?.writeText(text).then(() => {
        const prev = btn.textContent;
        btn.textContent = 'کپی شد!';
        setTimeout(() => (btn.textContent = prev), 1500);
      });
    }

    async function runTest() {
      const type = typeEl.value;
      const rawId = document.getElementById('t-id').value.trim();
      const s = document.getElementById('t-season').value || '1';
      const e = document.getElementById('t-episode').value || '1';
      const fullId = type === 'series' && !rawId.includes(':') ? rawId + ':' + s + ':' + e : rawId;
      const out = document.getElementById('t-out');
      out.classList.remove('hidden');
      out.textContent = 'در حال جستجو و استخراج لینک از Film2Media...';
      try {
        const res = await fetch('/stream/' + type + '/' + encodeURIComponent(fullId) + '.json');
        const data = await res.json();
        out.textContent = JSON.stringify(data, null, 2);
      } catch (err) {
        out.textContent = 'Error: ' + err.message;
      }
    }
  </script>
</body>
</html>`;
}
