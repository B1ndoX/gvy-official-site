import {initGameCardPreviews} from './game-card-previews.js';
import {createShipGameCache} from './ship-game-cache.js';

export function initMemberBrawlDialog({
  root = globalThis.document,
  view = root?.defaultView || globalThis,
  ResizeObserverClass = view?.ResizeObserver,
  loadMembers = async () => { await import("./fleet-members.js"); return view.__gvyFleetRoster?.members; },
} = {}) {
  const dialog = root?.querySelector?.("[data-member-brawl-dialog]");
  const frame = dialog?.querySelector?.("[data-member-brawl-frame]");
  const viewport = dialog?.querySelector?.("[data-member-brawl-viewport]");
  const closeButton = dialog?.querySelector?.("[data-member-brawl-close]");
  const fullscreenButton = dialog?.querySelector?.("[data-member-brawl-fullscreen]");
  const landscapeButton = dialog?.querySelector?.("[data-member-brawl-landscape]");
  const minimizeButton = dialog?.querySelector?.("[data-member-brawl-minimize]");
  const endButton = dialog?.querySelector?.("[data-member-brawl-end]");
  const dockHint = dialog?.querySelector?.("[data-game-dock-hint]");
  const restorers = Array.from(dialog?.querySelectorAll?.("[data-member-brawl-restore]") || []);
  const openers = Array.from(root?.querySelectorAll?.("[data-member-brawl-open]") || []);
  const hub = dialog?.querySelector?.("[data-game-hub]");
  const homeLink = dialog?.querySelector?.("[data-game-home]");
  const toolbar = dialog?.querySelector?.("[data-game-toolbar]");
  const backButton = dialog?.querySelector?.("[data-game-back]");
  const title = dialog?.querySelector?.("[data-game-title]");
  const dockTitle = dialog?.querySelector?.("[data-game-dock-title]");
  const status = dialog?.querySelector?.("[data-game-status]");
  const choices = Array.from(dialog?.querySelectorAll?.("[data-game-select]") || []);
  const previews = Array.from(dialog?.querySelectorAll?.("[data-game-preview]") || []);
  const cachePanel=dialog?.querySelector?.('[data-ship-cache]');
  const cacheBar=dialog?.querySelector?.('[data-ship-cache-bar]');
  const cacheLabel=dialog?.querySelector?.('[data-ship-cache-label]');
  const cacheNote=dialog?.querySelector?.('[data-ship-cache-note]');
  if (!dialog || !frame || !viewport || !openers.length) return { cleanup() {} };

  const body = root.body;
  const smallScreen = view?.matchMedia?.("(max-width: 600px), (max-height: 440px) and (pointer: coarse)");
  const visualViewport = view?.visualViewport;
  const canDock = () => !landscapeRequested && activeGame !== "flight" && !smallScreen?.matches;
  let state = "closed", restoreFocus = null, previousBodyOverflow = "", scrollLocked = false;
  let fitFrame = 0, expandedWidth = 960, expandedHeight = 600;
  let activeGame = "", generation = 0, membersSent = false, shipMembers = null;
  const cardPreviews = initGameCardPreviews({
    root: dialog, view, isChooserOpen: () => state === "expanded" && !activeGame,
  });
  const names = { members: "舰队成员大乱斗", ships: "星际飞船大乱斗", flight: "像素飞行" };
  const shipCache=createShipGameCache({view,onProgress(data){
    if(cachePanel){cachePanel.hidden=false;cachePanel.dataset.state=data.type;}
    if(cacheBar){cacheBar.max=data.total||1;if(data.total)cacheBar.value=data.loaded;else cacheBar.removeAttribute('value');}
    if(cacheLabel)cacheLabel.textContent=data.type==='complete'?'飞船资源已缓存':data.type==='error'?data.message:data.total?`准备资源 ${Math.round(data.loaded/data.total*100)}% · ${data.loaded} / ${data.total}`:'正在检查本机游戏缓存…';
    if(cacheNote){cacheNote.hidden=data.type==='complete';cacheNote.textContent=data.firstLoad?'首次准备较久，之后优先读取本机缓存。':'正在补齐未缓存资源，已有资源直接读取。';}
  }});
  let windowMaximized=false, ownsFullscreen=false, fullscreenAttempt=0;
  let landscapeRequested = false, orientationLocked = false, landscapeAttempt = 0;
  const updateDismissControls = () => {
    const dockable = canDock();
    if (minimizeButton) minimizeButton.hidden = !dockable;
    if (dockHint) dockHint.hidden = !dockable;
    closeButton?.setAttribute("aria-label", dockable ? "收起战斗窗口" : "关闭游戏窗口");
    const closeTitle = activeGame ? "关闭窗口并结束对局" : "关闭游戏选择";
    closeButton?.setAttribute("title", dockable ? "收起到右下角，战斗继续" : closeTitle);
  };
  const updateGame = (game) => {
    activeGame = game;
    if(fullscreenButton)fullscreenButton.hidden=!game;
    dialog.dataset.activeGame = game;
    if (hub) hub.hidden = Boolean(game);
    cardPreviews.sync();
    if (toolbar) toolbar.hidden = !game;
    frame.hidden = !game;
    frame.title = names[game] || "舰队游戏";
    if (title) title.textContent = names[game] || "舰队大乱斗";
    if (dockTitle) dockTitle.textContent = names[game] || "舰队小游戏 · 选择游戏";
    dialog.setAttribute("aria-label", names[game] || "舰队小游戏 · 选择游戏");
    updateDismissControls();
  };
  const unloadGame = () => {
    generation++;
    membersSent = false;
    shipMembers = null;
    if (status) status.textContent = "";
    // One iframe owns one game. Navigation tears down its animation/WebGL
    // context; a hidden second simulation is never retained behind the hub.
    frame.removeAttribute("src");
    updateGame("");
  };
  const setState = (next) => {
    state = next;
    dialog.dataset.windowState = next;
    frame.inert = next === "docked";
    if (hub) hub.inert = next === "docked";
    cardPreviews.sync();
    if (next === "docked") frame.setAttribute("aria-hidden", "true");
    else frame.removeAttribute("aria-hidden");
    for (const opener of openers) opener.setAttribute("aria-expanded", String(next !== "closed"));
  };
  const unlockScroll = () => {
    if (scrollLocked && body?.style) body.style.overflow = previousBodyOverflow;
    scrollLocked = false;
  };
  const preserveFrameSize = () => {
    frame.style.width = expandedWidth + "px";
    frame.style.height = expandedHeight + "px";
  };
  const applyFit = () => {
    fitFrame = 0;
    if (state === "docked" && activeGame) {
      // A thumbnail keeps the existing game viewport. Docking must not resize
      // bodies, rebuild terrain or restart a match merely to show a small view.
      preserveFrameSize();
      const previewWidth = Math.max(1, viewport.clientWidth);
      const previewHeight = Math.max(1, viewport.clientHeight);
      let crop = { x: 0, y: 0, width: expandedWidth, height: expandedHeight };
      try {
        const stage = frame.contentDocument?.querySelector(".arena-stage")?.getBoundingClientRect();
        if (stage?.width && stage?.height) crop = stage;
      } catch { /* A loading document uses its existing whole-frame bounds. */ }
      // Fit the entire battlefield. Clip the iframe chrome before scaling so
      // the empty margins never reveal controls from the embedded game.
      const scale = Math.min(previewWidth / crop.width, previewHeight / crop.height);
      const x = (previewWidth - crop.width * scale) / 2 - crop.x * scale;
      const y = (previewHeight - crop.height * scale) / 2 - crop.y * scale;
      const bottom = Math.max(0, expandedHeight - crop.y - crop.height);
      const right = Math.max(0, expandedWidth - crop.x - crop.width);
      frame.style.clipPath = `inset(${crop.y}px ${right}px ${bottom}px ${crop.x}px)`;
      frame.style.transform = "translate(" + x + "px," + y + "px) scale(" + scale + ")";
    } else {
      frame.style.width = "100%";
      frame.style.height = "calc(100% - var(--game-window-toolbar-height))";
      frame.style.transform = "none";
      frame.style.clipPath = "";
      if (state === "expanded" && viewport.clientWidth && viewport.clientHeight) {
        expandedWidth = frame.clientWidth || viewport.clientWidth;
        expandedHeight = frame.clientHeight || viewport.clientHeight;
      }
    }
  };
  const requestFit = () => {
    if (fitFrame) view?.cancelAnimationFrame?.(fitFrame);
    fitFrame = view?.requestAnimationFrame?.(applyFit) || 0;
    if (!fitFrame) applyFit();
  };
  // Rotate the entire iframe owner, not a canvas inside it. The child receives
  // landscape layout dimensions and the browser maps touch coordinates into its
  // document, so each game's existing controls keep their own coordinate system.
  const updateLandscape = () => {
    const width = visualViewport?.width || view.innerWidth || 0;
    const height = visualViewport?.height || view.innerHeight || 0;
    const rotated = landscapeRequested && windowMaximized && height > width;
    dialog.dataset.landscapeRotated = String(rotated);
    if (rotated) {
      dialog.style.setProperty("--game-landscape-width", `${height}px`);
      dialog.style.setProperty("--game-landscape-height", `${width}px`);
      dialog.style.setProperty("--game-landscape-left", `${(visualViewport?.offsetLeft || 0) + width / 2}px`);
      dialog.style.setProperty("--game-landscape-top", `${(visualViewport?.offsetTop || 0) + height / 2}px`);
    } else {
      for (const name of ["width", "height", "left", "top"]) dialog.style.removeProperty(`--game-landscape-${name}`);
    }
    landscapeButton?.setAttribute("aria-pressed", String(landscapeRequested));
    landscapeButton?.setAttribute("aria-label", landscapeRequested ? "还原游戏方向" : "横屏");
    landscapeButton?.setAttribute("title", landscapeRequested ? "还原游戏方向" : "横屏切换");
  };
  const unlockLandscape = () => {
    ++landscapeAttempt;
    landscapeRequested = false;
    if (orientationLocked) {
      orientationLocked = false;
      try { view.screen?.orientation?.unlock?.(); } catch { /* Not supported. */ }
    }
    updateLandscape();
  };
  const setMaximized = (value) => {
    windowMaximized=value;
    updateLandscape();
    updateDismissControls();
    dialog.dataset.windowMaximized=String(value);
    fullscreenButton?.setAttribute("aria-pressed",String(value));
    fullscreenButton?.querySelector("svg path")?.setAttribute("d",value?"M8 8h12v12H8ZM4 16V4h12v4":"M5 5h14v14H5Z");
    fullscreenButton?.setAttribute("aria-label",value?"还原战斗窗口":"全屏战斗窗口");
    fullscreenButton?.setAttribute("title",value?"还原窗口":"全屏");
    requestFit();
  };
  const leaveFullscreen = () => {
    ++fullscreenAttempt;
    unlockLandscape();
    if(!windowMaximized && !ownsFullscreen)return;
    setMaximized(false);
    if(ownsFullscreen && root.fullscreenElement)void root.exitFullscreen?.().catch(()=>{});
    ownsFullscreen=false;
  };
  const toggleLandscape = async () => {
    if (state !== "expanded" || !activeGame) return;
    if (landscapeRequested) { leaveFullscreen(); return; }
    landscapeRequested = true;
    const attempt = ++landscapeAttempt;
    if (!windowMaximized) await toggleFullscreen();
    else { updateLandscape(); updateDismissControls(); requestFit(); }
    if (attempt !== landscapeAttempt || state !== "expanded" || !landscapeRequested) return;
    // Native locking is preferred where available. The rotated layout remains
    // usable if fullscreen/locking is absent, denied, or leaves the viewport
    // portrait. A real viewport rotation removes the CSS rotation automatically.
    const orientation = view.screen?.orientation;
    if (orientation?.lock && root.fullscreenElement) {
      try {
        await orientation.lock("landscape");
        if (attempt !== landscapeAttempt || !landscapeRequested) {
          // Do not undo a newer landscape request while this one was pending.
          if (!landscapeRequested) orientation.unlock?.();
          return;
        }
        orientationLocked = true;
      } catch { /* Keep the working landscape layout. */ }
    }
    updateLandscape(); requestFit();
  };
  const toggleFullscreen = async () => {
    if(state!=="expanded" || !activeGame)return;
    if(windowMaximized){leaveFullscreen();return;}
    const attempt = ++fullscreenAttempt;
    setMaximized(true);
    // A dialog cannot itself request Fullscreen; keep it in the top layer
    // above the fullscreen document. CSS expansion also works on mobile Safari.
    if(root.documentElement?.requestFullscreen && !root.fullscreenElement){
      try{await root.documentElement.requestFullscreen();ownsFullscreen=true;if(attempt!==fullscreenAttempt || state!=="expanded" || !windowMaximized)leaveFullscreen();}
      catch{/* Element fullscreen is unavailable: retain the expanded window. */}
    }
  };
  const onFullscreenChange = () => {
    if(ownsFullscreen && !root.fullscreenElement){ownsFullscreen=false;unlockLandscape();setMaximized(false);}
    requestFit();
  };
  const minimize = () => {
    if (state !== "expanded" || !canDock()) return;
    leaveFullscreen();
    expandedWidth = frame.clientWidth || viewport.clientWidth || expandedWidth;
    expandedHeight = frame.clientHeight || viewport.clientHeight || expandedHeight;
    // show() can flush layout before applyFit; freeze the live iframe first.
    if (activeGame) preserveFrameSize();
    setState("docked");
    dialog.close();
    dialog.show();
    unlockScroll();
    applyFit();
    restoreFocus?.focus?.({ preventScroll: true });
  };
  const close = () => {
    leaveFullscreen();
    shipCache.stop();
    setState("closed");
    if (homeLink) homeLink.hidden = true;
    if (dialog.open) dialog.close();
    unlockScroll();
    // Unloading the document runs the arena's pagehide cleanup and saves its
    // final local checkpoint. A later open starts a fresh lazy document.
    unloadGame();
    applyFit();
    restoreFocus?.focus?.({ preventScroll: true });
    restoreFocus = null;
  };
  const returnHome = (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    view.history.replaceState(view.history.state, "", homeLink.href);
    event.preventDefault();
    close();
    view.scrollTo({ top: 0, behavior: "instant" });
    root.querySelector(".fleet-brand")?.focus({ preventScroll: true });
  };
  const dismiss = () => { if (canDock()) minimize(); else close(); };
  const open = (event) => {
    if (state === "expanded") return;
    if (state === "closed") restoreFocus = event?.currentTarget || root.activeElement || null;
    for (const preview of previews) {
      if (!preview.getAttribute("src")) preview.setAttribute("src", preview.dataset.src);
    }
    void shipCache.prepare();
    if (dialog.open) dialog.close();
    previousBodyOverflow = body?.style?.overflow || "";
    if (body?.style) body.style.overflow = "hidden";
    scrollLocked = true;
    setState("expanded");
    dialog.showModal();
    applyFit(); requestFit();
    (activeGame ? backButton || minimizeButton : choices[0] || minimizeButton)?.focus?.({ preventScroll: true });
  };
  const chooseGame = async (event) => {
    const game = event.currentTarget.dataset.gameSelect;
    if (!(game in names) || state !== "expanded") return;
    const token = ++generation;
    if (status) status.textContent = game === "ships" ? "正在连接舰队成员…" : "";
    try {
      if (game === "ships") {
        // Load the same versioned roster used by game 1, only on selection.
        // No network polling, external RSI fetch or homepage preload.
        if(status)status.textContent='正在连接舰队成员…';
        const [members]=await Promise.all([loadMembers(),shipCache.ready()]);
        if (token !== generation || state === "closed") return;
        if (!Array.isArray(members) || members.length < 2 || members.length > 1000) throw new Error("舰队成员名单暂不可用，请稍后重试。");
        // Keep the game's 100-seat limit separate from the public roster.
        const participants = members.slice();
        if (participants.length > 100) {
          for (let seat = 0; seat < 100; seat++) {
            const pick = seat + Math.floor(Math.random() * (participants.length - seat));
            [participants[seat], participants[pick]] = [participants[pick], participants[seat]];
          }
          participants.length = 100;
        }
        shipMembers = participants.map(({ handle, name, avatar }) => ({ handle, name, avatar: new URL(avatar, root.baseURI).href }));
        shipCache.hold();
      }
      if (token !== generation) return;
      membersSent = false;
      updateGame(game);
      const routes = {
        members: "./member-brawl.html",
        ships: "/games/ship-battle/index.html?embed=1",
        flight: "/games/pixel-flight/index.html",
      };
      if (game === "flight") shipCache.hold();
      frame.setAttribute("src", routes[game]);
      if (status) status.textContent = "";
      applyFit(); requestFit();
      backButton?.focus?.({ preventScroll: true });
    } catch (error) {
      if (token === generation && status) status.textContent = error.message || "游戏连接失败，请重试。";
    }
  };
  const backToHub = () => {
    leaveFullscreen();
    const previous = activeGame;
    unloadGame();
    shipCache.resume();
    applyFit(); requestFit();
    choices.find((choice) => choice.dataset.gameSelect === previous)?.focus?.({ preventScroll: true });
  };
  const onMessage = (event) => {
    if (activeGame !== "ships" || event.origin !== view.location.origin || event.source !== frame.contentWindow) return;
    const data = event.data;
    if (data?.source !== "gvy.ship-battle" || data.version !== 1) return;
    if(data.type==='loading'){if(data.payload?.active)shipCache.hold();else shipCache.resume();return;}
    if(data.type==='ready')shipCache.resume();
    if (!["members-request", "ready"].includes(data.type) || membersSent || !shipMembers) return;
    membersSent = true;
    frame.contentWindow.postMessage({ source: "gvy.ship-battle", version: 1, type: "command", command: "set-members", members: shipMembers, firstLoad:shipCache.isFirstLoad() }, view.location.origin);
  };
  const onViewportResize = () => {
    updateLandscape();
    updateDismissControls();
    if (state === "docked" && !canDock()) open();
    else requestFit();
  };
  const onBackdropClick = (event) => { if (event.target === dialog && state === "expanded" && canDock()) minimize(); };
  const onCancel = (event) => { event.preventDefault(); dismiss(); };
  const onNativeClose = () => {
    // Internal close/show transitions still have an open dialog at this point.
    if (!dialog.open && state === "expanded") dismiss();
  };
  const observer = ResizeObserverClass ? new ResizeObserverClass(requestFit) : null;
  observer?.observe(viewport);
  for (const button of openers) button.addEventListener("click", open);
  for (const button of restorers) button.addEventListener("click", open);
  for (const button of choices) button.addEventListener("click", chooseGame);
  homeLink?.addEventListener("click", returnHome);
  backButton?.addEventListener("click", backToHub);
  closeButton?.addEventListener("click", dismiss);
  minimizeButton?.addEventListener("click", minimize);
  fullscreenButton?.addEventListener("click", toggleFullscreen);
  landscapeButton?.addEventListener("click", toggleLandscape);
  root.addEventListener?.("fullscreenchange",onFullscreenChange);
  visualViewport?.addEventListener?.("resize", onViewportResize, { passive: true });
  visualViewport?.addEventListener?.("scroll", onViewportResize, { passive: true });
  endButton?.addEventListener("click", close);
  frame.addEventListener("load", requestFit);
  dialog.addEventListener("click", onBackdropClick);
  dialog.addEventListener("cancel", onCancel);
  dialog.addEventListener("close", onNativeClose);
  view?.addEventListener?.("resize", onViewportResize, { passive: true });
  view?.addEventListener?.("message", onMessage);
  updateGame("");
  setState("closed");
  if (new URLSearchParams(view?.location?.search || "").get("open") === "games") {
    if (homeLink) homeLink.hidden = false;
    open();
  }

  return {
    open, close, minimize, requestFit,
    cleanup() {
      if (fitFrame) view?.cancelAnimationFrame?.(fitFrame);
      observer?.disconnect();
      for (const button of openers) button.removeEventListener("click", open);
      for (const button of restorers) button.removeEventListener("click", open);
      for (const button of choices) button.removeEventListener("click", chooseGame);
      homeLink?.removeEventListener("click", returnHome);
      backButton?.removeEventListener("click", backToHub);
      closeButton?.removeEventListener("click", dismiss);
      minimizeButton?.removeEventListener("click", minimize);
      fullscreenButton?.removeEventListener("click", toggleFullscreen);
      landscapeButton?.removeEventListener("click", toggleLandscape);
      root.removeEventListener?.("fullscreenchange",onFullscreenChange);
      endButton?.removeEventListener("click", close);
      frame.removeEventListener("load", requestFit);
      dialog.removeEventListener("click", onBackdropClick);
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("close", onNativeClose);
      view?.removeEventListener?.("resize", onViewportResize);
      view?.removeEventListener?.("message", onMessage);
      visualViewport?.removeEventListener?.("resize", onViewportResize);
      visualViewport?.removeEventListener?.("scroll", onViewportResize);
      close();
      shipCache.cleanup();
      cardPreviews.cleanup();
    },
  };
}
