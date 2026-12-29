/* Real HTTP + UI smoke test. Start the API with an isolated YUAN_ONTOLOGY_WORKSPACE_DIR first. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const base = process.env.EVT_TEST_URL;
if (!base || process.env.EVT_ALLOW_TEST_WRITES !== '1') throw Error('Set EVT_TEST_URL and EVT_ALLOW_TEST_WRITES=1; use an isolated test workspace.');
const output = path.resolve(process.env.EVT_TEST_OUTPUT || 'target/event-browser');
fs.mkdirSync(output, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'xiyuan-evt-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let ws, session, sequence = 0;
const pending = new Map(), errors = [], checks = [];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function send(method, params = {}, sid = session) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout: ' + method)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params, ...(sid ? { sessionId: sid } : {}) }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function wait(expression) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) { if (await evaluate(expression)) return; await pause(100); }
  throw Error('Condition did not become true: ' + expression);
}
async function button(text, root = 'document') {
  await evaluate(`(() => { const el = [...${root}.querySelectorAll('button,[role="tab"]')].find(e => e.textContent.trim() === ${JSON.stringify(text)}); if (!el || el.disabled) throw Error('Missing or disabled button: ' + ${JSON.stringify(text)}); el.click(); })()`);
  await pause(120);
}
async function fillLabel(label, value) {
  const select = await evaluate(`(() => { const matches = e => e.textContent.trim().startsWith(${JSON.stringify(label)}); const dialog = [...document.querySelectorAll('.el-dialog')].find(e => e.getClientRects().length); const label = (dialog && [...dialog.querySelectorAll('label')].find(matches)) || [...document.querySelectorAll('.ev-page label')].find(matches); if (label?.querySelector('.el-select')) { label.querySelector('.el-select__wrapper').click(); return true; } const el = label?.querySelector('input,textarea'); if (!el) throw Error('Missing label: ' + ${JSON.stringify(label)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return false; })()`);
  if (select) await option(value);
  await pause(80);
}
async function option(text) {
  await wait("[...document.querySelectorAll('[role=option]')].some(e => e.getClientRects().length)");
  await evaluate(`(() => { const el = [...document.querySelectorAll('[role=option]')].find(e => e.getClientRects().length && e.textContent.includes(${JSON.stringify(text)})); if (!el) throw Error('Missing option: ' + ${JSON.stringify(text)}); el.click(); })()`);
  await pause(80);
}
async function capture(name) {
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(shot.data, 'base64'));
}
async function navigate(route, selector = '.ev-page') { await evaluate('window.__evtPreviousDocument = true'); await send('Page.navigate', { url: base + route }); await wait(`!window.__evtPreviousDocument && !!document.querySelector(${JSON.stringify(selector)}) && document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-busy') !== 'true'`); }
async function reload() { await evaluate('window.__evtPreviousDocument = true'); await send('Page.reload'); await wait("!window.__evtPreviousDocument && !!document.querySelector('.ev-page') && document.querySelector('.ev-page').getAttribute('aria-busy') !== 'true'"); }
async function idle() { await wait("!!document.querySelector('.ev-page') && document.querySelector('.ev-page').getAttribute('aria-busy') !== 'true'"); }
async function check(name, action) { await action(); checks.push({ name, status: 'PASS' }); console.log('PASS ' + name); }
async function api(route, method = 'GET', body, headers = {}) {
  const response = await fetch(base + '/api/v1/event-model' + route, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const value = await response.json(); assert.ok(response.ok, JSON.stringify(value)); return value.data;
}

(async () => {
  try {
    const endpoint = await new Promise((resolve, reject) => {
      let log = ''; const timer = setTimeout(() => reject(Error('Chrome did not start')), 15000);
      chrome.stderr.on('data', data => { log += data; const found = log.match(/DevTools listening on (ws:\/\/\S+)/); if (found) { clearTimeout(timer); resolve(found[1]); } });
      chrome.on('error', reject);
    });
    ws = new WebSocket(endpoint);
    await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject); });
    ws.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.id) { const item = pending.get(message.id); if (item) { clearTimeout(item.timer); pending.delete(message.id); message.error ? item.reject(Error(message.error.message)) : item.resolve(message.result); } }
      if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    });
    const target = await send('Target.createTarget', { url: 'about:blank' }, null);
    const attached = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true }, null); session = attached.sessionId;
    await send('Page.enable'); await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1050, deviceScaleFactor: 1, mobile: false });
    await check('业务链路页面和五步说明', async () => { await navigate('/event-modeling'); assert.equal(await evaluate("document.querySelectorAll('.ev-steps button').length"), 5); await capture('flow'); });
    const suffix = Date.now(); let resource;
    await check('界面创建、编辑、保存事件定义', async () => {
      await button('事件定义', "document.querySelector('.ev-tabs')"); await button('＋ 新建'); await wait("!!document.querySelector('.el-dialog')");
      await fillLabel('业务名称', '浏览器恢复事件'); await button('创建草稿'); await idle();
      await fillLabel('定义代码', 'BROWSER_RECOVERY_' + suffix); await fillLabel('主体对象', 'OBJ-SERVICE-INSTANCE'); await fillLabel('责任人', '运维团队'); await fillLabel('业务含义', '浏览器联调事件'); await fillLabel('逻辑来源', '合成监控来源');
      await button('保存草稿'); await idle();
      const values = await api('/resources'); resource = values.items.find(item => item.payload.code === 'BROWSER_RECOVERY_' + suffix); assert.ok(resource);
      await capture('event-definition');
    });
    await check('取消离开保留草稿和当前页签', async () => {
      await fillLabel('业务名称', '浏览器未保存内容');
      await button('状态机', "document.querySelector('.ev-tabs')");
      await wait("!!document.querySelector('.el-message-box')"); await button('继续编辑');
      assert.equal(await evaluate("document.querySelector('.ev-tabs .is-active').textContent.trim()"), '事件定义');
      assert.equal(await evaluate("[...document.querySelectorAll('.ev-page label')].find(e => e.textContent.trim().startsWith('业务名称')).querySelector('input').value"), '浏览器未保存内容');
      await fillLabel('业务名称', '浏览器恢复事件');
    });
    await check('业务案例、签认与固定发布', async () => {
      await button('业务案例与签认'); await button('＋ 新增案例'); await button('＋ 新增案例');
      await evaluate("document.querySelectorAll('.ev-case')[1].querySelector('.el-select__wrapper').click()");
      await option('拒绝案例');
      await evaluate(`(() => { const rows = [...document.querySelectorAll('.ev-case')]; rows.forEach((row, i) => { row.querySelectorAll('textarea').forEach((el,j) => { el.value = j ? (i ? '拒绝' : '允许') : '合成输入'; el.dispatchEvent(new Event('input', { bubbles: true })); }); }); })()`);
      await button('保存草稿'); await idle(); await button('签认当前定义与案例'); await idle(); await button('发布'); await idle();
      await wait("!!document.querySelector('.ev-version')"); const value = await api('/resources/' + resource.resourceKey); assert.equal(value.publications.length, 1);
      await capture('publication');
    });
    await check('状态机枚举选择、状态图与转换配置', async () => {
      await button('状态机', "document.querySelector('.ev-tabs')"); await button('＋ 新建'); await fillLabel('业务名称', '浏览器实例状态'); await button('创建草稿'); await idle();
      await fillLabel('主体对象', 'OBJ-SERVICE-INSTANCE'); await fillLabel('状态属性', 'ATTR-INSTANCE-STATUS'); await button('＋ 新增转换');
      assert.equal(await evaluate("document.querySelectorAll('.ev-state-option').length"), 3); assert.equal(await evaluate("document.querySelectorAll('.ev-graph-transition').length"), 1);
      await fillLabel('转换名称', '合成降级'); await fillLabel('触发代码', 'DEGRADE'); await button('保存草稿'); await idle(); await capture('state-machine');
    });
    await check('浏览器刷新恢复后端定义', async () => { await reload(); await button('事件定义', "document.querySelector('.ev-tabs')"); await idle(); assert.ok(await evaluate("document.querySelector('.ev-editor').textContent.includes('浏览器恢复事件')")); });
    await check('告警确认、登记恢复、显式应用及关闭', async () => {
      await navigate('/fact-events'); await button('创建独立沙盘'); await idle();
      await button('关闭告警'); await idle(); assert.ok(await evaluate("document.querySelector('[role=status]').textContent.includes('未提交')"));
      await button('确认告警'); await idle(); assert.ok(await evaluate("document.querySelector('.ev-state-cards').textContent.includes('已确认')"));
      await button('登记恢复事件'); await idle(); assert.ok(await evaluate("document.querySelector('.ev-state-cards').textContent.includes('异常持续')"));
      await button('申请应用'); await idle(); await button('关闭告警'); await idle(); assert.ok(await evaluate("document.querySelector('.ev-state-cards').textContent.includes('已关闭')")); await capture('sandbox-alert');
    });
    await check('沙盘刷新和只读预演无额外时间线', async () => {
      const id = await evaluate("localStorage.getItem('xiyuan-event-sandbox')"); const before = await api('/sandboxes/' + id);
      await button('只读预演关闭'); await idle(); const after = await api('/sandboxes/' + id); assert.deepEqual(after.timeline, before.timeline); assert.equal(after.revision, before.revision);
      await reload(); assert.ok(await evaluate("document.querySelector('.ev-state-cards').textContent.includes('已关闭')"));
    });
    await check('页头、主题色和留白与术语页一致', async () => {
      await navigate('/terminology', '.terminology-page');
      const reference = await evaluate("({title: getComputedStyle(document.querySelector('.ctff-page-heading h1')).fontSize, brand: getComputedStyle(document.querySelector('.ctff-app-shell')).getPropertyValue('--el-color-primary').trim()})");
      await capture('terminology-reference');
      await navigate('/event-modeling');
      const current = await evaluate("({title: getComputedStyle(document.querySelector('.ctff-page-heading h1')).fontSize, brand: getComputedStyle(document.querySelector('.ctff-app-shell')).getPropertyValue('--el-color-primary').trim()})");
      assert.deepEqual(current, reference);
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.ev-page')).padding"), '0px');
    });
    await check('建模、状态图和运行卡片跟随暗色主题', async () => {
      await evaluate("document.querySelector('[aria-label=\"切换暗色主题\"]').click()");
      await wait("document.documentElement.dataset.ctffTheme === 'dark'");
      assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.ev-card')).backgroundColor"), 'rgb(255, 255, 255)'); await capture('flow-dark');
      await button('状态机', "document.querySelector('.ev-tabs')"); await idle();
      const contrast = await evaluate("(() => { const probe = document.createElement('span'); probe.style.color = 'var(--el-text-color-regular)'; document.querySelector('.ev-page').append(probe); const expected = getComputedStyle(probe).color; probe.remove(); return { expected, actual: getComputedStyle(document.querySelector('.ev-catalog .el-select__placeholder')).color }; })()");
      assert.equal(contrast.actual, contrast.expected);
      assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.ev-state-graph rect')).fill"), 'rgb(255, 255, 255)'); await capture('state-machine-dark');
      await navigate('/fact-events'); assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.ev-state-cards article')).backgroundColor"), 'rgb(255, 255, 255)'); await capture('sandbox-dark');
      await evaluate("document.querySelector('[aria-label=\"切换亮色主题\"]').click()"); await wait("document.documentElement.dataset.ctffTheme === 'light'");
    });
    await check('窄屏工作区布局与脚本无异常', async () => {
      await navigate('/event-modeling'); await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await pause(200);
      assert.ok(await evaluate("document.querySelector('.ev-page').getBoundingClientRect().width <= 390")); await capture('mobile'); assert.deepEqual(errors, []);
    });
    fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify({ status: 'PASS', checks, errors }, null, 2));
  } catch (error) {
    checks.push({ status: 'FAIL', error: error.message });
    if (session) { try { await capture('failure'); } catch { /* Preserve the original failure. */ } }
    fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify({ status: 'FAIL', checks, errors }, null, 2));
    console.error(error); process.exitCode = 1;
  } finally {
    if (ws?.readyState === WebSocket.OPEN) { try { await send('Browser.close', {}, null); } catch { /* Browser closes its connection. */ } ws.close(); }
    chrome.kill();
    // Only the exact temporary profile created above is eligible for removal.
    if (path.dirname(profile) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith('xiyuan-evt-')) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still be releasing files. */ } }
  }
})();
