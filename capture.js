(function () {
  const lukit = window.LukitSDK.createClient();
  const screenCanvas = document.getElementById("screenCanvas");
  const ctx = screenCanvas.getContext("2d", { willReadFrequently: true });
  const scrim = document.getElementById("scrim");
  const selBox = document.getElementById("selBox");
  const dimBadge = document.getElementById("dimBadge");
  const hud = document.getElementById("hud");
  const cancelBtn = document.getElementById("cancelBtn");
  const hintToast = document.getElementById("hintToast");

  let screenshotImg = null;
  let dragging = false;
  let start = { x: 0, y: 0 };
  let rect = { x: 0, y: 0, w: 0, h: 0 };

  function showHint(msg) {
    hintToast.textContent = msg;
    hintToast.classList.add("is-show");
    clearTimeout(showHint._t);
    showHint._t = setTimeout(() => hintToast.classList.remove("is-show"), 2000);
  }

  function closeSelf() {
    lukit.escape();
  }

  function positionHudForVirtualDesktop(meta) {
    if (!meta || meta.target !== "virtual" || !meta.bounds || !Array.isArray(meta.displays) || meta.displays.length < 2) {
      return;
    }
    const cursorDisplay = meta.displays.find((d) => d.isCursor) || meta.displays.find((d) => d.isPrimary) || meta.displays[0];
    if (!cursorDisplay || !cursorDisplay.bounds || !meta.bounds.width || !meta.bounds.height) return;

    const vb = meta.bounds;
    const db = cursorDisplay.bounds;
    const centerRatioX = (db.x - vb.x + db.width / 2) / vb.width;
    const topRatioY = (db.y - vb.y) / vb.height;

    const hudLeft = Math.round(centerRatioX * window.innerWidth);
    const hudTop = Math.round(topRatioY * window.innerHeight) + 18;
    hud.style.left = `${hudLeft}px`;
    hud.style.top = `${hudTop}px`;
    hintToast.style.left = `${hudLeft}px`;
  }

  async function initScreenImage() {
    try {
      let dataUrl = "";
      let meta = null;

      try {
        const metaBlob = await lukit.storage.readBlob("capture-meta.json");
        if (metaBlob && metaBlob.exists && metaBlob.base64) {
          const rawJson = new TextDecoder().decode(
            Uint8Array.from(atob(metaBlob.base64), (c) => c.charCodeAt(0))
          );
          const storedMeta = JSON.parse(rawJson);
          if (storedMeta && typeof storedMeta.ts === "number" && Date.now() - storedMeta.ts < 15000) {
            meta = storedMeta;
            const screenKey = storedMeta.screenKey || "capture-screen.png";
            const mime = storedMeta.mime || "image/png";
            const blob = await lukit.storage.readBlob(screenKey);
            if (blob && blob.exists && blob.base64) {
              dataUrl = `data:${mime};base64,${blob.base64}`;
            }
          }
        }
        await lukit.storage.deleteBlob("capture-meta.json").catch(() => {});
      } catch (_) {}

      // Direct launch via global shortcut (Alt+Shift+Q): capture cursor display natively
      if (!dataUrl) {
        const cap = await lukit.screen.capture({
          hideWindow: false,
          restoreWindow: false,
          target: "cursor",
        });
        dataUrl = cap.dataUrl || `data:image/png;base64,${cap.base64}`;
      }

      if (!dataUrl) {
        showHint("未能获取屏幕截图");
        return;
      }

      positionHudForVirtualDesktop(meta);

      const img = new Image();
      img.onload = () => {
        screenshotImg = img;
        screenCanvas.width = img.naturalWidth;
        screenCanvas.height = img.naturalHeight;
        ctx.drawImage(img, 0, 0);
      };
      img.src = dataUrl;
    } catch (_) {
      showHint("初始化截图失败");
    }
  }

  async function finalizeSelection() {
    if (!screenshotImg || rect.w < 12 || rect.h < 12) {
      selBox.classList.remove("is-visible");
      scrim.style.opacity = "1";
      return;
    }

    const scaleX = screenshotImg.naturalWidth / Math.max(1, window.innerWidth);
    const scaleY = screenshotImg.naturalHeight / Math.max(1, window.innerHeight);

    const sx = Math.max(0, Math.round(rect.x * scaleX));
    const sy = Math.max(0, Math.round(rect.y * scaleY));
    const sw = Math.min(screenshotImg.naturalWidth - sx, Math.max(1, Math.round(rect.w * scaleX)));
    const sh = Math.min(screenshotImg.naturalHeight - sy, Math.max(1, Math.round(rect.h * scaleY)));

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = sw;
    cropCanvas.height = sh;
    const cropCtx = cropCanvas.getContext("2d", { willReadFrequently: true });
    cropCtx.drawImage(screenshotImg, sx, sy, sw, sh, 0, 0, sw, sh);

    const imgData = cropCtx.getImageData(0, 0, sw, sh);
    const decoded = window.jsQR(imgData.data, sw, sh, { inversionAttempts: "attemptBoth" });

    if (!decoded || !decoded.data) {
      selBox.classList.remove("is-visible");
      scrim.style.opacity = "1";
      showHint("框选区域未检测到二维码，请重新框选");
      return;
    }

    const cropDataUrl = cropCanvas.toDataURL("image/png");
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const name = `屏幕截图_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`;

    try {
      await lukit.storage.writeBlob({ key: "capture-result.png", dataUrl: cropDataUrl });
      await lukit.invoke("window.openMain", {
        featureCode: "qrcode",
        route: "/captured",
        params: { ok: true, text: decoded.data, name },
        closeSelf: true,
      });
    } catch (_) {
      closeSelf();
    }
  }

  cancelBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    closeSelf();
  });

  window.addEventListener("mousedown", (e) => {
    if (e.target.closest("#hud")) return;
    dragging = true;
    start = { x: e.clientX, y: e.clientY };
    rect = { x: e.clientX, y: e.clientY, w: 0, h: 0 };
    scrim.style.opacity = "0";
    selBox.classList.add("is-visible");
    selBox.style.left = `${e.clientX}px`;
    selBox.style.top = `${e.clientY}px`;
    selBox.style.width = "0px";
    selBox.style.height = "0px";
    dimBadge.textContent = "0 × 0";
  });

  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const x = Math.min(start.x, e.clientX);
    const y = Math.min(start.y, e.clientY);
    const w = Math.abs(e.clientX - start.x);
    const h = Math.abs(e.clientY - start.y);
    rect = { x, y, w, h };
    selBox.style.left = `${x}px`;
    selBox.style.top = `${y}px`;
    selBox.style.width = `${w}px`;
    selBox.style.height = `${h}px`;
    dimBadge.textContent = `${Math.round(w)} × ${Math.round(h)}`;
  });

  window.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    finalizeSelection();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeSelf();
    }
  });

  initScreenImage();
})();
