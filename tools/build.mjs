// Сборка учебника: source.html -> index.html (сайт), xiangqi-uchebnik.html (один файл),
// voice/list.json и заметки озвучки. Запуск: npm run build
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = p => path.join(root, p);
const CHROME = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'
].find(p => fs.existsSync(p));
if (!CHROME) throw new Error('Не найден Chrome: укажите путь в переменной CHROME');

const BANNER = '<noscript><div style="background:#e0a12b;color:#1e1712;padding:12px 16px;font:600 16px Inter,system-ui,sans-serif;text-align:center">Это режим предпросмотра: доски показаны как картинки, а ходить фигурами и играть нельзя. Откройте файл в браузере (Safari, Chrome, Яндекс), чтобы всё ожило.</div></noscript>';

// 1. Пререндер: доски и карточки видны даже там, где скрипты не работают
const browser = await puppeteer.launch({executablePath: CHROME, headless: true, args: ['--no-sandbox']});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.setViewport({width: 1300, height: 1000});
await page.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}]);
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) {} });
await page.goto('file://' + rel('source.html'), {waitUntil: 'load'});
await new Promise(r => setTimeout(r, 1500));
const voice = await page.evaluate(() => window.XQ_VOICE);
let html = '<!DOCTYPE html>\n' + await page.evaluate(() => document.documentElement.outerHTML);
await browser.close();
if (errors.length) throw new Error('Ошибки на странице: ' + errors.join('; '));
html = html.replace('<body>', '<body>\n' + BANNER);
fs.writeFileSync(rel('index.html'), html);

// 2. Один файл: шрифты внутрь
const fontsCss = fs.readFileSync(rel('fonts/fonts.css'), 'utf8').replace(/url\(([^)]+\.woff2)\)/g,
  (m, f) => 'url(data:font/woff2;base64,' + fs.readFileSync(rel('fonts/' + f)).toString('base64') + ')');
fs.writeFileSync(rel('xiangqi-uchebnik.html'), html.replace('<link rel="stylesheet" href="fonts/fonts.css">', '<style>' + fontsCss + '</style>'));

// 3. Финальные версии: со звуком (все MP3 внутри) и без звука (без плеера, ▶ и «?»)
const one = html.replace('<link rel="stylesheet" href="fonts/fonts.css">', '<style>' + fontsCss + '</style>');
const au = {};
for (const d of ['ru', 'zh']) for (const f of fs.readdirSync(rel('audio/' + d))) if (f.endsWith('.mp3'))
  au['audio/' + d + '/' + f] = 'data:audio/mpeg;base64,' + fs.readFileSync(rel('audio/' + d + '/' + f)).toString('base64');
fs.mkdirSync(rel('dist'), {recursive: true});
fs.writeFileSync(rel('dist/Сянци за один вечер — со звуком.html'), one.replace('</head>', '<script>window.XQ_AUDIO=' + JSON.stringify(au) + '</script>\n</head>'));
const mute = one
  .replace(/<div class="aud" id="aud"[\s\S]*?<\/div>\s*<\/div>\s*(<\/div>)/, '$1')
  .replace(/<button class="secplay"[\s\S]*?<\/button>/g, '')
  .replace(/<span class="say"[^>]*>([^<]*)<\/span>/g, '$1')
  .replace(/<span class="([^"]*?)\s*\bsay\b([^"]*)"([^>]*)>/g, (m, a, b, rest) => `<span class="${(a + b).trim()}"${rest.replace(/\s(tabindex|role|title)="[^"]*"/g, '')}>`)
  .replace('</head>', '<script>window.XQ_MUTE=1</script>\n<style>.aud,.secplay{display:none!important}h2:has(.secplay){padding-left:0}</style>\n</head>');
fs.writeFileSync(rel('dist/Сянци за один вечер — без звука.html'), mute);


// 3. Озвучка
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const stress = JSON.parse(fs.readFileSync(rel('tools/stress.json'), 'utf8'));
const LET = {A: 'а', B: 'бэ', C: 'цэ', D: 'дэ', E: 'е', F: 'эф', G: 'жэ', H: 'аш', I: 'и'};
const NUM = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять'];
function speak(t) {
  t = t.replace(/(^|[^A-Za-z])([A-I])(10|[1-9])(?![0-9])/g, (m, a, l, n) => a + LET[l] + '-' + NUM[+n]);
  t = t.replace(/(^|[\s(/–-])([A-I])(?=[\s)/–,.;:]|$)/g, (m, a, l) => a + LET[l]);
  t = t.replace(/\s*→\s*/g, ' на ').replace(/≈/g, 'примерно');
  for (const [w, s] of stress) t = t.replace(new RegExp('(^|[^А-Яа-яЁё])' + w + '(?![А-Яа-яЁё])', 'g'), '$1' + s);
  return t.replace(/\s+/g, ' ').trim();
}
const voicedPath = rel('voice/voiced.json');
const voiced = fs.existsSync(voicedPath) ? JSON.parse(fs.readFileSync(voicedPath, 'utf8')) : {};
const chunks = [];
for (const s of voice) for (const c of s.chunks) {
  const sp = speak(c.text), h = sha(c.text), file = 'audio/ru/' + c.id + '.mp3';
  const has = fs.existsSync(rel(file));
  if (has && !voiced[c.id]) voiced[c.id] = {sha256: h, voiced: new Date().toISOString().slice(0, 10)};
  const status = !has ? 'новый' : voiced[c.id].sha256 === h ? 'озвучен' : 'изменён';
  chunks.push({id: c.id, section: s.id, sectionTitle: s.title, file, status, chars: sp.length, sha256: h, text: c.text, speak: sp});
}
const zh = JSON.parse(fs.readFileSync(rel('tools/zh-words.json'), 'utf8')).map(w => ({...w, status: fs.existsSync(rel(w.file)) ? 'озвучен' : 'новый'}));
fs.writeFileSync(voicedPath, JSON.stringify(voiced, null, 1));
fs.writeFileSync(rel('voice/list.json'), JSON.stringify({schema: 1, chunks, zh}, null, 1));

const d = new Date(), p2 = n => String(n).padStart(2, '0');
const stamp = `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
const day = `${p2(d.getDate())}.${p2(d.getMonth() + 1)}`;
const props = tag => `---\ntags:\n  - ${tag}\nДата создания: ${stamp}\nДата актуальности: ${stamp}\nАктуальность: На проверке\nРазобрано: false\nАвтор: Анна\n---\n`;
const todo = chunks.filter(c => c.status !== 'озвучен'), credits = todo.reduce((a, c) => a + c.chars, 0);
const steps = `## Пошагово: от текста до звука на сайте

1. Откройте ElevenLabs, свой голос, модель **Eleven Multilingual v2** (для русского текста). Китайские слова — иначе, см. заметку «Китайские слова Сянци».
2. Скопируйте текст куска из блока ниже (ударения уже стоят), озвучьте, скачайте MP3.
3. Назовите файл ровно как в блоке «Файл» (кнопка копирования справа), расширение .mp3 ElevenLabs добавит сам, например \`xq-history-01\`.
4. Откройте https://github.com/orlanntik-dev/xiangqi/tree/main/audio/ru → **Add file → Upload files**, перетащите MP3, нажмите **Commit changes**.
5. Через 1–2 минуты сайт https://orlanntik-dev.github.io/xiangqi/ обновится: плеер сам возьмёт ваш голос вместо голоса браузера.
6. Китайские слова — так же, но в папку \`audio/zh\` (список в заметке «Китайские слова Сянци»).

Если текст в учебнике поменяется, сборка пометит кусок «изменён»: его нужно перезаписать под тем же именем.
`;
let md = props('Сянци') + `\n# Список озвучки Сянци\n\nК озвучке ${todo.length} кусков из ${chunks.length}, около ${credits} кредитов (1 кредит на знак).\n\n` + steps + '\n## Сейчас\n\n| Кусок | Раздел | Знаков | Статус |\n|---|---|---|---|\n' +
  chunks.map(c => `| ${c.id} | ${c.sectionTitle} | ${c.chars} | ${c.status} |`).join('\n') + '\n\n## Тексты\n';
let cur = '';
for (const c of chunks) {
  if (c.section !== cur) { cur = c.section; md += `\n### ${c.sectionTitle}\n`; }
  md += `\n**Файл** · ${c.status}\n\n\`\`\`\n${c.id}\n\`\`\`\n\n**Текст**\n\n\`\`\`\n${c.speak}\n\`\`\`\n`;
}
fs.writeFileSync(rel('voice/Список озвучки Сянци.md'), md);

const seen = {};
let zmd = props('Сянци') + `\n# Китайские слова Сянци\n\nДля значка «?» у китайских слов.\n\n## Как озвучивать\n\n1. Модель **Eleven Turbo v2.5** (или Flash v2.5), язык **Chinese**. Только у этих моделей выбор языка заставляет читать по-китайски; Multilingual v2 и v3 угадывают язык сами и короткие иероглифы читают по-японски («сёги» вместо «сянци»).\n2. В поле текста вставляйте колонку **«Текст для ElevenLabs»**, а не «Слово». Там упрощённые иероглифы, а там, где знак читается двояко или это ключ, стоит знак с тем же звучанием: 車 в сянци читается jū, поэтому вместо него 居 (jū); 將 → 匠 (jiàng); 士 → 是 (shì); 亻 → 人. Звук получается правильный, имя файла остаётся прежним.\n3. Сверяйтесь с колонкой «Пиньинь»: тон важнее русской записи.\n4. Строки с пометкой «тот же файл» пропускайте: звук уже записан под тем же именем выше.\n\nПапка: \`audio/zh\` в репозитории, имя файла из колонки «Файл».\n\n| № | Слово | Пиньинь | По-русски | Текст для ElevenLabs | Файл | Заметка | Статус |\n|---|---|---|---|---|---|---|---|\n` +
  zh.map((w, i) => { const f = path.basename(w.file), dup = seen[f]; if (!dup) seen[f] = i + 1;
    return `| ${i + 1} | ${w.word} | ${w.pinyin} | ${w.ru} | ${dup ? '—' : w.tts} | ${f} | ${[w.note, dup ? `тот же файл, что №${dup}` : ''].filter(Boolean).join('; ')} | ${w.status} |`; }).join('\n') + '\n';
fs.writeFileSync(rel('voice/Китайские слова Сянци.md'), zmd);
console.log(`Готово: index.html, xiangqi-uchebnik.html, ${chunks.length} кусков (${todo.length} к озвучке, ~${credits} кредитов), ${zh.length} китайских слов.`);
