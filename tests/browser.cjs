// Run against the static preview using a clean Chromium context and fictional contacts.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {readFile}=require('node:fs/promises');
const origin='http://127.0.0.1:8080';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(120000);
  const errors=[],unexpected=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{
   const url=new URL(req.url());
   if(req.method()!=='GET'||(!['blob:','data:'].includes(url.protocol)&&url.origin!==origin)||
      url.pathname.startsWith('/api/')||url.pathname.endsWith('.zip'))unexpected.push(req.url());
  });
  const click=selector=>page.locator(selector).click();
  const finish=()=>page.locator('#cancelJob').waitFor({state:'hidden'});
  await page.goto(origin);
  assert.equal(await page.locator('a[href="/editor"]').count(),2);
  await page.locator('a[href="/editor"]').first().click();
  await page.waitForURL(origin+'/editor');
  await page.locator('#choose').waitFor();
  await page.setInputFiles('#file',path.join(__dirname,'header14.mp4'));
  await finish();
  await page.locator('#settings').waitFor();
  assert.match(await page.innerText('#maskName'),/Email/);
  await click('#manual');await click('#draw');
  const box=await page.locator('#display').boundingBox();
  await page.mouse.move(box.x+30,box.y+50);await page.mouse.down();
  await page.mouse.move(box.x+150,box.y+90,{steps:4});await page.mouse.up();
  assert.match(await page.innerText('#maskName'),/Manual/);
  await click('#blur');await click('#undo');
  assert.equal(await page.evaluate(()=>selected().style),'solid');
  await click('#redo');assert.equal(await page.evaluate(()=>selected().style),'blur');
  await click('#deleteMask');await click('#auto');
  await click('#export');await click('#dialogContent .primary');
  await page.locator('#reportLink').waitFor();
  const report=await page.locator('#reportLink').evaluate(a=>JSON.parse(decodeURIComponent(a.href.split(',')[1])));
  assert.equal(report.framesDecoded,12);
  assert.equal(report.solidFrameChecks,12);
  assert.equal(report.ocrSampleFrames,3);
  assert.deepEqual(report.flaggedFrames,[]);
  assert.deepEqual(report.ocrFindings,[]);
  const [file]=await Promise.all([page.waitForEvent('download'),click('#dialogContent a.primary')]);
  assert.equal(createHash('sha256').update(await readFile(await file.path())).digest('hex'),report.sha256);
  await click('#dialogContent button:has-text("Back to editor")');
  await click('#media');await click('#workspace');await click('#dialogContent .primary');
  await page.locator('#choose').waitFor();
  await click('#example');await finish();await page.locator('#settings').waitFor();
  assert.equal(await page.evaluate(()=>tracks.length),8);
  await click('#rescan');await click('#dialogContent .primary');await click('#cancelJob');
  await page.getByRole('heading',{name:'Cancelled'}).waitFor();
  await click('#dialogContent button');
  assert.equal(await page.evaluate(()=>tracks.length),8);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log('Dashboard, upload, OCR, manual edits, undo/redo, verification, download, cleanup, example and cancellation passed.');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
