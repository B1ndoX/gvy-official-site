import {expect,test} from '@playwright/test';

test.describe('tablet game controls', () => {
  test.use({viewport:{width:768,height:1024},hasTouch:true,isMobile:true});
  test('tablet and landscape choosers show all three complete entrances together', async ({page}) => {
    await page.goto('/?open=games#fleet-games');
    for (const [width,height] of [[768,1024],[667,375],[844,390]]) {
      await page.setViewportSize({width,height});
      const grid = page.locator('.fleet-game-grid');
      await expect(grid).toBeVisible();
      expect(await grid.evaluate(el => el.scrollHeight - el.clientHeight), String(width)).toBeLessThanOrEqual(1);
      for (const entry of await grid.locator('.fleet-game-enter').all()) {
        await expect(entry).toBeInViewport({ratio:1});
      }
    }
  });
  test('scrolling cards keeps the heading visible and the entire card tappable', async ({page}) => {
    await page.setViewportSize({width:320,height:568});
    await page.goto('/?open=games#fleet-games');
    const last = page.locator('[data-game-select="flight"]');
    await last.scrollIntoViewIfNeeded();
    expect(await page.locator('.fleet-game-grid').evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    await expect(page.locator('#fleet-game-heading')).toBeInViewport({ratio:1});
    const card = page.locator('[data-game-card="flight"]');
    const rect = await card.boundingBox();
    await page.touchscreen.tap(rect.x + 6, rect.y + rect.height / 2);
    await expect(page.locator('[data-member-brawl-dialog]')).toHaveAttribute('data-active-game','flight');
  });
  test('touch toolbar separates all actions and keeps them inside the bar', async ({page}) => {
    await page.goto('/?open=games#fleet-games');
    await page.locator('[data-game-select="members"]').tap();
    const bar = await page.locator('[data-game-toolbar]').boundingBox();
    const controls = page.locator('[data-member-brawl-dialog] > button:visible');
    await expect(controls).toHaveCount(4);
    const boxes = await controls.evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON()));
    let right = bar.x;
    for (const box of boxes.sort((a,b)=>a.x-b.x)) {
      expect(box.x).toBeGreaterThanOrEqual(right);
      expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(44);
      expect(box.bottom).toBeLessThanOrEqual(bar.y+bar.height);
      right=box.right;
    }
  });
});

test.describe('mobile fleet-game navigation',()=>{
 test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 test('the top game link lands on the launch button before and after lazy photos load',async({page})=>{
  let releasePhotos;const photosReady=new Promise(resolve=>{releasePhotos=resolve;});
  await page.route(/\/assets\/gallery\/(?:optimized\/)?team-(?:13|15|26)(?:-|\.)/,async route=>{await photosReady;await route.continue();});
  try{
   await page.goto('/',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.__gvyCinematicHomepage);
   await page.evaluate(()=>document.fonts.ready);
   await page.locator('#fleet-signal').evaluate(el=>window.scrollTo({top:el.offsetTop,behavior:'instant'}));
   const before=await page.locator('.archive-feature button').evaluateAll(buttons=>buttons.map(button=>({width:button.getBoundingClientRect().width,height:button.getBoundingClientRect().height})));
   expect(before.every(box=>box.width>0&&box.height>0)).toBe(true);
   await page.locator('.fleet-games-jump').click();
   const launch=page.locator('[data-member-brawl-open]');
   await expect(launch).toBeInViewport({ratio:1});
   await expect(page.locator('[data-member-brawl-frame]')).not.toHaveAttribute('src',/.+/);
   releasePhotos();
   await expect.poll(()=>page.locator('.archive-feature img').evaluateAll(images=>images.every(image=>image.complete&&image.naturalWidth>0))).toBe(true);
   const after=await page.locator('.archive-feature button').evaluateAll(buttons=>buttons.map(button=>({width:button.getBoundingClientRect().width,height:button.getBoundingClientRect().height})));
   expect(after).toEqual(before);
   await expect(launch).toBeInViewport({ratio:1});
   await launch.click();
   await expect(page.locator('[data-game-select]')).toHaveCount(3);
   await expect(page.locator('[data-member-brawl-frame]')).not.toHaveAttribute('src',/.+/);
  }finally{releasePhotos();}
 });
});

test('the docked chooser fits all three game previews as the page changes size', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('[data-member-brawl-open]').evaluate(button => button.click());
  await expect(page.locator('[data-ship-cache-label]')).toHaveText('飞船资源已缓存', { timeout: 30_000 });
  await page.locator('[data-member-brawl-minimize]').click();

  const dialog = page.locator('[data-member-brawl-dialog]');
  for (const [width, height, minDock, maxDock] of [
    [601, 720, 320, 360], [844, 390, 320, 360], [768, 1024, 320, 360],
    [1512, 900, 320, 370], [2560, 1440, 510, 620], [3840, 2160, 770, 920],
  ]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => dialog.evaluate((el, { minDock, maxDock }) => {
      const box = el.getBoundingClientRect();
      const viewport = el.querySelector('[data-member-brawl-viewport]');
      const area = viewport.getBoundingClientRect();
      const previews = [...el.querySelectorAll('.fleet-game-card strong, .fleet-game-media')];
      return box.width >= minDock && box.width <= maxDock
        && box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight
        && viewport.scrollHeight <= viewport.clientHeight + 1
        && previews.every(preview => {
          const r = preview.getBoundingClientRect();
          return r.height > 0 && r.width > 0 && r.top >= area.top && r.bottom <= area.bottom
            && r.left >= area.left && r.right <= area.right;
        });
    }, { minDock, maxDock })).toBe(true);
    await expect(page.locator('[data-ship-cache]')).toBeHidden();
  }
  await expect(page.locator('[data-member-brawl-frame]')).not.toHaveAttribute('src', /.+/);
  await page.locator('.member-brawl-dock-preview').click();
  await expect(dialog).toHaveAttribute('data-window-state', 'expanded');
  await expect(page.locator('[data-game-select]')).toHaveCount(3);
  await expect(page.locator('[data-ship-cache]')).toBeVisible();
  for (const viewport of [{ width: 3840, height: 2160 }, { width: 7680, height: 4320 }]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => dialog.evaluate(el => {
      const subtitle = el.querySelector('.fleet-game-heading h2').getBoundingClientRect();
      const minimize = el.querySelector('[data-member-brawl-minimize]').getBoundingClientRect();
      return minimize.left - subtitle.right;
    })).toBeGreaterThanOrEqual(8);
  }
});

test('one fleet window selects either game, supplies the current roster and unloads on switching',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/',{waitUntil:'domcontentloaded'});
 await page.locator('[data-member-brawl-open]').evaluate(e=>e.click());
 const frame=page.locator('[data-member-brawl-frame]');
 await expect(frame).not.toHaveAttribute('src',/.+/);
 await expect(page.locator('[data-game-select]')).toHaveCount(3);
 await expect.poll(()=>page.locator('[data-game-preview]').evaluateAll(images=>images.every(i=>i.complete&&i.naturalWidth>0))).toBe(true);
 await page.locator('[data-game-select="members"]').click();
 await expect(page.frameLocator('[data-member-brawl-frame]').locator('[data-brawl-start]')).toBeVisible();
 await page.locator('[data-game-back]').click();
 await expect(frame).not.toHaveAttribute('src',/.+/);
 await page.evaluate(()=>{window.__shipMessages=[];addEventListener('message',e=>{if(e.origin===location.origin&&e.data?.source==='gvy.ship-battle')window.__shipMessages.push(e.data);});});
 await page.locator('[data-game-select="ships"]').click();
 const ship=page.frameLocator('[data-member-brawl-frame]');
 await expect.poll(()=>page.evaluate(()=>{const count=window.__shipMessages.find(m=>m.type==='members-accepted')?.payload.count;return count>=2&&count===window.__gvyFleetRoster?.members.length;})).toBe(true);
 await expect(ship.getByRole('button',{name:'开始战斗',exact:true})).toBeEnabled();
 await ship.getByRole('button',{name:'开始战斗',exact:true}).click();
 await expect(ship.getByTestId('phase')).toHaveText('交战中');
 await page.locator('[data-game-back]').click();
 await expect(frame).not.toHaveAttribute('src',/.+/);
 await expect(page.locator('[data-game-hub]')).toBeVisible();
 expect(errors).toEqual([]);
});

test('persistent ship resource cache permits offline redraws after closing and reopening the game',async({page,context})=>{
 test.setTimeout(90000);
 await page.goto('/',{waitUntil:'domcontentloaded'});
 await page.locator('[data-member-brawl-open]').evaluate(e=>e.click());
 await expect(page.locator('[data-ship-cache]')).toBeVisible();
 await expect.poll(()=>page.locator('[data-ship-cache-label]').textContent(),{timeout:60000}).toContain('已缓存');
 const count=await page.evaluate(async()=>{const cache=await caches.open('gvy-ship-battle-resources-v1');return(await cache.keys()).length;});expect(count).toBeGreaterThan(250);
 await page.locator('[data-game-select="ships"]').click();
 const ship=page.frameLocator('[data-member-brawl-frame]');
 await expect(ship.getByRole('button',{name:'开始战斗',exact:true})).toBeEnabled();
 await page.locator('[data-member-brawl-close]').click();await page.locator('[data-member-brawl-end]').click();
 await page.locator('[data-member-brawl-open]').evaluate(e=>e.click());await page.locator('[data-game-select="ships"]').click();
 await expect(ship.getByRole('button',{name:'开始战斗',exact:true})).toBeEnabled();
 await context.setOffline(true);
 for(let i=0;i<2;i++){
  await ship.getByRole('button',{name:'重新抽签',exact:true}).click();
  await expect(ship.getByRole('button',{name:'开始战斗',exact:true})).toBeEnabled();
 }
 await expect(ship.locator('.ship-loading-note')).toHaveCount(0);
});

test('an unresponsive cache cannot block a 101-member fleet from opening ship battle', async ({page}) => {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    Object.defineProperty(navigator.serviceWorker, 'register', {value: () => new Promise(() => {})});
    window.addEventListener('message', event => {
      if (event.data?.type === 'members-accepted') window.acceptedCount = event.data.payload.count;
    });
  });
  await page.route('**/fleet-members.js*', async route => {
    const members = Array.from({length: 101}, (_, i) => ({name: 'Test' + i, handle: 'Test' + i, avatar: '/test.png'}));
    await route.fulfill({contentType:'text/javascript',body:'window.__gvyFleetRoster=' + JSON.stringify({members})});
  });
  await page.goto('/?open=games#fleet-games');
  await page.locator('[data-game-select="ships"]').click();
  await expect.poll(() => page.evaluate(() => window.acceptedCount)).toBe(100);
});

test('a direct game link offers a same-page return home in the expanded chooser only', async ({ page }) => {
  await page.goto('/?open=games#fleet-games', {waitUntil: 'domcontentloaded'});
  const home = page.getByRole('link', {name: '星远舰队官网', exact: true});
  const dialog = page.locator('[data-member-brawl-dialog]');
  await expect(home).toBeVisible();
  for (const [width,height] of [[1440,900],[3840,2160],[768,1024],[390,844],[320,568]]) {
    await page.setViewportSize({width,height});
    await expect.poll(() => home.evaluate(el => {
      const box = el.getBoundingClientRect();
      const title = document.querySelector('#fleet-game-heading').getBoundingClientRect();
      const other = document.querySelector('[data-member-brawl-minimize]:not([hidden]),[data-member-brawl-close]').getBoundingClientRect();
      const centered = Math.abs(box.top + box.height / 2 - title.top - title.height / 2) <= 2;
      return centered && box.left > title.right && box.right < other.left && box.height >= 44 && box.top >= 0;
    })).toBe(true);
  }
  await page.setViewportSize({width:1440,height:900});
  await page.locator('[data-member-brawl-minimize]').click();
  await expect(home).toBeHidden();
  await page.locator('.member-brawl-dock-preview').click();
  await expect(home).toBeVisible();
  await page.locator('[data-game-select="members"]').click();
  await expect(home).toBeHidden();
  await page.locator('[data-game-back]').click();
  const initial = await page.evaluate(() => performance.timeOrigin);
  await home.click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new URL('/',page.url()).href);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(initial);
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(dialog).toBeHidden();
  await page.locator('[data-member-brawl-open]').evaluate(button => button.click());
  await expect(dialog).toBeVisible();
  await expect(home).toBeHidden();
});
