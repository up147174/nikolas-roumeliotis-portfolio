/* ==========================================================================
   NIKOLAS ROUMELIOTIS — Unified Cinema & Digital Art Engine
   - Reactive Darkroom Canvas
   - Showreel 24fps Timecode & Bracket Controls
   - Work Gallery / Director Index Switcher, Filters, Hover Videos & Previews
   - Project Detail Renderer & Darkroom Lightbox
   - Scroll-Spy, Timeline Progress, Copy Email & Athens Live Clock
   ========================================================================== */

(function () {
  "use strict";

  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;
  const isFinePointer = window.matchMedia("(pointer: fine)").matches;

  /* 1. Reactive Darkroom Canvas */
  function initDarkroom() {
    const canvas = document.getElementById("darkroom-canvas");
    if (!canvas || prefersReducedMotion) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0, h = 0, tx = 0.6, ty = 0.35, cx = tx, cy = ty, t = 0, raf = null;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function draw() {
      t += 0.004;
      cx += (tx - cx) * 0.04;
      cy += (ty - cy) * 0.04;
      ctx.clearRect(0, 0, w, h);

      const g1 = ctx.createRadialGradient(
        cx * w, cy * h, 0,
        cx * w, cy * h, Math.max(w, h) * 0.55
      );
      g1.addColorStop(0, "rgba(209, 29, 36, 0.10)");
      g1.addColorStop(0.45, "rgba(110, 12, 18, 0.04)");
      g1.addColorStop(1, "rgba(5, 5, 6, 0)");
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, w, h);

      const ax = (0.25 + Math.sin(t * 0.75) * 0.15) * w;
      const ay = (0.78 + Math.cos(t * 0.6) * 0.12) * h;
      const g2 = ctx.createRadialGradient(ax, ay, 0, ax, ay, Math.max(w, h) * 0.45);
      g2.addColorStop(0, "rgba(236, 232, 225, 0.028)");
      g2.addColorStop(1, "rgba(5, 5, 6, 0)");
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, w, h);

      raf = requestAnimationFrame(draw);
    }

    resize();
    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("pointermove", (e) => {
      if (w && h) {
        tx = e.clientX / w;
        ty = e.clientY / h;
      }
    }, { passive: true });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden && raf) {
        cancelAnimationFrame(raf);
        raf = null;
      } else if (!document.hidden && !raf) {
        raf = requestAnimationFrame(draw);
      }
    });

    raf = requestAnimationFrame(draw);
  }

  /* 2. Showreel 24fps Timecode & Bracket Controls */
  function formatTC(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "00:00:00:00";
    const fps = 24;
    const total = Math.floor(sec * fps);
    const f = total % fps;
    const s = Math.floor(total / fps) % 60;
    const m = Math.floor(total / (fps * 60)) % 60;
    const h = Math.floor(total / (fps * 3600));
    const p = (n) => String(n).padStart(2, "0");
    return `${p(h)}:${p(m)}:${p(s)}:${p(f)}`;
  }

  function initShowreel() {
    const wrap = document.getElementById("reel-frame");
    const video = document.getElementById("showreel-video");
    const playBtn = document.getElementById("reel-play-btn");
    const muteBtn = document.getElementById("reel-mute-btn");
    const tcEl = document.getElementById("reel-timecode");
    const barEl = document.getElementById("reel-progress-fill");
    if (!wrap || !video) return;

    function sync() {
      if (playBtn) playBtn.textContent = video.paused ? "[ PLAY ]" : "[ PAUSE ]";
      if (muteBtn) muteBtn.textContent = video.muted ? "[ SOUND OFF ]" : "[ SOUND ON ]";
    }

    function togglePlay() {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
      sync();
    }

    function toggleMute(e) {
      if (e) e.stopPropagation();
      video.muted = !video.muted;
      sync();
    }

    wrap.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      togglePlay();
    });
    if (playBtn) playBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePlay(); });
    if (muteBtn) muteBtn.addEventListener("click", toggleMute);

    document.addEventListener("keydown", (e) => {
      if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.code === "Space") { e.preventDefault(); togglePlay(); }
      if (e.key === "m" || e.key === "M") toggleMute();
    });

    video.addEventListener("play", sync);
    video.addEventListener("pause", sync);
    video.addEventListener("timeupdate", () => {
      if (tcEl) tcEl.textContent = `TC ${formatTC(video.currentTime)}`;
      if (barEl && video.duration) {
        barEl.style.width = `${(video.currentTime / video.duration) * 100}%`;
      }
    });
    sync();
  }

  /* 3. Work Gallery / Director Index Switcher, Filters & Previews */
  function initWork() {
    const filterBtns = document.querySelectorAll("[data-filter]");
    const viewBtns = document.querySelectorAll("[data-view]");
    const collage = document.getElementById("collage-canvas");
    const indexList = document.getElementById("v2-index-list");
    const collageItems = document.querySelectorAll(".collage-item[data-category]");
    const divider = document.getElementById("generative-divider");
    const indexRows = document.querySelectorAll(".v2-index-row[data-category]");
    const floatPreview = document.getElementById("cursor-preview-float");
    const floatImg = floatPreview ? floatPreview.querySelector("img") : null;

    if (!filterBtns.length && !collageItems.length) return;

    filterBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const cat = btn.dataset.filter;
        filterBtns.forEach((b) => b.classList.toggle("is-active", b === btn));

        collageItems.forEach((item) => {
          const show = cat === "all" || item.dataset.category === cat;
          item.classList.toggle("is-hidden", !show);
        });
        if (divider) {
          divider.classList.toggle("is-hidden", cat === "selected");
        }
        indexRows.forEach((row) => {
          const show = cat === "all" || row.dataset.category === cat;
          row.classList.toggle("is-hidden", !show);
        });
      });
    });

    viewBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const view = btn.dataset.view;
        viewBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
        if (collage && indexList) {
          collage.classList.toggle("is-hidden", view === "index");
          indexList.classList.toggle("is-active", view === "index");
        }
      });
    });

    // Hover preview video on cards with data-preview-src
    if (!prefersReducedMotion && isFinePointer) {
      collageItems.forEach((item) => {
        const src = item.dataset.previewSrc;
        if (!src) return;
        let vid = null;
        item.addEventListener("mouseenter", () => {
          const media = item.querySelector(".collage-media");
          if (!media) return;
          if (!vid) {
            vid = document.createElement("video");
            vid.className = "collage-preview-video";
            vid.src = src;
            vid.muted = true;
            vid.loop = true;
            vid.playsInline = true;
            vid.addEventListener("canplay", () => vid.classList.add("is-ready"));
            media.appendChild(vid);
          }
          vid.play().catch(() => {});
        });
        item.addEventListener("mouseleave", () => {
          if (vid) {
            vid.pause();
            vid.classList.remove("is-ready");
          }
        });
      });
    }

    // Smooth clip-path reveal on scroll
    if (!prefersReducedMotion && "IntersectionObserver" in window) {
      const medias = document.querySelectorAll(".collage-media");
      medias.forEach((m) => m.classList.add("reveal-pending"));
      const revObs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.remove("reveal-pending");
              revObs.unobserve(entry.target);
            }
          });
        },
        { rootMargin: "0px 0px -6% 0px", threshold: 0.05 }
      );
      medias.forEach((m) => revObs.observe(m));
    }

    // Cursor-following floating image preview on Director Index rows
    if (floatPreview && floatImg && isFinePointer) {
      let fx = 0, fy = 0, tx = 0, ty = 0, active = false;

      function animateFloat() {
        if (active) {
          fx += (tx - fx) * 0.14;
          fy += (ty - fy) * 0.14;
          floatPreview.style.transform = `translate3d(${fx}px, ${fy}px, 0) translate(-50%, -50%)`;
        }
        requestAnimationFrame(animateFloat);
      }
      requestAnimationFrame(animateFloat);

      indexRows.forEach((row) => {
        row.addEventListener("mouseenter", (e) => {
          const src = row.dataset.image;
          if (!src) return;
          floatImg.src = src;
          floatImg.alt = row.dataset.title || "";
          tx = e.clientX + 120;
          ty = e.clientY - 20;
          if (!active) { fx = tx; fy = ty; }
          active = true;
          floatPreview.classList.add("is-visible");
        });
        row.addEventListener("pointermove", (e) => {
          tx = Math.min(window.innerWidth - 190, e.clientX + 130);
          ty = Math.max(120, Math.min(window.innerHeight - 120, e.clientY - 10));
        });
        row.addEventListener("mouseleave", () => {
          active = false;
          floatPreview.classList.remove("is-visible");
        });
      });
    }
  }

  /* 4. Project Detail Page Renderer & Lightbox */
  async function initProjectPage() {
    const root = document.getElementById("project-root");
    if (!root) return;

    const params = new URLSearchParams(window.location.search);
    const slug = params.get("film");

    try {
      const [projRes, videoRes] = await Promise.all([
        fetch("./content/projects.json"),
        fetch("./content/video.json"),
      ]);
      if (!projRes.ok) throw new Error("Failed to load projects");
      const projects = await projRes.json();
      const videoConfig = videoRes.ok ? await videoRes.json() : {};
      const libraryId = videoConfig.bunnyLibraryId || "789405";

      const index = projects.findIndex((p) => p.slug === slug);
      if (index === -1) {
        renderNotFound(root);
        return;
      }

      const project = projects[index];
      const nextProject = projects[(index + 1) % projects.length];

      document.title = `${project.title} — Nikolas Roumeliotis`;
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc && project.summary) {
        metaDesc.setAttribute("content", project.summary);
      }

      const categoryLabel =
        project.section === "ai-ads" ? "GENERATIVE CONTENT" : "SELECTED WORK";
      const metaLine = [project.year, project.role, project.format]
        .filter(Boolean)
        .join(" / ");

      const mediaHTML = project.bunnyVideoId
        ? `<iframe
             src="https://iframe.mediadelivery.net/embed/${libraryId}/${project.bunnyVideoId}?autoplay=false&loop=false&muted=false&preload=true&responsive=true"
             loading="lazy"
             title="${escapeHtml(project.title)} video player"
             allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
             allowfullscreen>
           </iframe>`
        : `<img src="${escapeHtml(project.image)}" alt="${escapeHtml(
            project.alt || project.title
          )}">`;

      const creditsHTML = (project.credits || [])
        .map(
          (c) => `
          <div class="credit-row">
            <dt class="mono">${escapeHtml(c.label)}</dt>
            <dd>${escapeHtml(c.value)}</dd>
          </div>`
        )
        .join("");

      const externalLinkHTML = project.originalUrl
        ? `<a class="editorial-link" href="${escapeHtml(
            project.originalUrl
          )}" target="_blank" rel="noopener noreferrer">
             ${escapeHtml(project.originalLinkLabel || "Watch external release")} ↗
           </a>`
        : "";

      const gallery = project.gallery || [];
      const galleryHTML = gallery.length
        ? `
        <section class="project-gallery-section" aria-label="Selected stills">
          <div class="section-kicker-row">
            <span class="mono">SELECTED STILLS (${String(gallery.length).padStart(2, "0")})</span>
            <span class="mono">CLICK TO INSPECT</span>
          </div>
          <div class="gallery-grid">
            ${gallery
              .map(
                (item, idx) => `
              <button type="button" class="gallery-item" data-lightbox-index="${idx}" aria-label="Open still ${
                  idx + 1
                }: ${escapeHtml(item.alt || project.title)}">
                <img src="${escapeHtml(item.image)}" alt="${escapeHtml(
                  item.alt || project.title
                )}" loading="lazy">
              </button>`
              )
              .join("")}
          </div>
        </section>`
        : "";

      const nextSectionTag =
        nextProject.section === "ai-ads" ? "GENERATIVE" : "SELECTED WORK";

      root.innerHTML = `
        <div class="project-back-bar">
          <a class="editorial-link" href="./index.html#work">← Back to Work</a>
          <span class="mono" style="color: var(--text-faint);">${categoryLabel} · ${String(
        index + 1
      ).padStart(2, "0")} / ${String(projects.length).padStart(2, "0")}</span>
        </div>

        <header class="project-head">
          <div>
            <span class="mono project-kicker">${escapeHtml(metaLine)}</span>
            <h1 class="project-title">${escapeHtml(project.title)}</h1>
          </div>
          <p class="project-lead">${escapeHtml(project.description || "")}</p>
        </header>

        <div class="project-media-wrap">
          ${mediaHTML}
        </div>

        <section class="project-info-grid" aria-label="Project details and credits">
          <div>
            <p class="project-summary-text">${escapeHtml(project.summary || "")}</p>
            ${externalLinkHTML}
          </div>
          <dl class="credits-list">
            ${creditsHTML}
          </dl>
        </section>

        ${galleryHTML}

        <nav class="next-project-bar" aria-label="Next project">
          <a class="next-project-link" href="./project.html?film=${encodeURIComponent(
            nextProject.slug
          )}">
            <span class="mono" style="color: var(--text-faint);">NEXT PROJECT · ${nextSectionTag}</span>
            <span class="next-project-name">${escapeHtml(nextProject.title)} →</span>
          </a>
          <a class="editorial-link" href="./index.html#work">All Work ↗</a>
        </nav>
      `;

      if (gallery.length) {
        initLightbox(gallery);
      }
    } catch (err) {
      renderNotFound(root);
    }
  }

  function renderNotFound(root) {
    document.title = "Film Not Found — Nikolas Roumeliotis";
    root.innerHTML = `
      <div class="not-found-box">
        <span class="mono project-kicker">SIGNAL LOST</span>
        <h1 class="project-title">Film not found.</h1>
        <p class="project-lead" style="margin-top: 14px;">The requested project reel does not exist or has been moved.</p>
        <div style="margin-top: 28px;">
          <a class="editorial-link" href="./index.html#work">Back to the Work →</a>
        </div>
      </div>
    `;
  }

  function initLightbox(gallery) {
    const lb = document.getElementById("lightbox");
    const imgEl = document.getElementById("lightbox-img");
    const captionEl = document.getElementById("lightbox-caption");
    const closeBtn = document.getElementById("lightbox-close");
    const prevBtn = document.getElementById("lightbox-prev");
    const nextBtn = document.getElementById("lightbox-next");
    if (!lb || !imgEl) return;

    let current = 0;

    function show(idx) {
      current = (idx + gallery.length) % gallery.length;
      const item = gallery[current];
      imgEl.src = item.image;
      imgEl.alt = item.alt || "";
      if (captionEl) {
        captionEl.textContent = `${String(current + 1).padStart(
          2,
          "0"
        )} / ${String(gallery.length).padStart(2, "0")} — ${item.alt || ""}`;
      }
      lb.classList.add("is-open");
      lb.setAttribute("aria-hidden", "false");
    }

    function close() {
      lb.classList.remove("is-open");
      lb.setAttribute("aria-hidden", "true");
    }

    document.querySelectorAll("[data-lightbox-index]").forEach((btn) => {
      btn.addEventListener("click", () => show(Number(btn.dataset.lightboxIndex)));
    });

    if (closeBtn) closeBtn.addEventListener("click", close);
    if (prevBtn) prevBtn.addEventListener("click", () => show(current - 1));
    if (nextBtn) nextBtn.addEventListener("click", () => show(current + 1));

    lb.addEventListener("click", (e) => {
      if (e.target === lb) close();
    });

    document.addEventListener("keydown", (e) => {
      if (!lb.classList.contains("is-open")) return;
      if (e.key === "Escape") close();
      if (e.key === "ArrowLeft") show(current - 1);
      if (e.key === "ArrowRight") show(current + 1);
    });
  }

  /* 5. Scroll Progress, Nav Scroll-Spy, Copy Email & Athens Clock */
  function initUtilities() {
    const prog = document.getElementById("scroll-progress");
    const navLinks = Array.from(document.querySelectorAll('.v2-nav a[href^="#"]'));
    const secs = navLinks
      .map((link) => ({ link, el: document.getElementById(link.getAttribute("href").slice(1)) }))
      .filter((x) => x.el);

    if (prog) {
      const onScroll = () => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        prog.style.width = max > 0 ? `${Math.min(100, (window.scrollY / max) * 100)}%` : "0%";
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", onScroll, { passive: true });
      onScroll();
    }

    if (secs.length && "IntersectionObserver" in window) {
      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            secs.forEach(({ link, el }) => {
              if (el.id === entry.target.id) link.setAttribute("aria-current", "page");
              else link.removeAttribute("aria-current");
            });
          });
        },
        { rootMargin: "-30% 0px -58% 0px", threshold: 0 }
      );
      secs.forEach(({ el }) => obs.observe(el));
    }

    const copyBtn = document.getElementById("copy-email-btn");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        const email = copyBtn.dataset.email || "nikolasroumeliotis@gmail.com";
        try {
          await navigator.clipboard.writeText(email);
          copyBtn.textContent = "[ COPIED ]";
          setTimeout(() => { copyBtn.textContent = "[ COPY EMAIL ]"; }, 2200);
        } catch (e) {
          copyBtn.textContent = email;
        }
      });
    }

    const clockEl = document.getElementById("athens-clock");
    if (clockEl) {
      const tick = () => {
        try {
          const t = new Intl.DateTimeFormat("en-GB", {
            timeZone: "Europe/Athens",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false,
          }).format(new Date());
          clockEl.textContent = `ATHENS · ${t} EET`;
        } catch (e) {
          clockEl.textContent = "ATHENS, GREECE";
        }
      };
      tick();
      setInterval(tick, 1000);
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  document.addEventListener("DOMContentLoaded", () => {
    initDarkroom();
    initShowreel();
    initWork();
    initProjectPage();
    initUtilities();
  });
})();
