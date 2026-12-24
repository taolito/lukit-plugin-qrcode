(function () {
  const URL_REGEX = /^(https?:\/\/[^\s/$.?#].[^\s]*|www\.[^\s/$.?#].[^\s]*)$/i;
  const lukit = window.LukitSDK ? window.LukitSDK.createClient() : null;

  const state = {
    qrText: "",
    ecLevel: "M", // L | M | Q | H
    qrSourceMode: "empty", // "generated" | "parsed" | "empty"
    parsedSourceName: "",
    parsedImageDataUrl: "",
    parsedStatus: "idle", // "idle" | "ok" | "error" | "need-full"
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
    qrFileInput: document.getElementById("qrFileInput"),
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
  function encodeTextToQrCanvas(text, canvas, ecLevel = "M", size = 240) {
    const ctx = canvas.getContext("2d");
    canvas.width = size;
    canvas.height = size;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, size, size);
    if (!text || typeof window.qrcode !== "function") return false;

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
      const quiet = 2;
      const total = count + quiet * 2;
      const cell = Math.max(1, Math.floor(size / total));
      const drawSize = cell * count;
      const offset = Math.floor((size - drawSize) / 2);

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
        const maxDim = 1440;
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

        if (typeof window.jsQR === "function") {
          const res = window.jsQR(imgData.data, w, h, { inversionAttempts: "attemptBoth" });
          if (res && res.data) {
            resolve({ ok: true, text: res.data });
            return;
          }
        }
        resolve({ ok: false, text: "" });
      };
      img.onerror = () => resolve({ ok: false, text: "" });
      img.src = dataUrl;
    });
  }

  async function parseImageDataUrl(dataUrl, fileName, options = {}) {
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
    state.parsedStatus = options.fromThumbnail ? "need-full" : "error";
    render();
    if (options.fromThumbnail) {
      showToast("文件缩略图分辨率不足，请点击二维码区域选择原图或直接拖入", "warn");
    } else {
      showToast("未在图片中识别到有效二维码", "danger");
    }
    return false;
  }

  function handleLocalFile(file) {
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
      } else if (state.parsedStatus === "need-full") {
        el.qrStateBadge.textContent = "需原图";
        el.qrStateBadge.className = "status-pill is-warn";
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
      if (lukit) {
        await lukit.clipboard.write(state.qrText);
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(state.qrText);
      }
      showToast("已复制文本", "success");
    } catch (_) {
      showToast("复制失败", "danger");
    }
  }

  async function openExternalUrl() {
    const url = normalizeUrl(state.qrText);
    if (!url) return;
    try {
      if (lukit) {
        await lukit.shell.openExternal(url);
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    } catch (_) {
      showToast("打开链接失败", "danger");
    }
  }

  function getExportPngDataUrl(size = 512) {
    if (state.qrSourceMode === "parsed" && state.parsedImageDataUrl) {
      if (state.parsedImageDataUrl.startsWith("data:image/png")) {
        return state.parsedImageDataUrl;
      }
      // Convert non-PNG parsed image to PNG via canvas so clipboard.writeImage succeeds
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
    if (!encodeTextToQrCanvas(state.qrText, c, state.ecLevel, size)) return null;
    return c.toDataURL("image/png");
  }

  async function copyQrImage() {
    const pngDataUrl = getExportPngDataUrl(512);
    if (!pngDataUrl) return;
    try {
      if (lukit) {
        await lukit.clipboard.writeImage({ dataUrl: pngDataUrl });
        showToast("已复制二维码图片", "success");
        return;
      }
      const resp = await fetch(pngDataUrl);
      const blob = await resp.blob();
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        showToast("已复制二维码图片", "success");
      }
    } catch (_) {
      showToast("复制图片失败", "danger");
    }
  }

  async function saveQrPng() {
    const pngDataUrl = getExportPngDataUrl(512);
    if (!pngDataUrl) return;
    const defaultName = `qrcode-${Date.now()}.png`;
    try {
      if (lukit) {
        const res = await lukit.dialog.saveFile({
          title: "保存二维码图片",
          defaultName,
          filters: [{ name: "PNG 图片", extensions: ["png"] }],
          dataUrl: pngDataUrl,
        });
        if (res && !res.canceled) {
          showToast("已保存 PNG 图片", "success");
        }
        return;
      }
      const a = document.createElement("a");
      a.href = pngDataUrl;
      a.download = defaultName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast("已保存 PNG 图片", "success");
    } catch (_) {
      showToast("保存图片失败", "danger");
    }
  }

  async function pickLocalImage() {
    if (lukit) {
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
        return;
      } catch (_) {
        // Fallback to native HTML file input
      }
    }
    el.qrFileInput.click();
  }

  async function startScreenCapture() {
    if (!lukit) {
      showToast("请在 Lukit 客户端中使用截图解析", "warn");
      return;
    }
    if (state.capturing) return;
    state.capturing = true;
    el.captureQrBtn.disabled = true;

    try {
      // Capture current screen first (hide main launcher, do not restore yet), then open fullscreen-overlay selector
      const cap = await lukit.screen.capture({ hideWindow: true, restoreWindow: false });
      const dataUrl = cap && (cap.dataUrl || (cap.base64 ? `data:image/png;base64,${cap.base64}` : ""));
      if (!dataUrl) {
        throw new Error("未获取到屏幕截图数据");
      }
      await lukit.storage.writeBlob({ key: "capture-screen.png", dataUrl });
      await lukit.window.open({ pageId: "capture" });
    } catch (err) {
      showToast(err && err.message ? err.message : "启动截图失败", "danger");
    } finally {
      state.capturing = false;
      el.captureQrBtn.disabled = false;
    }
  }

  async function applyCapturedRouteResult(params) {
    if (!lukit || !params) return;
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
    if (lukit && lukit.input) lukit.input.clear({ silent: true });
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

  el.qrFileInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) handleLocalFile(file);
    el.qrFileInput.value = "";
  });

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
        handleLocalFile(e.dataTransfer.files[0]);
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
          if (file) handleLocalFile(file);
          return;
        }
      }
    }
    // Fallback: if focused outside textarea and clipboard has native image in Lukit
    if (document.activeElement !== el.qrTextarea && lukit) {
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

  // ==================== LUKIT SDK v0.2.0 LIFECYCLE ====================
  if (lukit) {
    // Sync theme
    lukit.theme.get().then((t) => {
      if (t && t.resolvedTheme) {
        document.documentElement.dataset.theme = t.resolvedTheme;
      } else if (t && t.theme) {
        document.documentElement.dataset.theme = t.theme;
      }
    }).catch(() => {});

    lukit.onThemeChange((theme) => {
      if (theme && theme.resolvedTheme) {
        document.documentElement.dataset.theme = theme.resolvedTheme;
      }
    });

    // Auto-height fit
    if (lukit.window && typeof lukit.window.observeAutoHeight === "function") {
      lukit.window.observeAutoHeight(el.root, { minHeight: 300, maxHeight: 420 });
    }

    // Configure host top search input
    if (lukit.input && typeof lukit.input.configure === "function") {
      lukit.input.configure({ debounceMs: 80, emitDuringComposition: false });
    }

    // Enter handler (handles URL match, image clipboard match, file match, and capture sub-feature)
    if (typeof lukit.onEnter === "function") {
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
        if (att && att.kind === "image" && att.dataUrl) {
          await parseImageDataUrl(att.dataUrl, "剪贴板图片.png");
          return;
        }

        if (att && att.kind === "files" && Array.isArray(att.files) && att.files.length > 0) {
          const first = att.files[0];
          if (att.previewDataUrl) {
            await parseImageDataUrl(att.previewDataUrl, first.name || "图片文件", { fromThumbnail: true });
          } else {
            state.parsedSourceName = first.name || "图片文件";
            state.qrSourceMode = "empty";
            render();
            showToast(`已匹配「${first.name}」，请点击二维码区域选择原图或直接拖入解析`, "warn");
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
    }

    // Route change (when capture.html sends decoded result back via window.openMain)
    if (typeof lukit.onRouteChange === "function") {
      lukit.onRouteChange(async ({ route, params }) => {
        if (route === "/captured" && params) {
          await applyCapturedRouteResult(params);
        }
      });
    }

    // Host search input live sync
    lukit.onInput((value) => {
      const next = String(value || "");
      if (next === state.qrText) return;
      state.qrText = next;
      state.qrSourceMode = next.trim() ? "generated" : "empty";
      state.parsedStatus = "idle";
      render();
      if (next.trim()) pulseBridge("right");
    });
  }

  render();
})();
