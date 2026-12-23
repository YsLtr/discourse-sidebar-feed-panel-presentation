/* Presentation interactions: site tabs, screenshot dialog, copy buttons, TOC. */
(() => {
  "use strict";

  const sites = [
    {
      id: "linuxdo",
      name: "LINUX DO",
      domain: "linux.do",
      tab: "tab-linuxdo",
      native: "assets/screenshots/linuxdo-native.webp",
      feed: "assets/screenshots/linuxdo-feed.webp",
      nativeAlt:
        "LINUX DO 开发调优分类页的截图。页面左侧显示 Discourse 原生侧边栏。",
      feedAlt:
        "LINUX DO 开发调优分类页的截图。页面左侧显示信息流面板，面板中包含排序、分类标签和话题列表。",
      note: "LINUX DO 的截图来自「开发调优」分类页。左侧原生侧边栏显示站点导航与分类，右侧信息流面板显示排序、分类标签和话题列表。",
    },
    {
      id: "meta",
      name: "Discourse Meta",
      domain: "meta.discourse.org",
      tab: "tab-meta",
      native: "assets/screenshots/meta-native.webp",
      feed: "assets/screenshots/meta-feed.webp",
      nativeAlt:
        "Discourse Meta 最新话题页的截图。页面左侧显示 Discourse 原生侧边栏。",
      feedAlt:
        "Discourse Meta 最新话题页的截图。页面左侧显示信息流面板，面板中包含排序、分类标签和话题列表。",
      note: "Discourse Meta 的截图来自最新话题页。原生侧边栏提供站点导航，信息流面板显示可排序的话题列表。",
    },
    {
      id: "openai",
      name: "OpenAI Community",
      domain: "community.openai.com",
      tab: "tab-openai",
      native: "assets/screenshots/openai-native.webp",
      feed: "assets/screenshots/openai-feed.webp",
      nativeAlt:
        "OpenAI Developer Community 首页的截图。页面左侧显示 Discourse 原生分类与标签导航。",
      feedAlt:
        "OpenAI Developer Community 首页的截图。页面左侧显示信息流面板，面板中包含排序、分类标签和话题列表。",
      note: "OpenAI Developer Community 的截图来自站点首页。信息流面板提供排序、分类标签与话题列表，主内容区保持原页面内容。",
    },
    {
      id: "chrultrabook",
      name: "Chrultrabook",
      domain: "forum.chrultrabook.com",
      tab: "tab-chrultrabook",
      native: "assets/screenshots/chrultrabook-native.webp",
      feed: "assets/screenshots/chrultrabook-feed.webp",
      nativeAlt:
        "Chrultrabook Forum 首页的截图。页面左侧显示 Discourse 原生导航。",
      feedAlt:
        "Chrultrabook Forum 首页的截图。页面左侧显示信息流面板，面板中包含最新活动话题。",
      note: "Chrultrabook Forum 的截图来自站点首页。信息流面板使用站点自己的导航分类，并显示最新活动话题。",
    },
  ];

  const tabs = [...document.querySelectorAll(".site-tab")];
  const panel = document.getElementById("showcase-panel");
  const nativeImg = document.getElementById("shot-native");
  const feedImg = document.getElementById("shot-feed");
  const siteNote = document.getElementById("site-note");
  const zoomLinks = [...document.querySelectorAll(".zoom-trigger")];
  const openLightbox = document.getElementById("open-lightbox");

  const dialog = document.getElementById("shot-dialog");
  const dialogTitle = document.getElementById("dialog-title");
  const dialogNative = document.getElementById("dialog-native");
  const dialogFeed = document.getElementById("dialog-feed");
  const dialogCount = document.getElementById("dialog-count");
  const dialogPrev = document.getElementById("dialog-prev");
  const dialogNext = document.getElementById("dialog-next");
  const toast = document.getElementById("toast");

  let current = 0;
  let toastTimer = 0;

  const wrap = (index) => (index + sites.length) % sites.length;

  function updateDialogContent() {
    const site = sites[current];
    dialogTitle.textContent = site.name;
    dialogNative.src = site.native;
    dialogNative.alt = site.nativeAlt;
    dialogFeed.src = site.feed;
    dialogFeed.alt = site.feedAlt;
    dialogCount.textContent = `${current + 1} / ${sites.length}`;
  }

  function selectSite(index, { focusTab = false } = {}) {
    const next = wrap(index);
    const site = sites[next];
    current = next;

    for (const tab of tabs) {
      const selected = tab.dataset.site === site.id;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }

    panel.setAttribute("aria-labelledby", site.tab);
    nativeImg.src = site.native;
    nativeImg.alt = site.nativeAlt;
    feedImg.src = site.feed;
    feedImg.alt = site.feedAlt;
    siteNote.textContent = site.note;

    for (const link of zoomLinks) {
      const kind = link.dataset.zoom;
      const src = kind === "native" ? site.native : site.feed;
      const alt = kind === "native" ? site.nativeAlt : site.feedAlt;
      link.href = src;
      link.setAttribute("aria-label", `放大查看 ${site.name} ${kind === "native" ? "原生侧边栏" : "信息流面板"}截图`);
      const img = link.querySelector("img");
      if (img) img.alt = alt;
    }

    updateDialogContent();
    if (focusTab) tabs[next].focus();
  }

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      const index = sites.findIndex((site) => site.id === tab.dataset.site);
      if (index >= 0) selectSite(index);
    });
  }

  const tabList = document.querySelector("[role='tablist']");
  if (tabList) {
    tabList.addEventListener("keydown", (event) => {
      const target = event.target.closest(".site-tab");
      if (!target) return;
      const from = sites.findIndex((site) => site.id === target.dataset.site);
      if (from < 0) return;
      let next = null;
      if (event.key === "ArrowRight") next = wrap(from + 1);
      if (event.key === "ArrowLeft") next = wrap(from - 1);
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = sites.length - 1;
      if (next === null) return;
      event.preventDefault();
      selectSite(next, { focusTab: true });
    });
  }

  /* Screenshot dialog ----------------------------------------------------- */
  let dialogOpen = false;

  function openImageViewer() {
    if (!dialog || dialog.open) return;
    updateDialogContent();
    dialogOpen = true;
    document.documentElement.classList.add("dialog-open");
    dialog.showModal();
  }

  for (const link of zoomLinks) {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      openImageViewer();
    });
  }

  if (openLightbox) {
    openLightbox.addEventListener("click", openImageViewer);
  }

  if (dialog) {
    dialog.addEventListener("close", () => {
      dialogOpen = false;
      document.documentElement.classList.remove("dialog-open");
    });

    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });

    const closeButton = dialog.querySelector("[data-dialog-close]");
    if (closeButton) closeButton.addEventListener("click", () => dialog.close());

    if (dialogPrev) {
      dialogPrev.addEventListener("click", () => selectSite(wrap(current - 1)));
    }
    if (dialogNext) {
      dialogNext.addEventListener("click", () => selectSite(wrap(current + 1)));
    }

    dialog.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        selectSite(wrap(current - 1));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        selectSite(wrap(current + 1));
      }
    });
  }

  /* Copy buttons ----------------------------------------------------------- */
  function fallbackCopy(text) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    textarea.remove();
    return ok;
  }

  function showToast(message) {
    if (!toast) return;
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("show");
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("show");
    }, 2200);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        showToast("已复制到剪贴板");
        return;
      }
    } catch {
      /* fall through to the legacy path */
    }
    if (fallbackCopy(text)) showToast("已复制到剪贴板");
    else showToast("复制失败，请手动选择链接复制");
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-copy]");
    if (!button) return;
    event.preventDefault();
    copyText(button.getAttribute("data-copy") || "");
  });

  /* Mobile menu ------------------------------------------------------------ */
  const mobileMenu = document.querySelector(".mobile-menu");
  if (mobileMenu) {
    mobileMenu.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => mobileMenu.removeAttribute("open"));
    });
    document.addEventListener("click", (event) => {
      if (mobileMenu.hasAttribute("open") && !mobileMenu.contains(event.target)) {
        mobileMenu.removeAttribute("open");
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && mobileMenu.hasAttribute("open")) {
        mobileMenu.removeAttribute("open");
        mobileMenu.querySelector("summary")?.focus();
      }
    });
  }

  /* Table of contents ------------------------------------------------------ */
  const tocLinks = [...document.querySelectorAll(".toc-link")];
  const tocTargets = tocLinks
    .map((link) => ({
      link,
      target: document.querySelector(link.getAttribute("href") || ""),
    }))
    .filter((item) => item.target);

  let tocFrame = 0;
  function syncToc() {
    tocFrame = 0;
    let active = null;
    for (const item of tocTargets) {
      const top = item.target.getBoundingClientRect().top;
      if (top <= 110) active = item;
    }
    for (const item of tocTargets) {
      item.link.classList.toggle("active", item === active);
      if (item === active) item.link.setAttribute("aria-current", "true");
      else item.link.removeAttribute("aria-current");
    }
  }

  function scheduleToc() {
    if (tocFrame) return;
    tocFrame = window.requestAnimationFrame(syncToc);
  }

  window.addEventListener("scroll", scheduleToc, { passive: true });
  window.addEventListener("resize", scheduleToc, { passive: true });

  selectSite(0);
  syncToc();
})();
