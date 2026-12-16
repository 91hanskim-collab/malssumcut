const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('analytics.js', 'utf8');
function setup(stored = null, hostname = '91hanskim-collab.github.io') {
  const nodes = Object.fromEntries(['analytics-consent','analytics-settings','analytics-yes','analytics-no'].map(id =>
    [id, {hidden:true, handlers:{}, addEventListener(type, fn){this.handlers[type]=fn}}]));
  const scripts = [];
  const window = {};
  const location = {hostname, pathname:'/malssumcut/', origin:'https://' + hostname, reload(){this.reloaded=true}};
  const localStorage = {getItem(){return stored}, setItem(_, value){stored=value}};
  const document = {readyState:'complete', referrer:'https://example.org/private?q=secret',
    getElementById(id){return nodes[id]}, createElement(){return {}}, head:{appendChild(script){scripts.push(script)}}};
  vm.runInNewContext(source, {window, location, document, localStorage, URL, Date});
  return {nodes, scripts, window, location, preference:()=>stored};
}
test('consent is required before loading Google tag or sending events', () => {
  const s=setup();
  assert.equal(s.nodes['analytics-consent'].hidden,false);
  s.window.MalssumMetrics.track('analysis_started');
  assert.equal(s.scripts.length,0);
  s.nodes['analytics-no'].handlers.click();
  assert.equal(s.preference(),'no');
  assert.equal(s.scripts.length,0);
  s.nodes['analytics-settings'].handlers.click();
  s.nodes['analytics-yes'].handlers.click();
  assert.equal(s.scripts.length,1);
  const before=s.window.dataLayer.length;
  s.window.MalssumMetrics.track('private transcript');
  s.window.MalssumMetrics.track('analysis_started');
  assert.equal(s.window.dataLayer.length,before+1);
  assert.equal(s.window.dataLayer.at(-1)[1],'analysis_started');
  s.nodes['analytics-no'].handlers.click();
  assert.equal(s.location.reloaded,true);
  assert.equal(s.window['ga-disable-G-FQYDZE294E'],true);
});
test('stored consent is honored only on the published app', () => {
  assert.equal(setup('yes').scripts.length,1);
  assert.equal(setup('yes','localhost').scripts.length,0);
  assert.equal(setup('no').scripts.length,0);
});
