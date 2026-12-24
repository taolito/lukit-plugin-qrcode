(function () {
  const lukit = window.LukitSDK.createClient();
  const maskTop = document.getElementById("maskTop");
  const maskBottom = document.getElementById("maskBottom");
  const maskLeft = document.getElementById("maskLeft");
  const maskRight = document.getElementById("maskRight");
  const selBox = document.getElementById("selBox");
  const dimBadge = document.getElementById("dimBadge");
  const hud = document.getElementById("hud");
  const cancelBtn = document.getElementById("cancelBtn");

  let displaySnapshot = null;
  let dragging = false;
  let busy = false;
  let rafId = 0;
  let start = { x: 0, y: 0 };
  let rect = { x: 0, y: 0, w: 0, h: 0 };

  function closeSelf() {
    lukit.escape();
  }

  function resetMasks() {
    maskTop.style.cssText = "top:0;left:0;width:100vw;height:100vh;display:block;";
    maskBottom.style.display = "none";
    maskLeft.style.display = "none";
    maskRight.style.display = "none";
    selBox.classList.remove("is-visible");
  }

  function renderSelectionFrame() {
    rafId = 0;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const x = Math.max(0, Math.min(vw, Math.round(rect.x)));
    const y = Math.max(0, Math.min(vh, Math.round(rect.y)));
    const w = Math.max(0, Math.min(vw - x, Math.round(rect.w)));
    const h = Math.max(0, Math.min(vh - y, Math.round(rect.h)));
    const right = x + w;
    const bottom = y + h;

    maskTop.style.cssText = `top:0;left:0;width:${vw}px;height:${y}px;display:block;`;
    maskBottom.style.cssText = `top:${bottom}px;left:0;width:${vw}px;height:${Math.max(0, vh - bottom)}px;display:block;`;
    maskLeft.style.cssText = `top:${y}px;left:0;width:${x}px;height:${h}px;display:block;`;
    maskRight.style.cssText = `top:${y}px;left:${right}px;width:${Math.max(0, vw - right)}px;height:${h}px;display:block;`;

    selBox.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    selBox.style.width = `${w}px`;
    selBox.style.height = `${h}px`;
    dimBadge.textContent = `${w} × ${h}`;
  }

  function resolveOverlayBounds() {
    if (!displaySnapshot) {
      const dpr = window.devicePixelRatio || 1;
      return {
        x: 0,
        y: 0,
        width: Math.round(window.innerWidth * dpr),
        height: Math.round(window.innerHeight * dpr),
      };
    }

    const vb = displaySnapshot.virtualBounds;
    const displays = Array.isArray(displaySnapshot.displays) ? displaySnapshot.displays : [];
    const cursorDisplay =
      displays.find((d) => d.isCursor) ||
      displays.find((d) => d.id === displaySnapshot.cursorDisplayId) ||
      displays.find((d) => d.isPrimary) ||
      displays[0];

    if (displays.length <= 1) {
      return (cursorDisplay && cursorDisplay.bounds) || vb;
    }

    // Match whether this overlay spans the full virtual desktop or a single cursor display (e.g. shortcut launch)
    const dpr = window.devicePixelRatio || 1;
    const winPhysW = Math.round(window.innerWidth * dpr);
    const cursorW = cursorDisplay && cursorDisplay.bounds ? cursorDisplay.bounds.width : winPhysW;
    if (vb && Math.abs(winPhysW - vb.width) <= Math.abs(winPhysW - cursorW)) {
      return vb;
    }
    return (cursorDisplay && cursorDisplay.bounds) || vb;
  }

  function positionHud(snapshot) {
    if (!snapshot || !snapshot.virtualBounds || !Array.isArray(snapshot.displays) || snapshot.displays.length < 2) {
      hud.style.left = "50%";
      hud.style.top = "18px";
      return;
    }
    const overlayBounds = resolveOverlayBounds();
    const vb = snapshot.virtualBounds;
    if (!overlayBounds || overlayBounds.width !== vb.width) {
      hud.style.left = "50%";
      hud.style.top = "18px";
      return;
    }
    const cursorDisplay =
      snapshot.displays.find((d) => d.isCursor) ||
      snapshot.displays.find((d) => d.isPrimary) ||
      snapshot.displays[0];
    if (!cursorDisplay || !cursorDisplay.bounds || !vb.width || !vb.height) return;

    const db = cursorDisplay.bounds;
    const centerRatioX = (db.x - vb.x + db.width / 2) / vb.width;
    const topRatioY = (db.y - vb.y) / vb.height;
    hud.style.left = `${Math.round(centerRatioX * window.innerWidth)}px`;
    hud.style.top = `${Math.round(topRatioY * window.innerHeight) + 18}px`;
  }

  async function refreshDisplayLayout() {
    document.body.classList.remove("is-capturing");
    dragging = false;
    busy = false;
    resetMasks();
    try {
      displaySnapshot = await lukit.screen.listDisplays();
      positionHud(displaySnapshot);
    } catch (_) {
      displaySnapshot = null;
    }
  }

  function decodeDataUrl(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve({ ok: false, text: "" });
          return;
        }
        if (w > maxDim || h > maxDim) {
          const s = maxDim / Math.max(w, h);
          w = Math.round(w * s);
          h = Math.round(h * s);
        }
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const cctx = c.getContext("2d", { willReadFrequently: true });
        cctx.drawImage(img, 0, 0, w, h);
        const imgData = cctx.getImageData(0, 0, w, h);
        const res = window.jsQR(imgData.data, w, h, { inversionAttempts: "attemptBoth" });
        resolve(res && res.data ? { ok: true, text: res.data } : { ok: false, text: "" });
      };
      img.onerror = () => resolve({ ok: false, text: "" });
      img.src = dataUrl;
    });
  }

  async function finalizeSelection() {
    if (busy) return;
    if (rect.w < 12 || rect.h < 12) {
      resetMasks();
      return;
    }

    busy = true;
    // Hide all overlay visuals so transparent WebView exposes raw screen underneath
    document.body.classList.add("is-capturing");
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    try {
      const bounds = resolveOverlayBounds();
      const scaleX = bounds.width / Math.max(1, window.innerWidth);
      const scaleY = bounds.height / Math.max(1, window.innerHeight);

      const region = {
        x: Math.round(bounds.x + rect.x * scaleX),
        y: Math.round(bounds.y + rect.y * scaleY),
        width: Math.max(1, Math.round(rect.w * scaleX)),
        height: Math.max(1, Math.round(rect.h * scaleY)),
      };

      // Capture ONLY the selected small region (no 160ms hide sleep, no full-screen PNG encode!)
      const cap = await lukit.screen.capture({
        hideWindow: false,
        restoreWindow: false,
        region,
      });
      const dataUrl = cap.dataUrl || `data:image/png;base64,${cap.base64}`;
      const decoded = await decodeDataUrl(dataUrl);
      const now = new Date();
      const pad = (n) => String(n).padStart(2, "0");
      const name = `屏幕截图_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`;

      await lukit.storage.writeBlob({ key: "capture-result.png", dataUrl });
      if (!decoded.ok) {
        await lukit.invoke("window.openMain", {
          featureCode: "qrcode",
          route: "/captured",
          params: { ok: false, reason: "no-qr", name },
          closeSelf: true,
        });
        return;
      }

      await lukit.invoke("window.openMain", {
        featureCode: "qrcode",
        route: "/captured",
        params: { ok: true, text: decoded.data, name },
        closeSelf: true,
      });
    } catch (err) {
      await lukit.invoke("window.openMain", {
        featureCode: "qrcode",
        route: "/captured",
        params: { ok: false, reason: "error", message: err && err.message ? err.message : "截图解析失败" },
        closeSelf: true,
      }).catch(() => closeSelf());
    } finally {
      busy = false;
    }
  }

  cancelBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    closeSelf();
  });

  window.addEventListener("mousedown", (e) => {
    if (busy || e.button !== 0 || e.target.closest("#hud")) return;
    dragging = true;
    start = { x: e.clientX, y: e.clientY };
    rect = { x: e.clientX, y: e.clientY, w: 0, h: 0 };
    selBox.classList.add("is-visible");
    renderSelectionFrame();
  });

  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    rect = {
      x: Math.min(start.x, e.clientX),
      y: Math.min(start.y, e.clientY),
      w: Math.abs(e.clientX - start.x),
      h: Math.abs(e.clientY - start.y),
    };
    if (!rafId) {
      rafId = requestAnimationFrame(renderSelectionFrame);
    }
  });

  window.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
      renderSelectionFrame();
    }
    finalizeSelection();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeSelf();
    }
  });

  lukit.onLifecycle((evt) => {
    if (evt && evt.state === "shown") {
      refreshDisplayLayout();
    }
  });

  refreshDisplayLayout();
})();
