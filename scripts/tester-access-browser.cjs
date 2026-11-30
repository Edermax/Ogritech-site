const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fixture = require('../tests/fixtures/platform-admin.cjs');
const root = process.cwd(), out = 'outputs/tester-access';
fs.mkdirSync(out, {recursive:true});
const server = http.createServer((req,res) => {
  try {
    const pathname = new URL(req.url,'http://localhost').pathname;
    const file = path.resolve(root,'.'+pathname+(pathname.endsWith('/')?'index.html':''));
    if (!file.startsWith(root+path.sep) || /\/(?:\.|private|supabase|node_modules|outputs|tests)/.test(pathname)) return res.writeHead(403).end();
    res.writeHead(200,{'Content-Type':({'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'})[path.extname(file)] || 'application/octet-stream'}).end(fs.readFileSync(file));
  } catch {res.writeHead(404).end();}
});
const mutations = String.raw`
window.__testerCalls=[];
const originalRpc=supabaseClient.rpc;
supabaseClient.rpc=async(name,args)=>{
 if(name!=='platform_set_tester_access')return originalRpc(name,args);
 __testerCalls.push(args);
 const sub=tables.platform_subscriptions.find(s=>s.id===args.target_subscription_id);
 if(sub.tester_kind==='alpha'&&args.kind!=='alpha')return{error:{message:'A isenção Alpha é permanente.'}};
 sub.tester_kind=args.kind;sub.tester_note=args.note;sub.base_amount=0;
 sub.status=args.kind?'active':'suspended';sub.current_period_end=args.kind?null:new Date().toISOString();
 tables.saas_clients.find(c=>c.id==='client-1').monthly_fee=0;
 return{data:{tester_kind:args.kind}};
};`;
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||(process.platform==='win32'?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':undefined)});
 try {
  for(const width of [390,1440]) {
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await context.route('https://**',r=>r.fulfill({contentType:'application/javascript',body:''}));
   await context.route('**/pwa.js*',r=>r.fulfill({contentType:'application/javascript',body:''}));
   await context.route('**/supabase-config.js*',r=>r.fulfill({contentType:'application/javascript',body:fixture+mutations}));
   await page.goto(`http://127.0.0.1:${server.address().port}/admin.html#products`);
   await page.locator('#adminLoading').waitFor({state:'hidden'});
   await page.locator('[data-tester-subscription="subscription-1"]').click();
   await page.locator('#testerKind').selectOption('beta');
   await page.locator('#testerNote').fill('Beta autorizado até revogação administrativa');
   await page.locator('#saveTesterAccess').click();
   await page.locator('#testerAccessModal').waitFor({state:'hidden'});
   await page.locator('#productAccessTableBody').filter({hasText:'Beta · sem cobrança até revogação'}).waitFor();
   assert.equal(await page.locator('[data-product-action="cancel"]').count(),0);
   await page.locator('[data-tester-subscription="subscription-1"]').click();
   await page.locator('#testerKind').selectOption('');
   await page.locator('#testerNote').fill('Encerramento Beta por decisão administrativa');
   await page.locator('#saveTesterAccess').click();
   await page.locator('#testerAccessModal').waitFor({state:'hidden'});
   await page.locator('#productAccessTableBody').filter({hasText:'Suspenso'}).waitFor();
   await page.locator('[data-tester-subscription="subscription-1"]').click();
   await page.locator('#testerKind').selectOption('alpha');
   await page.locator('#testerNote').fill('Alpha com isenção permanente');
   await page.locator('#saveTesterAccess').click();
   await page.locator('#testerAccessModal').waitFor({state:'hidden'});
   await page.locator('#productAccessTableBody').filter({hasText:'Alpha · isenção permanente'}).waitFor();
   await page.locator('[data-tester-subscription="subscription-1"]').click();
   assert.equal(await page.locator('#testerKind').isDisabled(),true);
   assert.equal(await page.locator('#saveTesterAccess').isVisible(),false);
   assert.equal(await page.locator('#testerNote').getAttribute('readonly'),'');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await page.screenshot({path:`${out}/alpha-${width}.png`});
   await page.keyboard.press('Escape');
   await page.evaluate(()=>{location.hash='#businesses';});
   await page.locator('button[data-action="operate"][data-id="client-1"]').waitFor();
   assert.equal(await page.locator('button[data-action="operate"][data-id="client-1"]').isDisabled(),false);
   assert.equal(await page.evaluate(()=>__testerCalls.length),3);
   assert.deepEqual(errors,[]);
   await context.close();
  }
  for(const file of ['index.html','criar-cardapio/index.html','criar-cardapio/cardapio/index.html','criar-cardapio/encomendas/index.html','assinatura/index.html','painel/index.html']) {
   assert.doesNotMatch(fs.readFileSync(file,'utf8'),/testerKind|platform_set_tester_access|Alpha · isenção|Beta · sem cobrança/);
  }
  console.log('PASS: administrative Beta grant/revocation, permanent Alpha, enabled panel, mobile/desktop, no customer options.');
 } finally {await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
