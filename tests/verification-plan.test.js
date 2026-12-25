import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {proveContentChanges} from '../scripts/lib/verification-plan.mjs';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm,chmod,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {isCardPreviewOnlyChange,verificationPlan,validatePlan,hasPassedVerification,validateGateResults,REQUIRED_CHECKS,BROWSER_SUITES} from '../scripts/lib/verification-plan.mjs';
import {galleryFixture} from '../tools/gallery-publisher/tests/fixtures.mjs';
import {appendGalleryBatch,removeGalleryItems} from '../tools/gallery-publisher/lib/gallery-html.mjs';

const root=resolve(new URL('..',import.meta.url).pathname);
function planFor(files, extra = []) {
  const paths = [...Object.keys(files), ...extra];
  return verificationPlan(paths, proveContentChanges(paths, name => files[name]));
}

test('adding and replacing hero selections keeps only video checks when the CSP hash follows the bootstrap exactly', async () => {
  const html = await readFile(join(root,'index.html'),'utf8');
  const hash = text => createHash('sha256').update(text.match(/<script>([\s\S]+?)<\/script>/)[1]).digest('base64');
  const config = text => "script-src 'self' 'sha256-" + hash(text) + "'; object-src 'none'";
  const slot = html.match(/        \{\s*id: "01",[^}]+},/)[0];
  const added = html.replace(slot, slot + '\n' + slot.replaceAll('01','98'));
  const replaced = html.replace(/(fleet-hero-01-1080p-v)\d+/, (_, prefix) => prefix + '999');
  for (const next of [added, replaced]) {
    assert.notEqual(next, html);
    const files = {'index.html':[html, next], 'edgeone.json':[config(html), config(next)]};
    const scoped = planFor(files, ['config/production-media.json','assets/js/hero-video-controller.js','tests/media-contract.test.js']);
    assert.equal(scoped.mode, 'affected');
    assert.equal(scoped.media, true);
    assert.equal(scoped.publisher || scoped.ship, false);
    assert.deepEqual(scoped.suites, BROWSER_SUITES.media);
    for (const bad of [config(next) + ' extra', config(html), config(next).replace('none', 'self')]) {
      assert.equal(planFor({...files, 'edgeone.json':[config(html),bad]}).mode,'full');
    }
    for (const bad of [next + '\n', next.replace('const now', 'let now'), next.replace('video: "', 'video: fn() + "'), next.replace('./assets/hero-random/', '//other.invalid/')]) {
      assert.equal(planFor({'index.html':[html, bad]}).mode, 'full');
    }
  }
  const motion = html.replace(/(combat-mobile-1280-v)\d+/, (_, prefix) => prefix + '999');
  assert.deepEqual(planFor({'index.html':[html, motion]}).suites, BROWSER_SUITES.media);
  assert.equal(verificationPlan(['edgeone.json','config/production-media.json']).mode, 'full');
});

test('chooser changes keep the game integrations without selecting native album, ship simulation or video timing', async () => {
  const html = await readFile(join(root,'index.html'),'utf8');
  const changed = html.replace('星远舰队官网', '回到星远舰队官网');
  const css = '.member-brawl-dialog-home { color: gold; }';
  const files = {'index.html':[html,changed], 'assets/cinematic-homepage.css':[css,css.replace('gold','white')]};
  const plan = planFor(files,['assets/js/member-brawl-dialog.js','tests/e2e/fleet-game-hub.spec.js']);
  assert.equal(plan.mode,'affected');
  assert.equal(plan.publisher || plan.media || plan.ship, false);
  assert.deepEqual(plan.suites,[...BROWSER_SUITES.hub].sort());
  const moved = planFor({...files,'assets/cinematic-homepage.css':[css,css.replace('.member-brawl-dialog-home','.hero-media')]});
  assert.ok(moved.media && moved.suites.includes('fleet-game-hub.spec.js') && !moved.publisher);
  for (const bad of ['.member-brawl-dialog-home, body', '.fleet-game-heading + .archive-grid', '.hero-media ~ body', ':root']) {
    assert.equal(planFor({...files,'assets/cinematic-homepage.css':[css, css.replace('.member-brawl-dialog-home',bad)]}).mode,'full');
  }
  for (const bad of [changed + '\n', changed.replace('data-game-home href="/"','data-game-home href="//other.invalid"'),
    changed.replace('data-game-home ', 'data-game-home onclick="run()" '),
    changed.replace(/(data-game-teaser="flight"[^>]*?)muted loop/, '$1loop'),
    changed.replace('<iframe ', '<IFRAME src="//other.invalid"></IFRAME><iframe '),
    changed.replace('data-game-home ', 'data-game-home data-archive-open="0" '),
    changed.replace('<iframe ', '<script>unexpected()</script><iframe ')]) {
    assert.notEqual(bad, changed);
    assert.equal(planFor({'index.html':[html,bad]}).mode,'full');
  }
  assert.equal(planFor(files,['scripts/plan-verification.mjs']).mode,'full');
  const combined = planFor(files, ['games/ship-battle/src/App.tsx','config/production-media.json']);
  assert.ok(combined.ship && combined.media && !combined.publisher);
  assert.ok(combined.suites.includes('video-playback.spec.js'));
});

test('one homepage containing a canonical album operation and other proven changes selects their union', async () => {
  const html = await readFile(join(root,'index.html'),'utf8');
  const next = Number(html.match(/data-archive-high-watermark="(\d+)"/)[1]) + 1;
  const updated = appendGalleryBatch(html,[{number:next, fallbackName:'team-'+next+'.png',width:1280,height:720}])
    .replace('星远舰队官网','回到星远舰队官网')
    .replace(/(combat-mobile-1280-v)\d+/, (_, prefix) => prefix + '999');
  const combined = planFor({'index.html':[html,updated]});
  assert.equal(combined.mode,'affected');
  assert.ok(combined.publisher && combined.media && !combined.ship);
  assert.deepEqual(combined.suites, [...new Set([...BROWSER_SUITES.gallery,...BROWSER_SUITES.media,...BROWSER_SUITES.hub])].sort());
  assert.equal(planFor({'index.html':[html,updated+'\n']}).mode,'full');
  assert.throws(()=>validateGateResults(combined,{plan:'success',gallery:'skipped',game:'skipped',tools:'success'}));
});

test('joined style edits select each proven area and reject global selectors and dependency changes', () => {
  const css = '.archive-grid img{width:95%}.fleet-game-card{width:90%}.hero-media{opacity:1}';
  const pair = next => ({'assets/cinematic-homepage.css':[css,next]});
  const changed = css.replace('95%', '94%').replace('90%', '89%');
  const two = planFor(pair(changed));
  assert.equal(two.mode,'affected');
  assert.equal(two.media || two.publisher || two.ship, false);
  assert.deepEqual(two.suites,[...BROWSER_SUITES.hub,...BROWSER_SUITES.gallery].sort());
  assert.equal(planFor(pair(changed.replace('opacity:1','opacity:.8'))).media,true);
  assert.equal(planFor(pair(changed+'.fleet-game-card,html{display:none}')).mode,'full');
  assert.equal(planFor(pair(changed),['package-lock.json']).mode,'full');
  assert.equal(verificationPlan(['assets/member-arena.css.bak']).mode,'full');
});

test('content-specific contract fixtures cannot hide unrelated configuration edits', async () => {
  const html = await readFile(join(root,'index.html'),'utf8');
  const testFile = 'tests/durability-contract.test.js';
  const code = await readFile(join(root,testFile),'utf8');
  const counts = code.replace(/(media\.heroAssets\.length, )\d+/, (_, prefix) => prefix+'13');
  const changed = html.replace(/(fleet-hero-01-1080p-v)\d+/, (_, prefix) => prefix+'999');
  const files = {'index.html':[html,changed], [testFile]:[code, counts]};
  assert.equal(planFor(files).mode,'affected');
  assert.equal(planFor({...files,[testFile]:[code,counts+'\n']}).mode,'full');
  assert.equal(planFor({[testFile]:[code,counts]}).mode,'full');
  const contract = 'tests/homepage-contract.test.js';
  const base = await readFile(join(root,contract),'utf8');
  const updated = base.replace(/("[a-f0-9]{64}")/, '"'+ '0'.repeat(64)+'"');
  const arena = planFor({[contract]:[base,updated]}, ['assets/fleet-command-brawl.js']);
  assert.ok(arena.suites.includes('arena-window.spec.js') && !arena.publisher && !arena.media);
});

test('ship changes select game checks and entries, without unrelated media or arena suites',()=>{
 const p=verificationPlan(['games/ship-battle/src/render/WeaponEffects.ts']);
 assert.equal(p.ship,true);assert.equal(p.media,false);assert.equal(p.publisher,false);
 assert.deepEqual(p.suites,['fleet-game-hub.spec.js','ship-release-entry.spec.js']);
});
test('known documentation still runs the independent site gate and requires no browser tools',()=>{
 const p=verificationPlan(['README.md','上下文.md','games/ship-battle/docs/TESTING.md']);
 assert.equal(p.mode,'docs');assert.equal(p.tools,false);assert.deepEqual(p.suites,[]);
});
test('recording a routine game change in the development log does not broaden it to unrelated long suites',()=>{
 const p=verificationPlan(['games/ship-battle/src/data/ship-game-values.json','CHANGELOG.md','上下文.md']);
 assert.equal(p.mode,'affected');assert.equal(p.ship,true);assert.equal(p.publisher,false);assert.equal(p.media,false);
 assert.deepEqual(p.suites,BROWSER_SUITES.ship);
 assert.equal(verificationPlan(['CHANGELOG.md']).mode,'docs');
 assert.equal(verificationPlan(['AGENTS.md']).mode,'full');
});
test('proved gallery markup selects only gallery tools and browser checks while mixed shared changes stay full',()=>{
 const p=verificationPlan(['index.html','assets/gallery/team-50.png','CHANGELOG.md'],{managedGallery:true});
 assert.equal(p.mode,'affected');assert.equal(p.publisher,true);assert.equal(p.ship,false);assert.equal(p.media,false);assert.deepEqual(p.suites,BROWSER_SUITES.gallery);
 assert.equal(verificationPlan(['index.html'],{managedGallery:false}).mode,'full');
 for(const path of ['assets/cinematic-homepage.css','scripts/plan-verification.mjs','.github/workflows/verify.yml','tools/gallery-publisher/lib/gallery-html.mjs','unclassified.bin'])assert.equal(verificationPlan(['index.html',path],{managedGallery:true}).mode,'full');
 assert.equal(verificationPlan(['tools/gallery-publisher/lib/gallery-html.mjs']).mode,'full');
});
test('the CI entry proves real committed album diffs and rejects mixed edits, injected scripts and EOF-only extras',async()=>{
 const before='\n'+galleryFixture()+'\n';
 const appended=appendGalleryBatch(before,[{number:19,fallbackName:'team-19.png',width:1280,height:720,has1920:false}]);
 const cases=[
  {after:appended,mode:'affected'},
  {after:removeGalleryItems(before,[1,4]),mode:'affected'},
  {after:appended.replace('GVY fixture','changed navigation'),mode:'full'},
  {after:appended.replace('</div>','<script>unexpected()</script></div>'),mode:'full'},
  {after:appended+'\n',mode:'full'},
 ];
 await checkCommittedHtml(before,cases,BROWSER_SUITES.gallery);
});

test('only card media URLs and declared poster sizes qualify from real committed HTML',async()=>{
 const before=await readFile(join(root,'index.html'),'utf8');
 const changed=before.replace(/(data-game-preview="flight" data-src=")[^"]+" width="\d+" height="\d+"/,'$1/assets/game-previews/next.webp" width="640" height="360"')
   .replace(/(data-game-teaser="flight" data-src=")[^"]+"/,'$1/assets/game-previews/next.webm"');
 assert.notEqual(before,changed);
 for(const card of ['members','ships','flight']){
  const ref=before.match(new RegExp('data-game-preview="'+card+'" data-src="([^"]+)"'))[1];
  assert.equal(isCardPreviewOnlyChange(before, before.replace(ref,'./assets/game-previews/fixture.webp')),true);
 }
 await checkCommittedHtml(before,[
  {after:changed,mode:'affected'},
  {after:changed.replace('next.webm','../next.webm'),mode:'full'},
  {after:changed.replace('next.webp','next.webp" onerror="run()'),mode:'full'},
  {after:changed.replace('data-game-teaser="flight"','data-game-teaser="ships"'),mode:'full'},
  {after:changed.replace('muted loop','loop'),mode:'full'},
  {after:changed+'\n',mode:'full'},
 ],BROWSER_SUITES.previews);
 const asset=verificationPlan(['assets/game-previews/next.webm']);
 assert.deepEqual(asset.suites,['game-card-previews.spec.js']);
 assert.equal(verificationPlan(['assets/game-previews/unexpected.js']).mode,'full');
 assert.equal(verificationPlan(['index.html','scripts/build-site.mjs'],{previewOnly:true}).mode,'full');
 assert.equal(verificationPlan(['index.html'],{full:true,previewOnly:true}).mode,'full');
});

async function checkCommittedHtml(before,cases,suites){
 const gallery=suites===BROWSER_SUITES.gallery;
 for(const sample of cases){
  const dir=await mkdtemp(join(tmpdir(),'gvy-html-scope-'));
  const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  try{
   git('init');git('config','user.name','Scope fixture');git('config','user.email','scope@example.invalid');
   await writeFile(join(dir,'index.html'),before);git('add','.');git('commit','-m','before');const base=git('rev-parse','HEAD');
   await writeFile(join(dir,'index.html'),sample.after);const asset=gallery?'assets/gallery/team-19.png':'assets/game-previews/next.webm';
   await mkdir(join(dir,asset,'..'),{recursive:true});await writeFile(join(dir,asset),'scope fixture');
   git('add','.');git('commit','-m','html candidate');git('remote','add','origin',dir);
   // The planning job sees neither the working HTML nor the media files.
   git('sparse-checkout','set','--no-cone','/scripts/');
   await writeFile(join(dir,'event.json'),JSON.stringify({pull_request:{base:{sha:base}},inputs:{managedGallery:true,previewOnly:true}}));
   execFileSync(process.execPath,[resolve(root,'scripts/plan-verification.mjs')],{cwd:dir,env:{...process.env,GITHUB_EVENT_NAME:'pull_request',GITHUB_OUTPUT:'',GITHUB_STEP_SUMMARY:'',GITHUB_REPOSITORY:'fixture/site',GITHUB_EVENT_PATH:join(dir,'event.json')},stdio:'pipe'});
   const plan=JSON.parse(await readFile(join(dir,'verification-plan.json'),'utf8'));assert.equal(plan.mode,sample.mode);
   if(sample.mode==='affected'){assert.equal(plan.ship,false);assert.equal(plan.media,false);assert.equal(plan.publisher,gallery);assert.deepEqual(plan.suites,suites);}
  }finally{await rm(dir,{recursive:true,force:true});}
 }
}
test('roster updates exercise both host games without upstream queries or full physics regressions',()=>{
 const p=verificationPlan(['assets/js/fleet-members.js','assets/member-avatars/'+'a'.repeat(64)+'.webp']);
 assert.equal(p.ship,false);assert.equal(p.media,false);
 assert.ok(p.suites.includes('member-smoke.spec.js')&&p.suites.includes('ship-release-entry.spec.js'));
 assert.ok(!p.suites.some(s=>s.startsWith('arena-')));
});
test('routine content checks do not select the shared end-to-end journey or another area’s smoke tests', () => {
  const media = verificationPlan(['config/production-media.json']);
  const hub = verificationPlan(['assets/js/member-brawl-dialog.js']);
  const gallery = verificationPlan(['assets/js/archive-lightbox.js']);
  assert.deepEqual(media.suites, ['homepage-media.spec.js', 'video-playback.spec.js']);
  assert.deepEqual(gallery.suites, ['archive-interaction.spec.js']);
  assert.ok(hub.suites.includes('member-smoke.spec.js'));
  assert.ok(hub.suites.every(name => !media.suites.includes(name) && !gallery.suites.includes(name)));
  for (const plan of [hub, media, gallery, verificationPlan(['assets/fleet-command-brawl.js'])]) {
    assert.equal(plan.mode, 'affected');
    assert.ok(!plan.suites.includes('production-smoke.spec.js'));
  }
  assert.equal(verificationPlan(['tests/e2e/production-smoke.spec.js']).mode, 'full');
});
test('gallery, publisher and media select their real dependencies and can be combined',()=>{
 const gallery=verificationPlan(['assets/js/archive-carousel.js']);assert.deepEqual(gallery.suites,['archive-interaction.spec.js']);assert.equal(gallery.publisher,false);
 const publisher=verificationPlan(['tools/gallery-publisher/lib/process.mjs']);assert.equal(publisher.publisher,true);assert.equal(publisher.media,false);
 const media=verificationPlan(['assets/hero-random/v2/cut.mp4']);assert.equal(media.media,true);assert.ok(media.suites.includes('video-playback.spec.js'));
 const combined=verificationPlan(['tools/gallery-publisher/server.mjs','games/ship-battle/src/App.tsx']);assert.equal(combined.ship,true);assert.equal(combined.publisher,true);
});
test('shared files, workflow changes, dependency locks, unknown paths and empty comparisons fail closed to full coverage',()=>{
 for(const path of ['index.html','assets/cinematic-homepage.css','assets/js/ship-game-cache.js','package-lock.json','scripts/build-site.mjs','.github/workflows/verify.yml','.nvmrc','unclassified/new-file.bin','tests/new-contract.test.js']) {
  const p=verificationPlan([path]);assert.equal(p.mode,'full',path);assert.ok(p.ship&&p.publisher&&p.media&&p.browser);
 }
 assert.equal(verificationPlan([]).mode,'full');
 assert.equal(verificationPlan(['README.md'],{full:true}).mode,'full');
});
test('unsafe paths and malformed or contradictory plans are rejected before executing commands',()=>{
 for(const path of ['/outside','../outside','a/../outside',''])assert.throws(()=>verificationPlan([path]));
 const p=verificationPlan(['README.md']);
 for(const changed of [{version:2},{tools:true},{browser:true},{suites:['../../script.js']},{mode:'full'},{mode:'unknown'}])assert.throws(()=>validatePlan({...p,...changed}));
});
const candidate='a'.repeat(40),tree='b'.repeat(40);
const proof=()=>({candidate,sourceTree:tree,targetTree:tree,run:{head_sha:candidate,path:'.github/workflows/verify.yml',event:'pull_request',conclusion:'success',check_suite_id:17},checks:REQUIRED_CHECKS.map(name=>({name,head_sha:candidate,app:{id:15368},check_suite:{id:17},status:'completed',conclusion:'success'}))});
test('post-merge reuse requires identical trees, matching SHA, actual workflow and both actual successful Actions checks',()=>{
 assert.equal(hasPassedVerification(proof()),true);
 for(const change of [{targetTree:'c'.repeat(40)},{candidate:'d'.repeat(40)},{checks:[]},{run:{...proof().run,conclusion:'failure'}},{run:{...proof().run,path:'.github/workflows/other.yml'}}])assert.equal(hasPassedVerification({...proof(),...change}),false);
 for(const mutate of [p=>p.checks[0].app.id=1,p=>p.checks[0].head_sha=tree,p=>p.checks[0].check_suite.id=18,p=>p.checks[1].conclusion='skipped',p=>p.checks[0].status='in_progress']){const p=proof();mutate(p);assert.equal(hasPassedVerification(p),false);}
 assert.equal(verificationPlan(['index.html'],{verifiedMerge:true}).mode,'verified-merge');
});
test('git comparison includes a deleted source when it is renamed to documentation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'gvy-verification-diff-'));
 const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 try{
  git('init');git('config','user.name','CI fixture');git('config','user.email','fixture@example.invalid');
  await writeFile(join(dir,'index.html'),'fixture');git('add','.');git('commit','-m','base');const base=git('rev-parse','HEAD');
  await writeFile(join(dir,'README.md'),'fixture');await rm(join(dir,'index.html'));git('add','-A');git('commit','-m','rename');git('remote','add','origin',dir);
  await writeFile(join(dir,'event.json'),JSON.stringify({pull_request:{base:{sha:base}}}));
  execFileSync(process.execPath,[resolve(root,'scripts/plan-verification.mjs')],{cwd:dir,env:{...process.env,GITHUB_EVENT_NAME:'pull_request',GITHUB_OUTPUT:'',GITHUB_STEP_SUMMARY:'',GITHUB_REPOSITORY:'B1ndoX/gvy-official-site',GITHUB_EVENT_PATH:join(dir,'event.json')},stdio:'pipe'});
  assert.equal(JSON.parse(await readFile(join(dir,'verification-plan.json'),'utf8')).mode,'full');
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('required gates reject failed, cancelled, missing and skipped selected jobs',()=>{
 const ship=verificationPlan(['games/ship-battle/src/App.tsx']);
 validateGateResults(ship,{plan:'success',gallery:'skipped',game:'success',tools:'success'});
 for(const changed of [{plan:'failure'},{game:'failure'},{game:'cancelled'},{game:'skipped'},{tools:undefined},{tools:'failure'},{tools:'skipped'}])assert.throws(()=>validateGateResults(ship,{plan:'success',gallery:'skipped',game:'success',tools:'success',...changed}));
 const full=verificationPlan(['.github/workflows/verify.yml']);
 const results={plan:'success',game:'success',tools:'success',gallery:'success'};
 validateGateResults(full,results);
 for(const gallery of ['failure','cancelled','skipped',undefined])assert.throws(()=>validateGateResults(full,{...results,gallery}));
 const docs=verificationPlan(['README.md']);validateGateResults(docs,{plan:'success',gallery:'skipped',game:'skipped',tools:'skipped'});
 assert.throws(()=>validateGateResults(docs,{plan:'success',gallery:'skipped',game:'failure',tools:'skipped'}));
});
test('only the native publisher requires macOS and the ship build reuses its simulation install', async()=>{
 const workflow=await readFile(join(root,'.github/workflows/verify.yml'),'utf8');
 const gallery=workflow.slice(workflow.indexOf('  gallery:\n'),workflow.indexOf('  tools:\n'));
 assert.match(gallery,/if: needs.plan.outputs.publisher == 'true'/);
 assert.match(gallery,/runs-on: macos-/);
 assert.match(gallery,/run-verification.mjs gallery/);
 assert.equal(workflow.match(/runs-on: macos-/g)?.length,1);
 assert.match(workflow,/needs: \[plan, game, gallery, tools\]/);
 assert.ok(workflow.includes('GVY_GALLERY_RESULT: ${{ needs.gallery.result }}'));
 assert.equal(workflow.match(/npm --prefix games\/ship-battle ci/g)?.length,1);
 const runner=await readFile(join(root,'scripts/run-verification.mjs'),'utf8');
 assert.match(runner.slice(runner.indexOf('if (phase === "game")'),runner.indexOf('if (phase === "gallery")')),/build-ship-battle.mjs", "--check"/);
});

test('a failed selected check fails the game process rather than reporting a successful gate',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'gvy-verification-failure-'));
 try{
  const fake=join(dir,'npm');await writeFile(fake,'#!/bin/sh\nexit 23\n');await chmod(fake,0o755);
  const result=spawnSync(process.execPath,[resolve(root,'scripts/run-verification.mjs'),'game'],{cwd:root,encoding:'utf8',env:{...process.env,PATH:dir+':'+process.env.PATH,GVY_VERIFICATION_PLAN:JSON.stringify(verificationPlan(['games/ship-battle/src/App.tsx']))}});
  assert.notEqual(result.status,0);assert.match(result.stderr,/status: 23/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('isolated hangar and flight changes select their browsers while shared tooling stays full', () => {
  const plan = verificationPlan(['games/pixel-flight/src/ranking.js', 'games/pixel-flight/runtime-manifest.json', 'assets/js/executive-hangar-clock.js']);
  assert.equal(plan.mode, 'affected');
  assert.deepEqual(plan.suites, [...BROWSER_SUITES.flight, ...BROWSER_SUITES.hangar].sort());
  assert.equal(verificationPlan(['games/pixel-flight/package-lock.json']).mode, 'full');
  assert.equal(verificationPlan(['games/pixel-flight/src/App.jsx', 'scripts/build-site.mjs']).mode, 'full');
});
