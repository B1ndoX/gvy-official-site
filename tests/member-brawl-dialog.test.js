import assert from "node:assert/strict";
import test from "node:test";
import { initMemberBrawlDialog } from "../assets/js/member-brawl-dialog.js";

function fixture(search = "", options = {}) {
  const target = () => ({
    listeners: new Map(), attributes: new Map(), dataset: {}, style: { overflow: "", setProperty(k,v) { this[k]=v; }, removeProperty(k) { delete this[k]; } },
    addEventListener(type, listener) { this.listeners.set(type, listener); },
    removeEventListener(type) { this.listeners.delete(type); },
    getAttribute(name) { return this.attributes.get(name) ?? null; },
    setAttribute(name, value) { this.attributes.set(name, value); },
    removeAttribute(name) { this.attributes.delete(name); },
    focus() { this.focused = true; },
  });
  const dialog = target(), frame = target(), viewport = target(), closeButton = target(), minimizeButton=target(), endButton=target(), restoreButton=target(), memberChoice=target(), opener = target(), view = target();
  const fullscreenButton = target(), landscapeButton = target();
  fullscreenButton.querySelector = () => null;
  Object.assign(view, { innerWidth: 390, innerHeight: 844, screen: { orientation: options.orientation || {} } });
  const callbacks = new Map();let serial=0;
  Object.assign(view, {requestAnimationFrame(callback) { callbacks.set(++serial,callback);return serial; },cancelAnimationFrame(id) { callbacks.delete(id); }});
  view.location = { search };
  viewport.clientWidth=960;viewport.clientHeight=600;
  dialog.showModal = () => { dialog.open = true;dialog.modal=true; };
  dialog.show = () => { dialog.open = true;dialog.modal=false; };
  dialog.close = () => { dialog.open = false;dialog.modal=false; };
  dialog.querySelector = (selector) => ({"[data-member-brawl-frame]":frame,"[data-member-brawl-viewport]":viewport,"[data-member-brawl-close]":closeButton,"[data-member-brawl-minimize]":minimizeButton,"[data-member-brawl-end]":endButton,"[data-member-brawl-fullscreen]":fullscreenButton,"[data-member-brawl-landscape]":landscapeButton})[selector];
  memberChoice.dataset.gameSelect='members';
  dialog.querySelectorAll=selector=>selector==='[data-member-brawl-restore]'?[restoreButton]:selector==='[data-game-select]'?[memberChoice]:[];
  let observer;
  class Observer { constructor(callback) {observer=this;this.callback=callback;}observe(node) {this.observed=node;}disconnect() {this.disconnected=true;} }
  const root={body:{style:{overflow:"auto"}},querySelector:()=>dialog,querySelectorAll:()=>[opener]};
  root.documentElement = options.fullscreen || {};
  if (options.fullscreen) options.fullscreen.root = root;
  const controller=initMemberBrawlDialog({root,view,ResizeObserverClass:Observer});
  const flush=()=>{for(const[id,callback]of callbacks){callbacks.delete(id);callback();}};
  return {fullscreenButton,landscapeButton,root,dialog,frame,viewport,closeButton,minimizeButton,endButton,restoreButton,opener,memberChoice,view,controller,flush,observer};
}

test("opening is lazy; minimizing and restoring retain the same game viewport and release page scrolling", () => {
  const f=fixture();assert.equal(f.frame.getAttribute("src"),null);
  f.controller.open({currentTarget:f.opener});f.memberChoice.listeners.get("click")({currentTarget:f.memberChoice});f.flush();
  assert.equal(f.frame.getAttribute("src"),"./member-brawl.html");assert.equal(f.dialog.modal,true);
  assert.equal(f.root.body.style.overflow,"hidden");assert.equal(f.frame.style.transform,"none");
  f.frame.attributes.set("retained-match","one");
  f.controller.minimize();f.viewport.clientWidth=320;f.observer.callback();f.flush();
  assert.equal(f.dialog.dataset.windowState,"docked");assert.equal(f.dialog.open,true);assert.equal(f.dialog.modal,false);
  assert.equal(f.root.body.style.overflow,"auto");assert.equal(f.opener.focused,true);
  assert.equal(f.frame.getAttribute("src"),"./member-brawl.html");assert.equal(f.frame.style.width,"960px");assert.equal(f.frame.style.height,"600px");
  assert.equal(f.frame.inert,true);assert.match(f.frame.style.transform,/scale\(0\.3333/);
  f.viewport.clientWidth=960;f.controller.open({currentTarget:f.restoreButton});f.flush();
  assert.equal(f.dialog.dataset.windowState,"expanded");assert.equal(f.frame.getAttribute("retained-match"),"one");
  assert.equal(f.frame.style.transform,"none");assert.equal(f.frame.inert,false);
});

test("the dedicated link opens only the chooser once and keeps ordinary visits lazy", () => {
  for (const search of ["", "?open=ships", "?games=1"]) {
    const f = fixture(search);
    assert.equal(f.dialog.dataset.windowState, "closed");
    assert.equal(f.frame.getAttribute("src"), null);
    assert.equal(f.root.body.style.overflow, "auto");
    f.controller.cleanup();
  }
  const f = fixture("?open=games");
  f.flush();
  assert.equal(f.dialog.dataset.windowState, "expanded");
  assert.equal(f.dialog.modal, true);
  assert.equal(f.dialog.dataset.activeGame, "");
  assert.equal(f.frame.getAttribute("src"), null);
  assert.equal(f.root.body.style.overflow, "hidden");
  assert.equal(f.memberChoice.focused, true);
  f.controller.close();
  f.view.listeners.get("resize")();
  f.flush();
  assert.equal(f.dialog.dataset.windowState, "closed");
  assert.equal(f.root.body.style.overflow, "auto");
  f.controller.cleanup();
  assert.equal(f.observer.disconnected, true);
  assert.equal(f.view.listeners.size, 0);
});

test("large close and Escape minimize, while ending the docked window unloads it and permits a new lazy session", () => {
  const f=fixture();f.controller.open({currentTarget:f.opener});f.memberChoice.listeners.get("click")({currentTarget:f.memberChoice});f.flush();
  f.closeButton.listeners.get("click")();assert.equal(f.dialog.dataset.windowState,"docked");
  f.restoreButton.listeners.get("click")();f.flush();let prevented=false;
  f.dialog.listeners.get("cancel")({preventDefault(){prevented=true;}});
  assert.equal(prevented,true);assert.equal(f.dialog.dataset.windowState,"docked");
  f.endButton.listeners.get("click")();assert.equal(f.dialog.open,false);assert.equal(f.dialog.dataset.windowState,"closed");
  assert.equal(f.frame.getAttribute("src"),null);assert.equal(f.root.body.style.overflow,"auto");
  f.controller.open({currentTarget:f.opener});f.memberChoice.listeners.get("click")({currentTarget:f.memberChoice});f.flush();assert.equal(f.dialog.modal,true);assert.equal(f.frame.getAttribute("src"),"./member-brawl.html");
  f.controller.open({currentTarget:f.opener});f.controller.close();assert.equal(f.root.body.style.overflow,"auto");
});

test("cleanup unloads a docked game and removes all owned listeners, observer and pending fit work", () => {
  const f=fixture();f.controller.open({currentTarget:f.opener});f.memberChoice.listeners.get("click")({currentTarget:f.memberChoice});f.flush();f.controller.minimize();f.controller.requestFit();
  f.controller.cleanup();f.flush();
  assert.equal(f.dialog.open,false);assert.equal(f.frame.getAttribute("src"),null);assert.equal(f.root.body.style.overflow,"auto");assert.equal(f.observer.disconnected,true);
  for(const t of [f.dialog,f.frame,f.opener,f.closeButton,f.minimizeButton,f.endButton,f.restoreButton,f.memberChoice,f.view]) assert.equal(t.listeners.size,0);
});

test("the game hub loads no game until selected and cannot keep a hidden battle alive", () => {
  const f=fixture();f.controller.open({currentTarget:f.opener});f.flush();
  assert.equal(f.frame.getAttribute('src'),null);
  assert.equal(f.dialog.dataset.activeGame,'');
  f.memberChoice.listeners.get('click')({currentTarget:f.memberChoice});f.flush();
  assert.equal(f.frame.getAttribute('src'),'./member-brawl.html');
  assert.equal(f.dialog.dataset.activeGame,'members');
  f.controller.close();
  f.controller.open({currentTarget:f.opener});f.flush();
  assert.equal(f.dialog.dataset.activeGame,'');
  assert.equal(f.frame.getAttribute('src'),null);
});


test("a phone without fullscreen or orientation lock gets landscape and restores its original window", async () => {
  const f = fixture();
  f.controller.open();
  await f.memberChoice.listeners.get("click")({ currentTarget: f.memberChoice });
  await f.landscapeButton.listeners.get("click")(); f.flush();
  assert.equal(f.dialog.dataset.landscapeRotated, "true");
  assert.equal(f.dialog.style["--game-landscape-width"], "844px");
  assert.equal(f.landscapeButton.getAttribute("aria-pressed"), "true");
  assert.equal(f.minimizeButton.hidden, true);
  f.view.innerWidth = 844; f.view.innerHeight = 390;
  f.view.listeners.get("resize")(); f.flush();
  assert.equal(f.dialog.dataset.landscapeRotated, "false");
  assert.equal(f.frame.getAttribute("src"), "./member-brawl.html");
  f.view.innerWidth = 390; f.view.innerHeight = 844;
  f.view.listeners.get("resize")(); f.flush();
  assert.equal(f.dialog.dataset.landscapeRotated, "true");
  await f.landscapeButton.listeners.get("click")();
  assert.equal(f.dialog.dataset.landscapeRotated, "false");
  assert.equal(f.dialog.dataset.windowMaximized, "false");
  assert.equal(f.landscapeButton.getAttribute("aria-pressed"), "false");
  assert.equal(f.dialog.style["--game-landscape-width"], undefined);
  f.controller.cleanup();
});

test("closing during a pending direction lock cannot reapply landscape or retain a native lock", async () => {
  let finish, unlocks = 0;
  const orientation = { lock: () => new Promise(resolve => { finish = resolve; }), unlock: () => unlocks++ };
  const fullscreen = { async requestFullscreen() { fullscreen.root.fullscreenElement = fullscreen; } };
  const f = fixture("", { orientation, fullscreen });
  f.root.exitFullscreen = async () => { f.root.fullscreenElement = null; };
  f.controller.open();
  await f.memberChoice.listeners.get("click")({ currentTarget: f.memberChoice });
  const pending = f.landscapeButton.listeners.get("click")();
  await Promise.resolve(); await Promise.resolve();
  f.controller.close();
  finish(); await pending;
  assert.equal(unlocks, 1);
  assert.equal(f.dialog.dataset.windowState, "closed");
  assert.equal(f.dialog.dataset.landscapeRotated, "false");
  assert.equal(f.frame.getAttribute("src"), null);
  f.controller.cleanup();
});

test("closing while fullscreen is pending exits the late fullscreen result", async () => {
  let finish;
  const fullscreen = { requestFullscreen() { return new Promise(resolve => { finish = () => { fullscreen.root.fullscreenElement = fullscreen; resolve(); }; }); } };
  const f = fixture("", { fullscreen });
  f.root.exitFullscreen = async () => { f.root.fullscreenElement = null; };
  f.controller.open();
  await f.memberChoice.listeners.get("click")({ currentTarget: f.memberChoice });
  const pending = f.landscapeButton.listeners.get("click")();
  f.controller.close();
  finish(); await pending;
  assert.equal(f.root.fullscreenElement, null);
  assert.equal(f.dialog.dataset.landscapeRotated, "false");
  f.controller.cleanup();
});


test("native landscape removes fallback rotation and unlocks on restoring the window", async () => {
  let locks = 0, unlocks = 0;
  let f;
  const orientation = { async lock(value) {
    assert.equal(value, "landscape"); locks++;
    f.view.innerWidth = 844; f.view.innerHeight = 390;
    f.view.listeners.get("resize")();
  }, unlock() { unlocks++; } };
  const fullscreen = { async requestFullscreen() { fullscreen.root.fullscreenElement = fullscreen; } };
  f = fixture("", { orientation, fullscreen });
  f.root.exitFullscreen = async () => { f.root.fullscreenElement = null; };
  f.controller.open();
  await f.memberChoice.listeners.get("click")({ currentTarget: f.memberChoice });
  await f.landscapeButton.listeners.get("click")();
  assert.equal(locks, 1);
  assert.equal(f.dialog.dataset.landscapeRotated, "false");
  assert.equal(f.landscapeButton.getAttribute("aria-pressed"), "true");
  await f.fullscreenButton.listeners.get("click")();
  assert.equal(unlocks, 1);
  assert.equal(f.dialog.dataset.windowMaximized, "false");
  assert.equal(f.landscapeButton.getAttribute("aria-pressed"), "false");
  f.controller.cleanup();
});
