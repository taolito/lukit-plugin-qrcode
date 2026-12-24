(function () {
  const URL_REGEX = /^(https?:\/\/[^\s/$.?#].[^\s]*|www\.[^\s/$.?#].[^\s]*)$/i;
  const lukit = window.LukitSDK.createClient();

  const state = {
    qrText: "",
    ecLevel: "M", // L | M | Q | H
    qrSourceMode: "empty", // "generated" | "parsed" | "empty"
    parsedSourceName: "",
    parsedImageDataUrl: "",
    parsedStatus: "idle", // "idle" | "ok" | "error"
    capturing: false,
  };

  const el = {
    root: document.getElementById("pluginRoot"),
    contentTypeBadge: document.getElementById("contentTypeBadge"),
    charCounter: document.getElementById("charCounter"),
    qrTextarea: document.getElementById("qrTextarea"),
    copyTextBtn: document.getElementById("copyTextBtn"),
    openUrlBtn: document.getElementById("openUrlBtn"),
    clearTextBtn: document.getElementById("clearTextBtn"),
    bridgeBadge: document.getElementById("bridgeBadge"),
    qrStateBadge: document.getElementById("qrStateBadge"),
    ecLevelGroup: document.getElementById("ecLevelGroup"),
    qrDropStage: document.getElementById("qrDropStage"),
    qrFrame: document.getElementById("qrFrame"),
    qrCanvas: document.getElementById("qrCanvas"),
    parsedPreviewImg: document.getElementById("parsedPreviewImg"),
    qrEmptyState: document.getElementById("qrEmptyState"),
    sourceFileTag: document.getElementById("sourceFileTag"),
    sourceFileName: document.getElementById("sourceFileName"),
    copyQrImgBtn: document.getElementById("copyQrImgBtn"),
    downloadQrBtn: document.getElementById("downloadQrBtn"),
    captureQrBtn: document.getElementById("captureQrBtn"),
    toastStack: document.getElementById("toastStack"),
  };

  // ==================== UTILITIES ====================
  function showToast(message, tone = "info") {
    const toast = document.createElement("div");
    toast.className = "fluent-toast" + (tone !== "info" ? ` is-${tone}` : "");
    toast.textContent = message;
    el.toastStack.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(4px)";
      toast.style.transition = "opacity 150ms ease, transform 150ms ease";
      setTimeout(() => toast.remove(), 160);
    }, 2200);
  }

  function normalizeUrl(text) {
    const trimmed = String(text || "").trim();
    if (!URL_REGEX.test(trimmed)) return null;
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  }

  function detectContentType(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed) return { label: "待输入", kind: "empty", url: null };
    const url = normalizeUrl(trimmed);
    if (url) return { label: "链接", kind: "url", url };
    if (/^WIFI:/i.test(trimmed)) return { label: "Wi-Fi", kind: "wifi", url: null };
    if (/^mailto:/i.test(trimmed)) return { label: "邮箱", kind: "mail", url: null };
    return { label: "纯文本", kind: "text", url: null };
  }

  function pulseBridge(direction) {
    el.bridgeBadge.classList.remove("is-pulse-right", "is-pulse-left");
    void el.bridgeBadge.offsetWidth;
    el.bridgeBadge.classList.add(direction === "left" ? "is-pulse-left" : "is-pulse-right");
    clearTimeout(pulseBridge._t);
    pulseBridge._t = setTimeout(() => {
      el.bridgeBadge.classList.remove("is-pulse-right", "is-pulse-left");
    }, 480);
  }

  function guessMimeFromName(name) {
    const lower = String(name || "").toLowerCase();
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".gif")) return "image/gif";
    if (lower.endsWith(".bmp")) return "image/bmp";
    return "image/png";
  }

  // ==================== QR ENCODE & DECODE ====================
  function encodeTextToQrCanvas(text, canvas, ecLevel = "M", size = 240, quietModules = 0) {
    const ctx = canvas.getContext("2d");
    if (!text) {
      canvas.width = size;
      canvas.height = size;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, size, size);
      return false;
    }

    try {
      const utf8Bytes = new TextEncoder().encode(text);
      let binaryStr = "";
      for (let i = 0; i < utf8Bytes.length; i += 1) {
        binaryStr += String.fromCharCode(utf8Bytes[i]);
      }
      const qr = window.qrcode(0, ecLevel);
      qr.addData(binaryStr, "Byte");
      qr.make();

      const count = qr.getModuleCount();
      const quiet = Math.max(0, quietModules);
      const total = count + quiet * 2;
      const cell = Math.max(1, Math.floor(size / total));
      const finalSize = cell * total;
      const offset = cell * quiet;

      canvas.width = finalSize;
      canvas.height = finalSize;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, finalSize, finalSize);

      ctx.fillStyle = "#11161F";
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(offset + c * cell, offset + r * cell, cell, cell);
          }
        }
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function decodeImageDataUrl(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve({ ok: false, text: "" });
          return;
        }
        if (w > maxDim || h > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        const off = document.createElement("canvas");
        off.width = w;
        off.height = h;
        const ctx = off.getContext("2d", { willReadFrequently: true });
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);

        const res = window.jsQR(imgData.data, w, h, { inversionAttempts: "attemptBoth" });
        if (res && res.data) {
          resolve({ ok: true, text: res.data });
          return;
        }
        resolve({ ok: false, text: "" });
      };
      img.onerror = () => resolve({ ok: false, text: "" });
      img.src = dataUrl;
    });
  }

  async function parseImageDataUrl(dataUrl, fileName) {
    state.parsedSourceName = fileName || "图片";
    state.parsedImageDataUrl = dataUrl;
    const res = await decodeImageDataUrl(dataUrl);

    if (res.ok) {
      state.qrText = res.text;
      state.qrSourceMode = "parsed";
      state.parsedStatus = "ok";
      render();
      pulseBridge("left");
      showToast("二维码解析成功", "success");
      return true;
    }

    state.qrSourceMode = "parsed";
    state.parsedStatus = "error";
    render();
    showToast("未在图片中识别到有效二维码", "danger");
    return false;
  }

  function handleDroppedFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      showToast("请选择 PNG / JPG / WebP 等图片文件", "warn");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (dataUrl) parseImageDataUrl(dataUrl, file.name);
    };
    reader.readAsDataURL(file);
  }

  // ==================== RENDER ====================
  function render() {
    if (el.qrTextarea.value !== state.qrText) {
      el.qrTextarea.value = state.qrText;
    }

    const text = state.qrText;
    const typeInfo = detectContentType(text);
    el.charCounter.textContent = `${text.length} 字符`;

    el.contentTypeBadge.textContent = typeInfo.label;
    el.contentTypeBadge.className = "status-pill " + (
      typeInfo.kind === "url" ? "is-accent" :
      typeInfo.kind === "wifi" ? "is-success" :
      typeInfo.kind === "empty" ? "is-warn" : "is-accent"
    );

    el.openUrlBtn.style.display = typeInfo.url ? "inline-flex" : "none";
    el.copyTextBtn.disabled = !text.trim();
    el.clearTextBtn.disabled = !text.trim() && state.qrSourceMode !== "parsed";

    el.ecLevelGroup.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.ec === state.ecLevel);
    });

    if (state.qrSourceMode === "parsed" && state.parsedImageDataUrl) {
      el.qrFrame.style.display = "flex";
      el.qrEmptyState.style.display = "none";
      el.qrCanvas.style.display = "none";
      el.parsedPreviewImg.style.display = "block";
      el.parsedPreviewImg.src = state.parsedImageDataUrl;

      if (state.parsedSourceName) {
        el.sourceFileTag.style.display = "inline-flex";
        el.sourceFileName.textContent = state.parsedSourceName;
      } else {
        el.sourceFileTag.style.display = "none";
      }

      el.qrStateBadge.style.display = "inline-flex";
      if (state.parsedStatus === "ok") {
        el.qrStateBadge.textContent = "解析成功";
        el.qrStateBadge.className = "status-pill is-success";
      } else {
        el.qrStateBadge.textContent = "未识别到码";
        el.qrStateBadge.className = "status-pill is-danger";
      }
      el.copyQrImgBtn.disabled = false;
      el.downloadQrBtn.disabled = false;
    } else if (text.trim()) {
      el.qrFrame.style.display = "flex";
      el.qrEmptyState.style.display = "none";
      el.parsedPreviewImg.style.display = "none";
      el.qrCanvas.style.display = "block";
      el.sourceFileTag.style.display = "none";
      el.qrStateBadge.style.display = "none";

      const ok = encodeTextToQrCanvas(text, el.qrCanvas, state.ecLevel, 240);
      if (!ok) {
        el.qrStateBadge.style.display = "inline-flex";
        el.qrStateBadge.textContent = "内容过长";
        el.qrStateBadge.className = "status-pill is-warn";
      }
      el.copyQrImgBtn.disabled = !ok;
      el.downloadQrBtn.disabled = !ok;
    } else {
      el.qrFrame.style.display = "none";
      el.qrEmptyState.style.display = "flex";
      el.sourceFileTag.style.display = "none";
      el.qrStateBadge.style.display = "none";
      el.copyQrImgBtn.disabled = true;
      el.downloadQrBtn.disabled = true;
    }
  }

  // ==================== ACTIONS ====================
  async function copyText() {
    if (!state.qrText.trim()) return;
    try {
      await lukit.clipboard.write(state.qrText);
      showToast("已复制文本", "success");
    } catch (_) {
      showToast("复制失败", "danger");
    }
  }

  async function openExternalUrl() {
    const url = normalizeUrl(state.qrText);
    if (!url) return;
    try {
      await lukit.shell.openExternal(url);
    } catch (_) {
      showToast("打开链接失败", "danger");
    }
  }

  function getExportPngDataUrl(size = 512) {
    if (state.qrSourceMode === "parsed" && state.parsedImageDataUrl) {
      if (state.parsedImageDataUrl.startsWith("data:image/png")) {
        return state.parsedImageDataUrl;
      }
      const img = el.parsedPreviewImg;
      if (img && img.naturalWidth > 0) {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext("2d").drawImage(img, 0, 0);
        return c.toDataURL("image/png");
      }
    }
    const c = document.createElement("canvas");
    if (!encodeTextToQrCanvas(state.qrText, c, state.ecLevel, size, 2)) return null;
    return c.toDataURL("image/png");
  }

  async function copyQrImage() {
    const pngDataUrl = getExportPngDataUrl(512);
    if (!pngDataUrl) return;
    try {
      await lukit.clipboard.writeImage({ dataUrl: pngDataUrl });
      showToast("已复制二维码图片", "success");
    } catch (_) {
      showToast("复制图片失败", "danger");
    }
  }

  async function saveQrPng() {
    const pngDataUrl = getExportPngDataUrl(512);
    if (!pngDataUrl) return;
    try {
      const res = await lukit.dialog.saveFile({
        title: "保存二维码图片",
        defaultName: `qrcode-${Date.now()}.png`,
        filters: [{ name: "PNG 图片", extensions: ["png"] }],
        dataUrl: pngDataUrl,
      });
      if (res && !res.canceled) {
        showToast("已保存 PNG 图片", "success");
      }
    } catch (_) {
      showToast("保存图片失败", "danger");
    }
  }

  async function pickLocalImage() {
    try {
      const res = await lukit.dialog.openFile({
        title: "选择二维码图片",
        filters: [{ name: "图片文件", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] }],
        readAs: "base64",
      });
      if (!res || res.canceled || !res.base64) return;
      const mime = guessMimeFromName(res.name || res.path);
      const dataUrl = res.base64.startsWith("data:") ? res.base64 : `data:${mime};base64,${res.base64}`;
      await parseImageDataUrl(dataUrl, res.name || "本地图片");
    } catch (_) {
      showToast("打开图片失败", "danger");
    }
  }

  function compressCaptureDataUrlIfNeeded(dataUrl) {
    // Lukit storage.writeBlob enforces a 10 MB per-blob cap; compress huge multi-4K screenshots to high-quality JPEG
    if (dataUrl.length <= 12 * 1024 * 1024) return Promise.resolve({ dataUrl, mime: "image/png" });
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext("2d").drawImage(img, 0, 0);
        resolve({ dataUrl: c.toDataURL("image/jpeg", 0.92), mime: "image/jpeg" });
      };
      img.onerror = () => resolve({ dataUrl, mime: "image/png" });
      img.src = dataUrl;
    });
  }

  async function startScreenCapture() {
    if (state.capturing) return;
    state.capturing = true;
    el.captureQrBtn.disabled = true;

    try {
      const cap = await lukit.screen.capture({
        hideWindow: true,
        restoreWindow: false,
        target: "virtual",
      });
      const rawDataUrl = cap.dataUrl || `data:image/png;base64,${cap.base64}`;
      const { dataUrl, mime } = await compressCaptureDataUrlIfNeeded(rawDataUrl);
      const screenKey = mime === "image/jpeg" ? "capture-screen.jpg" : "capture-screen.png";
      await lukit.storage.writeBlob({ key: screenKey, dataUrl });
      await lukit.storage.writeBlob({
        key: "capture-meta.json",
        text: JSON.stringify({
          ts: Date.now(),
          screenKey,
          mime,
          target: cap.target || "virtual",
          displayId: cap.displayId || null,
          scaleFactor: cap.scaleFactor || 1,
          bounds: cap.bounds || null,
          displays: cap.displays || [],
        }),
      });
      await lukit.window.open({
        pageId: "capture",
        display: cap.target === "virtual" ? "virtual" : (cap.displayId || "cursor"),
      });
    } catch (err) {
      await lukit.invoke("window.openMain", { featureCode: "qrcode" }).catch(() => {});
      showToast(err && err.message ? err.message : "启动截图失败", "danger");
    } finally {
      state.capturing = false;
      el.captureQrBtn.disabled = false;
    }
  }

  async function applyCapturedRouteResult(params) {
    if (!params) return;
    const text = typeof params.text === "string" ? params.text : "";
    const ok = Boolean(params.ok);
    const name = typeof params.name === "string" && params.name ? params.name : "屏幕截图.png";
    let cropDataUrl = "";
    try {
      const blob = await lukit.storage.readBlob("capture-result.png");
      if (blob && (blob.dataUrl || blob.base64)) {
        cropDataUrl = blob.dataUrl || `data:image/png;base64,${blob.base64}`;
      }
    } catch (_) {}

    state.parsedSourceName = name;
    state.parsedImageDataUrl = cropDataUrl;
    if (ok && text) {
      state.qrText = text;
      state.qrSourceMode = "parsed";
      state.parsedStatus = "ok";
      render();
      pulseBridge("left");
      showToast("截图二维码解析成功", "success");
    } else if (cropDataUrl) {
      await parseImageDataUrl(cropDataUrl, name);
    }
  }

  // ==================== DOM LISTENERS ====================
  el.qrTextarea.addEventListener("input", () => {
    state.qrText = el.qrTextarea.value;
    state.qrSourceMode = state.qrText.trim() ? "generated" : "empty";
    state.parsedStatus = "idle";
    render();
    if (state.qrText.trim()) pulseBridge("right");
  });

  el.copyTextBtn.addEventListener("click", copyText);
  el.openUrlBtn.addEventListener("click", openExternalUrl);
  el.clearTextBtn.addEventListener("click", () => {
    state.qrText = "";
    state.qrSourceMode = "empty";
    state.parsedImageDataUrl = "";
    state.parsedSourceName = "";
    state.parsedStatus = "idle";
    lukit.input.clear({ silent: true });
    render();
    el.qrTextarea.focus();
  });

  el.ecLevelGroup.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    state.ecLevel = btn.dataset.ec;
    if (state.qrText.trim()) {
      state.qrSourceMode = "generated";
      state.parsedStatus = "idle";
    }
    render();
  });

  el.copyQrImgBtn.addEventListener("click", copyQrImage);
  el.downloadQrBtn.addEventListener("click", saveQrPng);
  el.captureQrBtn.addEventListener("click", startScreenCapture);
  el.qrDropStage.addEventListener("click", pickLocalImage);

  // Drag & Drop image files anywhere on plugin
  let dragDepth = 0;
  ["dragenter", "dragover"].forEach((evt) => {
    el.root.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (evt === "dragenter") dragDepth += 1;
      el.root.classList.add("is-drag-over");
      el.qrDropStage.classList.add("is-drag-active");
    });
  });

  ["dragleave", "drop"].forEach((evt) => {
    el.root.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (evt === "dragleave") {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth > 0) return;
      } else {
        dragDepth = 0;
      }
      el.root.classList.remove("is-drag-over");
      el.qrDropStage.classList.remove("is-drag-active");
      if (evt === "drop" && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        handleDroppedFile(e.dataTransfer.files[0]);
      }
    });
  });

  // Ctrl+V paste image directly inside plugin
  window.addEventListener("paste", async (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (items) {
      for (let i = 0; i < items.length; i += 1) {
        if (items[i].type.startsWith("image/")) {
          e.preventDefault();
          const file = items[i].getAsFile();
          if (file) handleDroppedFile(file);
          return;
        }
      }
    }
    if (document.activeElement !== el.qrTextarea) {
      try {
        const img = await lukit.clipboard.readImage();
        if (img && (img.dataUrl || img.base64)) {
          e.preventDefault();
          const url = img.dataUrl || `data:image/png;base64,${img.base64}`;
          await parseImageDataUrl(url, "剪贴板图片.png");
        }
      } catch (_) {}
    }
  });

  // ==================== LUKIT SDK v0.2.3 LIFECYCLE ====================
  lukit.theme.get().then((t) => {
    if (t && t.resolvedTheme) {
      document.documentElement.dataset.theme = t.resolvedTheme;
    }
  }).catch(() => {});

  lukit.onThemeChange((theme) => {
    if (theme && theme.resolvedTheme) {
      document.documentElement.dataset.theme = theme.resolvedTheme;
    }
  });

  lukit.window.observeAutoHeight(el.root, { minHeight: 300, maxHeight: 420 });
  lukit.input.configure({ debounceMs: 80, emitDuringComposition: false });

  lukit.onEnter(async (event) => {
    if (!event) return;

    if (event.route === "/captured" && event.params) {
      await applyCapturedRouteResult(event.params);
      return;
    }

    if (event.featureCode === "capture") {
      startScreenCapture();
      return;
    }

    const att = event.attachment;
    if (att && att.kind === "image") {
      if (att.dataUrl) {
        await parseImageDataUrl(att.dataUrl, "剪贴板图片.png");
        return;
      }
      if (att.filePath) {
        try {
          const fileData = await lukit.attachment.readFile({ path: att.filePath, readAs: "dataUrl" });
          if (fileData && fileData.dataUrl) {
            await parseImageDataUrl(fileData.dataUrl, fileData.name || "图片文件");
            return;
          }
        } catch (err) {
          showToast(err && err.message ? err.message : "读取图片附件失败", "danger");
          return;
        }
      }
    }

    if (att && att.kind === "files" && Array.isArray(att.files) && att.files.length > 0) {
      const first = att.files[0];
      try {
        const fileData = await lukit.attachment.readFile({ index: 0, readAs: "dataUrl" });
        if (fileData && fileData.dataUrl) {
          await parseImageDataUrl(fileData.dataUrl, fileData.name || first.name || "图片文件");
          return;
        }
      } catch (err) {
        showToast(err && err.message ? err.message : "读取图片文件失败", "danger");
      }
      return;
    }

    const initialText =
      (event.input && typeof event.input.value === "string" && event.input.value.trim()) ||
      (att && att.kind === "text" && typeof att.text === "string" ? att.text.trim() : "");

    if (initialText) {
      state.qrText = initialText;
      state.qrSourceMode = "generated";
      state.parsedStatus = "idle";
      render();
      pulseBridge("right");
    } else {
      render();
      el.qrTextarea.focus();
    }
  });

  lukit.onRouteChange(async ({ route, params }) => {
    if (route === "/captured" && params) {
      await applyCapturedRouteResult(params);
    }
  });

  lukit.onInput((value) => {
    const next = String(value || "");
    if (next === state.qrText) return;
    state.qrText = next;
    state.qrSourceMode = next.trim() ? "generated" : "empty";
    state.parsedStatus = "idle";
    render();
    if (next.trim()) pulseBridge("right");
  });

  render();
})();
