'use strict';
const api = window.canivete;
const $ = (x) => document.getElementById(x);
let st = null;

function fill(select, langs, withAuto) {
  select.replaceChildren();
  for (const [code, name] of Object.entries(langs)) {
    if (code === 'auto' && !withAuto) continue;
    const o = document.createElement('option');
    o.value = code;
    o.textContent = name;
    select.appendChild(o);
  }
}

function render() {
  if (!st) return;
  if (!$('to').options.length) {
    fill($('to'), st.langs, false);
    fill($('from'), st.langs, true);
  }
  $('to').value = st.settings.to;
  $('from').value = st.settings.from;
  for (const r of document.querySelectorAll('input[name=style]')) r.checked = r.value === st.settings.style;
  $('autoCopy').checked = st.settings.autoCopy;
  $('shortcut').checked = st.settings.shortcut;
  $('keys').textContent = st.shortcutLabel;
  $('shortcutWarn').hidden = !(st.settings.shortcut && st.shortcutOk === false);
}

async function update(patch) {
  st = await api.invoke('translate:update', patch);
  render();
}

$('to').onchange = () => update({ to: $('to').value });
$('from').onchange = () => update({ from: $('from').value });
for (const r of document.querySelectorAll('input[name=style]')) r.onchange = () => update({ style: r.value });
$('autoCopy').onchange = () => update({ autoCopy: $('autoCopy').checked });
$('shortcut').onchange = () => update({ shortcut: $('shortcut').checked });
$('done').onclick = () => api.invoke('translate:close-settings');

api.invoke('app:version').then((v) => ($('version').textContent = `Canivete Suíço v${v}`));
api.invoke('translate:get-settings').then((s) => {
  st = s;
  render();
});
