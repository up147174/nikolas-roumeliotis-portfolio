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

  /* 1. Reactive Darkroom — 2D WebGL Eulerian Navier-Stokes Crimson Smoke (+ fBM & 2D Fallbacks) */
  function initDarkroom() {
    const canvas = document.getElementById("darkroom-canvas");
    if (!canvas || prefersReducedMotion) return;
    // On touch-first devices the darkroom is ambient; gestures belong to the page.
    const ambientOnly = window.matchMedia("(pointer: coarse)");
    const mobileRendering = ambientOnly.matches;
    const mobileFrameInterval = 31; // ms; every other frame on a 60 Hz display

    let tx = 0.5, ty = 0.45, cx = tx, cy = ty, scrollShift = 0, raf = null;
    let lastScrollY = window.scrollY;
    let scrollImpulse = 0;

    let hasPointer = false;
    let pendingX = 0.5, pendingY = 0.45;
    let ptrPrevX = 0.5, ptrPrevY = 0.45;
    let ptrCurrX = 0.5, ptrCurrY = 0.45;
    let ptrVelX = 0, ptrVelY = 0;
    let ptrActive = 0;
    let ptrInWindow = false;
    let lastMoveTime = 0;

    const WAKE_COUNT = 12;
    const wake = Array.from({ length: WAKE_COUNT }, () => ({ x: -2, y: -2, s: 0 }));
    let wakeIdx = 0;
    let lastWakeX = -2, lastWakeY = -2;

    window.addEventListener("pointermove", (e) => {
      if (ambientOnly.matches) return;
      if (window.innerWidth && window.innerHeight) {
        const nx = Math.max(0, Math.min(1, e.clientX / window.innerWidth));
        const ny = Math.max(0, Math.min(1, 1.0 - e.clientY / window.innerHeight));
        tx = nx;
        ty = ny;
        pendingX = nx;
        pendingY = ny;
        if (!hasPointer) {
          ptrPrevX = nx;
          ptrPrevY = ny;
          ptrCurrX = nx;
          ptrCurrY = ny;
          hasPointer = true;
        }
        ptrInWindow = true;
        lastMoveTime = performance.now();

        const dist = Math.hypot(nx - lastWakeX, ny - lastWakeY);
        if (dist > 0.025) {
          wake[wakeIdx].x = nx;
          wake[wakeIdx].y = ny;
          wake[wakeIdx].s = 1.0;
          wakeIdx = (wakeIdx + 1) % WAKE_COUNT;
          lastWakeX = nx;
          lastWakeY = ny;
        }
      }
    }, { passive: true });

    document.addEventListener("pointerleave", () => {
      ptrInWindow = false;
    });
    window.addEventListener("pointercancel", () => {
      ptrInWindow = false;
    });
    window.addEventListener("blur", () => {
      ptrInWindow = false;
    });

    window.addEventListener("scroll", () => {
      const sy = window.scrollY;
      const dsy = sy - lastScrollY;
      lastScrollY = sy;
      if (ambientOnly.matches) return;
      scrollShift = sy * 0.00045;
      scrollImpulse += (dsy / Math.max(1, window.innerHeight)) * 18.0;
      scrollImpulse = Math.max(-2.2, Math.min(2.2, scrollImpulse));
    }, { passive: true });

    const ctxAttrs = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "default" };
    const gl2 = canvas.getContext("webgl2", ctxAttrs);
    const gl = gl2 || canvas.getContext("webgl", ctxAttrs) || canvas.getContext("experimental-webgl", ctxAttrs);
    const isWebGL2 = Boolean(gl2);

    if (gl) {
      function compileShader(type, src) {
        const sh = gl.createShader(type);
        if (!sh) return null;
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          gl.deleteShader(sh);
          return null;
        }
        return sh;
      }

      function createProgram(vsSrc, fsSrc, uniformNames) {
        const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
        const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
        if (!vs || !fs) {
          if (vs) gl.deleteShader(vs);
          if (fs) gl.deleteShader(fs);
          return null;
        }
        const program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.bindAttribLocation(program, 0, "a_pos");
        gl.linkProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          gl.deleteProgram(program);
          return null;
        }
        const uniforms = {};
        if (uniformNames) {
          for (let i = 0; i < uniformNames.length; i++) {
            const name = uniformNames[i];
            uniforms[name] = gl.getUniformLocation(program, name);
          }
        }
        return { program, uniforms };
      }

      const quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW
      );
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);

      function testFloatFBO(internalFormat, format, type) {
        while (gl.getError() !== gl.NO_ERROR) { /* clear stale errors */ }
        const tex = gl.createTexture();
        const fbo = gl.createFramebuffer();
        if (!tex || !fbo) {
          if (tex) gl.deleteTexture(tex);
          if (fbo) gl.deleteFramebuffer(fbo);
          return false;
        }
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);

        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        let ok = status === gl.FRAMEBUFFER_COMPLETE && gl.getError() === gl.NO_ERROR;
        if (ok) {
          gl.viewport(0, 0, 4, 4);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          ok = gl.getError() === gl.NO_ERROR;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        return ok;
      }

      function probeFluidFormat() {
        if (isWebGL2) {
          const extCBF = gl.getExtension("EXT_color_buffer_float");
          const extCBHF = gl.getExtension("EXT_color_buffer_half_float");
          const extFL = gl.getExtension("OES_texture_float_linear");
          if ((extCBF || extCBHF) && testFloatFBO(gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT)) {
            return { internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT };
          }
          if (extCBF && extFL && testFloatFBO(gl.RGBA32F, gl.RGBA, gl.FLOAT)) {
            return { internalFormat: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT };
          }
          return null;
        }
        const extHF = gl.getExtension("OES_texture_half_float");
        const extHFL = gl.getExtension("OES_texture_half_float_linear");
        const extF = gl.getExtension("OES_texture_float");
        const extFL = gl.getExtension("OES_texture_float_linear");
        gl.getExtension("EXT_color_buffer_half_float");
        gl.getExtension("WEBGL_color_buffer_float");

        if (extHF && extHFL && testFloatFBO(gl.RGBA, gl.RGBA, extHF.HALF_FLOAT_OES)) {
          return { internalFormat: gl.RGBA, format: gl.RGBA, type: extHF.HALF_FLOAT_OES };
        }
        if (extF && extFL && testFloatFBO(gl.RGBA, gl.RGBA, gl.FLOAT)) {
          return { internalFormat: gl.RGBA, format: gl.RGBA, type: gl.FLOAT };
        }
        return null;
      }

      const fluidFmt = probeFluidFormat();
      const highpInfo = gl.getShaderPrecisionFormat ? gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT) : null;
      const fragPrec = highpInfo && highpInfo.precision > 0 ? "highp" : "mediump";

      if (fluidFmt) {
        const baseVert = `
          precision highp float;
          attribute vec2 a_pos;
          varying vec2 vUv;
          void main() {
            vUv = a_pos * 0.5 + 0.5;
            gl_Position = vec4(a_pos, 0.0, 1.0);
          }
        `;

        const neighborVert = `
          precision highp float;
          attribute vec2 a_pos;
          uniform vec2 u_texelSize;
          varying vec2 vUv;
          varying vec2 vL;
          varying vec2 vR;
          varying vec2 vT;
          varying vec2 vB;
          void main() {
            vUv = a_pos * 0.5 + 0.5;
            vL = vUv - vec2(u_texelSize.x, 0.0);
            vR = vUv + vec2(u_texelSize.x, 0.0);
            vT = vUv + vec2(0.0, u_texelSize.y);
            vB = vUv - vec2(0.0, u_texelSize.y);
            gl_Position = vec4(a_pos, 0.0, 1.0);
          }
        `;

        const copyFrag = `
          precision ${fragPrec} float;
          varying vec2 vUv;
          uniform sampler2D u_tex;
          void main() {
            gl_FragColor = texture2D(u_tex, vUv);
          }
        `;

        const clearFrag = `
          precision ${fragPrec} float;
          varying vec2 vUv;
          uniform sampler2D u_tex;
          uniform float u_value;
          void main() {
            gl_FragColor = u_value * texture2D(u_tex, vUv);
          }
        `;

        const advectVelFrag = `
          precision ${fragPrec} float;
          varying vec2 vUv;
          uniform sampler2D u_velocity;
          uniform float u_dt;
          uniform float u_aspect;
          uniform float u_dissipation;
          void main() {
            vec2 vel = texture2D(u_velocity, vUv).xy;
            vec2 coord = vUv - vel * u_dt * vec2(1.0 / u_aspect, 1.0);
            vec2 advected = texture2D(u_velocity, coord).xy;
            float decay = 1.0 / (1.0 + u_dissipation * u_dt);
            gl_FragColor = vec4(advected * decay, 0.0, 1.0);
          }
        `;

        const forceFrag = `
          precision ${fragPrec} float;
          varying vec2 vUv;
          uniform sampler2D u_velocity;
          uniform sampler2D u_dye;
          uniform float u_dt;
          uniform float u_time;
          uniform float u_aspect;
          uniform float u_scrollVel;
          uniform vec2 u_ptrPrev;
          uniform vec2 u_ptrCurr;
          uniform vec2 u_ptrVel;
          uniform float u_ptrActive;

          // Divergence-free streamfunction for gentle, meandering ambient currents
          float streamFn(vec2 p, float t) {
            float s = 0.0;
            s += 0.50 * sin(p.x * 1.35 + t * 0.17 + 0.6 * cos(p.y * 1.15 - t * 0.13));
            s += 0.34 * cos(p.y * 1.85 - t * 0.21 + 0.5 * sin(p.x * 1.55 + t * 0.14));
            s += 0.22 * sin((p.x * 0.85 - p.y * 0.95) * 2.4 + t * 0.26);
            s += 0.14 * cos((p.x * 0.92 + p.y * 0.78) * 3.1 - t * 0.23);
            return s;
          }

          void main() {
            vec2 vel = texture2D(u_velocity, vUv).xy;
            vec2 wp = vec2(vUv.x * u_aspect, vUv.y);

            // 1. Slow divergence-free ambient curl forcing
            float eps = 0.02;
            float psiT = streamFn(wp + vec2(0.0, eps), u_time);
            float psiB = streamFn(wp - vec2(0.0, eps), u_time);
            float psiR = streamFn(wp + vec2(eps, 0.0), u_time);
            float psiL = streamFn(wp - vec2(eps, 0.0), u_time);
            vec2 ambCurl = vec2(psiT - psiB, -(psiR - psiL)) / (2.0 * eps);
            vel += ambCurl * 0.085 * u_dt;

            // 2. Subtle thermal buoyancy so denser plumes drift softly upward
            float density = texture2D(u_dye, vUv).r;
            vel.y += (density - 0.34) * 0.065 * u_dt;

            // 3. Subtle scroll-coupled vertical drift
            vel.y += u_scrollVel * u_dt;

            // 4. Hand-sweep directional impulse + gentle outward radial parting push
            if (u_ptrActive > 0.001) {
              vec2 a = vec2(u_ptrPrev.x * u_aspect, u_ptrPrev.y);
              vec2 b = vec2(u_ptrCurr.x * u_aspect, u_ptrCurr.y);
              vec2 ab = b - a;
              float abLen2 = dot(ab, ab);
              float h = abLen2 > 0.000001 ? clamp(dot(wp - a, ab) / abLen2, 0.0, 1.0) : 1.0;
              vec2 closest = a + ab * h;
              vec2 diff = wp - closest;
              float dist = length(diff);
              vec2 radial = dist > 0.0001 ? (diff / dist) : vec2(0.0);

              float moveMag = length(u_ptrVel);
              float sweepAmt = clamp(moveMag * 0.65, 0.0, 1.0);

              float dirR = 0.058;
              float dirMask = exp(-(dist * dist) / (dirR * dirR));
              vel += u_ptrVel * dirMask * 3.4 * u_dt * u_ptrActive;

              float pushR = mix(0.048, 0.072, sweepAmt);
              float pushMask = exp(-(dist * dist) / (pushR * pushR));
              float innerTaper = smoothstep(0.0, 0.018, dist);
              float pushStrength = (0.22 + 1.85 * sweepAmt) * u_ptrActive;
              vel += radial * pushMask * innerTaper * pushStrength * u_dt;
            }

            float vLen = length(vel);
            if (vLen > 3.6) {
              vel *= 3.6 / vLen;
            }

            gl_FragColor = vec4(vel, 0.0, 1.0);
          }
        `;

        const curlFrag = `
          precision ${fragPrec} float;
          varying vec2 vL;
          varying vec2 vR;
          varying vec2 vT;
          varying vec2 vB;
          uniform sampler2D u_velocity;
          void main() {
            float L = texture2D(u_velocity, vL).y;
            float R = texture2D(u_velocity, vR).y;
            float T = texture2D(u_velocity, vT).x;
            float B = texture2D(u_velocity, vB).x;
            float vorticity = 0.5 * (R - L - T + B);
            gl_FragColor = vec4(vorticity, 0.0, 0.0, 1.0);
          }
        `;

        const vorticityFrag = `
          precision ${fragPrec} float;
          varying vec2 vUv;
          varying vec2 vL;
          varying vec2 vR;
          varying vec2 vT;
          varying vec2 vB;
          uniform sampler2D u_velocity;
          uniform sampler2D u_curl;
          uniform float u_vorticity;
          uniform float u_dt;
          void main() {
            float L = texture2D(u_curl, vL).x;
            float R = texture2D(u_curl, vR).x;
            float T = texture2D(u_curl, vT).x;
            float B = texture2D(u_curl, vB).x;
            float C = texture2D(u_curl, vUv).x;

            vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
            force /= length(force) + 0.0001;
            force *= u_vorticity * C;
            force.y *= -1.0;

            vec2 vel = texture2D(u_velocity, vUv).xy + force * u_dt;
            float vLen = length(vel);
            if (vLen > 3.6) {
              vel *= 3.6 / vLen;
            }
            gl_FragColor = vec4(vel, 0.0, 1.0);
          }
        `;

        const divergenceFrag = `
          precision ${fragPrec} float;
          varying vec2 vL;
          varying vec2 vR;
          varying vec2 vT;
          varying vec2 vB;
          uniform sampler2D u_velocity;
          void main() {
            float L = texture2D(u_velocity, vL).x;
            float R = texture2D(u_velocity, vR).x;
            float T = texture2D(u_velocity, vT).y;
            float B = texture2D(u_velocity, vB).y;
            float div = 0.5 * (R - L + T - B);
            gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
          }
        `;

        const pressureFrag = `
          precision ${fragPrec} float;
          varying vec2 vUv;
          varying vec2 vL;
          varying vec2 vR;
          varying vec2 vT;
          varying vec2 vB;
          uniform sampler2D u_pressure;
          uniform sampler2D u_divergence;
          void main() {
            float L = texture2D(u_pressure, vL).x;
            float R = texture2D(u_pressure, vR).x;
            float T = texture2D(u_pressure, vT).x;
            float B = texture2D(u_pressure, vB).x;
            float div = texture2D(u_divergence, vUv).x;
            float p = (L + R + B + T - div) * 0.25;
            gl_FragColor = vec4(p, 0.0, 0.0, 1.0);
          }
        `;

        const gradSubFrag = `
          precision ${fragPrec} float;
          varying vec2 vUv;
          varying vec2 vL;
          varying vec2 vR;
          varying vec2 vT;
          varying vec2 vB;
          uniform sampler2D u_pressure;
          uniform sampler2D u_velocity;
          void main() {
            float L = texture2D(u_pressure, vL).x;
            float R = texture2D(u_pressure, vR).x;
            float T = texture2D(u_pressure, vT).x;
            float B = texture2D(u_pressure, vB).x;
            vec2 vel = texture2D(u_velocity, vUv).xy - 0.5 * vec2(R - L, T - B);
            gl_FragColor = vec4(vel, 0.0, 1.0);
          }
        `;

        const advectDyeFrag = `
          precision ${fragPrec} float;
          varying vec2 vUv;
          uniform sampler2D u_velocity;
          uniform sampler2D u_dye;
          uniform float u_dt;
          uniform float u_time;
          uniform float u_aspect;
          uniform vec2 u_ptrPrev;
          uniform vec2 u_ptrCurr;
          uniform vec2 u_ptrVel;
          uniform float u_ptrActive;
          uniform float u_seed;

          void main() {
            vec2 vel = texture2D(u_velocity, vUv).xy;
            vec2 coord = vUv - vel * u_dt * vec2(1.0 / u_aspect, 1.0);
            vec4 prev = texture2D(u_dye, coord);

            // Liquid-like dense smoke recovery (~3.2s) and silky fluid displacement
            float dRegen = u_seed > 0.5 ? 1.0 : (1.0 - exp(-0.31 * u_dt));
            float density = mix(prev.r, 1.0, dRegen);
            vec2 disp = u_seed > 0.5 ? vec2(0.0) : (prev.gb * exp(-0.42 * u_dt) + vel * u_dt * 0.62);
            disp = clamp(disp, vec2(-1.35), vec2(1.35));
            float pile = u_seed > 0.5 ? 0.0 : (prev.a * exp(-0.72 * u_dt));

            // Tight, localized hand-sweep clearing channel
            if (u_ptrActive > 0.001) {
              vec2 wp = vec2(vUv.x * u_aspect, vUv.y);
              vec2 a = vec2(u_ptrPrev.x * u_aspect, u_ptrPrev.y);
              vec2 b = vec2(u_ptrCurr.x * u_aspect, u_ptrCurr.y);
              vec2 ab = b - a;
              float abLen2 = dot(ab, ab);
              float h = abLen2 > 0.000001 ? clamp(dot(wp - a, ab) / abLen2, 0.0, 1.0) : 1.0;
              vec2 closest = a + ab * h;
              float dist = length(wp - closest);

              float sweepAmt = clamp(length(u_ptrVel) * 0.72, 0.0, 1.0);
              float clearR = mix(0.038, 0.062, sweepAmt);
              float clearCore = exp(-(dist * dist) / (clearR * clearR));
              float clearRate = mix(1.4, 7.2, sweepAmt) * u_ptrActive;
              density *= exp(-clearCore * clearRate * u_dt);

              float rs = (dist - clearR * 1.42) / 0.038;
              float shoulder = exp(-(rs * rs));
              pile = clamp(pile + shoulder * (0.28 + 2.1 * sweepAmt) * u_dt * u_ptrActive, 0.0, 1.0);
            }

            gl_FragColor = vec4(clamp(density, 0.0, 1.25), disp.x, disp.y, pile);
          }
        `;

        const displayFrag = `
          precision ${fragPrec} float;
          varying vec2 vUv;
          uniform sampler2D u_dye;
          uniform sampler2D u_velocity;
          uniform float u_time;
          uniform float u_aspect;
          uniform float u_scroll;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }

          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          float fbm(vec2 p) {
            float v = 0.0;
            float a = 0.52;
            mat2 rot = mat2(0.82, 0.57, -0.57, 0.82);
            for (int i = 0; i < 4; i++) {
              v += a * noise(p);
              p = rot * p * 2.04 + vec2(1.7, 9.2);
              a *= 0.49;
            }
            return v;
          }

          float ridgedSmoke(vec2 p) {
            float v = 0.0;
            float a = 0.52;
            mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
            for (int i = 0; i < 4; i++) {
              float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
              v += a * (n * n);
              p = rot * p * 2.08 + vec2(3.1, 7.4);
              a *= 0.48;
            }
            return v;
          }

          float liquidField(vec2 p, float t) {
            vec2 flow = vec2(sin(t * 0.35) * 0.16, -t * 0.38);
            vec2 q = vec2(
              fbm(p + flow),
              fbm(p + flow * 0.8 + vec2(5.2, 1.3))
            );
            vec2 r = vec2(
              fbm(p + 2.75 * q + vec2(1.7, 9.2) + vec2(t * 0.24, -t * 0.36)),
              fbm(p + 2.75 * q + vec2(8.3, 2.8) + vec2(-t * 0.20, -t * 0.30))
            );
            float body = fbm(p + 2.35 * r + flow * 0.35);
            float ridges = ridgedSmoke(p * 1.15 + 2.5 * r + flow * 0.45);
            return mix(body, ridges, 0.36);
          }

          void main() {
            vec4 fluid = texture2D(u_dye, vUv);
            vec2 vel = texture2D(u_velocity, vUv).xy;
            float presence = clamp(fluid.r, 0.0, 1.25);
            vec2 disp = fluid.gb;
            float pile = clamp(fluid.a, 0.0, 1.0);

            // Liquid-dynamics coordinates advected by Navier-Stokes fluid flow
            vec2 p = vUv * vec2(u_aspect, 1.0) * 1.48;
            p.y -= u_scroll;
            p -= disp * 1.12 + vel * 0.14;

            float t = u_time * 0.046;

            // Sample field + finite-difference gradient so contour lines stay uniformly ultra-thin
            float eps = 0.012;
            float fC = liquidField(p, t);
            float fX = liquidField(p + vec2(eps, 0.0), t);
            float fY = liquidField(p + vec2(0.0, eps), t);

            // Fewer, spacious liquid contour levels (strictly gradient-normalized — never thickens on fast sweep)
            float freq = 5.5;
            float val = fC * freq;
            float grad = max(length(vec2(fX - fC, fY - fC)) * freq / eps, 0.25);

            // Hairline-thin razor-sharp red contour line with ZERO gradient / halo
            float distToContour = abs(fract(val) - 0.5) / grad;
            float crispLine = 1.0 - smoothstep(0.0014, 0.0028, distToContour);

            // Keep lines sparse & cleanly parted where the cursor sweeps through
            float mask = smoothstep(0.32, 0.36, fC) * smoothstep(0.22, 0.48, presence);
            float lineOn = crispLine * mask;

            vec3 baseBlack = vec3(0.0196, 0.0196, 0.0235); // #050506 pure obsidian
            vec3 deepRed = vec3(0.62, 0.08, 0.11);         // deeper crimson so small typography stays crisp

            vec3 col = mix(baseBlack, deepRed, lineOn * 0.62);

            gl_FragColor = vec4(col, 1.0);
          }
        `;

        const progs = {
          copy: createProgram(baseVert, copyFrag, ["u_tex"]),
          clear: createProgram(baseVert, clearFrag, ["u_tex", "u_value"]),
          advectVel: createProgram(baseVert, advectVelFrag, ["u_velocity", "u_dt", "u_aspect", "u_dissipation"]),
          force: createProgram(baseVert, forceFrag, [
            "u_velocity", "u_dye", "u_dt", "u_time", "u_aspect", "u_scrollVel",
            "u_ptrPrev", "u_ptrCurr", "u_ptrVel", "u_ptrActive"
          ]),
          curl: createProgram(neighborVert, curlFrag, ["u_texelSize", "u_velocity"]),
          vorticity: createProgram(neighborVert, vorticityFrag, [
            "u_texelSize", "u_velocity", "u_curl", "u_vorticity", "u_dt"
          ]),
          divergence: createProgram(neighborVert, divergenceFrag, ["u_texelSize", "u_velocity"]),
          pressure: createProgram(neighborVert, pressureFrag, ["u_texelSize", "u_pressure", "u_divergence"]),
          gradSub: createProgram(neighborVert, gradSubFrag, ["u_texelSize", "u_pressure", "u_velocity"]),
          advectDye: createProgram(baseVert, advectDyeFrag, [
            "u_velocity", "u_dye", "u_dt", "u_time", "u_aspect",
            "u_ptrPrev", "u_ptrCurr", "u_ptrVel", "u_ptrActive", "u_seed"
          ]),
          display: createProgram(baseVert, displayFrag, ["u_dye", "u_velocity", "u_time", "u_aspect", "u_scroll"]),
        };

        const allLinked = Object.keys(progs).every((k) => Boolean(progs[k]));
        if (allLinked) {
          function createFBO(w, h) {
            const tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D, 0, fluidFmt.internalFormat, w, h, 0, fluidFmt.format, fluidFmt.type, null);

            const fbo = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
            gl.viewport(0, 0, w, h);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.bindTexture(gl.TEXTURE_2D, null);

            return { tex, fbo, w, h, texelX: 1 / w, texelY: 1 / h };
          }

          function createDoubleFBO(w, h) {
            let read = createFBO(w, h);
            let write = createFBO(w, h);
            return {
              get read() { return read; },
              get write() { return write; },
              get w() { return read.w; },
              get h() { return read.h; },
              get texelX() { return read.texelX; },
              get texelY() { return read.texelY; },
              swap() {
                const tmp = read;
                read = write;
                write = tmp;
              },
              dispose() {
                gl.deleteFramebuffer(read.fbo);
                gl.deleteTexture(read.tex);
                gl.deleteFramebuffer(write.fbo);
                gl.deleteTexture(write.tex);
              }
            };
          }

          function disposeFBO(target) {
            gl.deleteFramebuffer(target.fbo);
            gl.deleteTexture(target.tex);
          }

          function bindTex(tex, unit, loc) {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.uniform1i(loc, unit);
          }

          function blit(target) {
            if (target) {
              gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
              gl.viewport(0, 0, target.w, target.h);
            } else {
              gl.bindFramebuffer(gl.FRAMEBUFFER, null);
              gl.viewport(0, 0, canvas.width, canvas.height);
            }
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          }

          function getGridDims(longSide) {
            const w = Math.max(2, window.innerWidth || 1280);
            const h = Math.max(2, window.innerHeight || 720);
            const aspect = w / h;
            if (aspect >= 1) {
              return { w: Math.max(32, Math.round(longSide)), h: Math.max(32, Math.round(longSide / aspect)) };
            }
            return { w: Math.max(32, Math.round(longSide * aspect)), h: Math.max(32, Math.round(longSide)) };
          }

          let simW = 0, simH = 0, dyeW = 0, dyeH = 0;
          let aspect = 1;
          let velocity = null;
          let dye = null;
          let pressure = null;
          let divergence = null;
          let curl = null;
          let contextLost = false;

          function copyInto(srcTex, dstFBO) {
            gl.useProgram(progs.copy.program);
            bindTex(srcTex, 0, progs.copy.uniforms.u_tex);
            blit(dstFBO);
          }

          function initOrResizeTargets() {
            const winW = Math.max(2, window.innerWidth || 1280);
            const winH = Math.max(2, window.innerHeight || 720);
            const displayScale = mobileRendering
              ? Math.min(1, 720 / Math.max(winW, winH))
              : Math.min(window.devicePixelRatio || 1, 1.5);
            canvas.width = Math.max(2, Math.floor(winW * displayScale));
            canvas.height = Math.max(2, Math.floor(winH * displayScale));
            aspect = Math.max(0.1, canvas.width / canvas.height);

            const simLong = mobileRendering ? 120 : winW < 768 ? 168 : 208;
            const dyeLong = mobileRendering ? 160 : winW < 768 ? 208 : 256;
            const sDims = getGridDims(simLong);
            const dDims = getGridDims(dyeLong);

            if (velocity && Math.abs(sDims.w - simW) <= 4 && Math.abs(sDims.h - simH) <= 4 &&
                Math.abs(dDims.w - dyeW) <= 4 && Math.abs(dDims.h - dyeH) <= 4) {
              return;
            }

            const prevVel = velocity;
            const prevDye = dye;
            const prevPressure = pressure;
            const prevDiv = divergence;
            const prevCurl = curl;

            simW = sDims.w;
            simH = sDims.h;
            dyeW = dDims.w;
            dyeH = dDims.h;

            velocity = createDoubleFBO(simW, simH);
            dye = createDoubleFBO(dyeW, dyeH);
            pressure = createDoubleFBO(simW, simH);
            divergence = createFBO(simW, simH);
            curl = createFBO(simW, simH);

            if (prevVel) {
              copyInto(prevVel.read.tex, velocity.read);
              prevVel.dispose();
            }
            if (prevDye) {
              copyInto(prevDye.read.tex, dye.read);
              prevDye.dispose();
            }
            if (prevPressure) prevPressure.dispose();
            if (prevDiv) disposeFBO(prevDiv);
            if (prevCurl) disposeFBO(prevCurl);
          }

          let simTime = 0;
          const VEL_DISSIPATION = 1.65;
          const VORTICITY_STRENGTH = 4.2;
          const PRESSURE_CLEAR = 0.8;
          const JACOBI_ITERATIONS = mobileRendering ? 7 : 12;

          function stepFluid(dt, usePointer, seed) {
            simTime += dt;
            const active = usePointer ? ptrActive : 0.0;

            // 1. Self-advect velocity field
            gl.useProgram(progs.advectVel.program);
            bindTex(velocity.read.tex, 0, progs.advectVel.uniforms.u_velocity);
            gl.uniform1f(progs.advectVel.uniforms.u_dt, dt);
            gl.uniform1f(progs.advectVel.uniforms.u_aspect, aspect);
            gl.uniform1f(progs.advectVel.uniforms.u_dissipation, VEL_DISSIPATION);
            blit(velocity.write);
            velocity.swap();

            // 2. Ambient curl forcing + buoyancy + scroll drift + hand-sweep impulse
            gl.useProgram(progs.force.program);
            bindTex(velocity.read.tex, 0, progs.force.uniforms.u_velocity);
            bindTex(dye.read.tex, 1, progs.force.uniforms.u_dye);
            gl.uniform1f(progs.force.uniforms.u_dt, dt);
            gl.uniform1f(progs.force.uniforms.u_time, simTime);
            gl.uniform1f(progs.force.uniforms.u_aspect, aspect);
            gl.uniform1f(progs.force.uniforms.u_scrollVel, usePointer ? scrollImpulse : 0.0);
            gl.uniform2f(progs.force.uniforms.u_ptrPrev, ptrPrevX, ptrPrevY);
            gl.uniform2f(progs.force.uniforms.u_ptrCurr, ptrCurrX, ptrCurrY);
            gl.uniform2f(progs.force.uniforms.u_ptrVel, ptrVelX, ptrVelY);
            gl.uniform1f(progs.force.uniforms.u_ptrActive, active);
            blit(velocity.write);
            velocity.swap();

            // 3. Curl
            gl.useProgram(progs.curl.program);
            gl.uniform2f(progs.curl.uniforms.u_texelSize, velocity.texelX, velocity.texelY);
            bindTex(velocity.read.tex, 0, progs.curl.uniforms.u_velocity);
            blit(curl);

            // 4. Subtle vorticity confinement (natural curling, no artificial spiral)
            gl.useProgram(progs.vorticity.program);
            gl.uniform2f(progs.vorticity.uniforms.u_texelSize, velocity.texelX, velocity.texelY);
            bindTex(velocity.read.tex, 0, progs.vorticity.uniforms.u_velocity);
            bindTex(curl.tex, 1, progs.vorticity.uniforms.u_curl);
            gl.uniform1f(progs.vorticity.uniforms.u_vorticity, VORTICITY_STRENGTH);
            gl.uniform1f(progs.vorticity.uniforms.u_dt, dt);
            blit(velocity.write);
            velocity.swap();

            // 5. Divergence
            gl.useProgram(progs.divergence.program);
            gl.uniform2f(progs.divergence.uniforms.u_texelSize, velocity.texelX, velocity.texelY);
            bindTex(velocity.read.tex, 0, progs.divergence.uniforms.u_velocity);
            blit(divergence);

            // 6. Warm-start clear pressure
            gl.useProgram(progs.clear.program);
            bindTex(pressure.read.tex, 0, progs.clear.uniforms.u_tex);
            gl.uniform1f(progs.clear.uniforms.u_value, PRESSURE_CLEAR);
            blit(pressure.write);
            pressure.swap();

            // 7. Jacobi pressure projection (incompressibility)
            gl.useProgram(progs.pressure.program);
            gl.uniform2f(progs.pressure.uniforms.u_texelSize, pressure.texelX, pressure.texelY);
            bindTex(divergence.tex, 1, progs.pressure.uniforms.u_divergence);
            for (let i = 0; i < JACOBI_ITERATIONS; i++) {
              bindTex(pressure.read.tex, 0, progs.pressure.uniforms.u_pressure);
              blit(pressure.write);
              pressure.swap();
            }

            // 8. Gradient subtraction
            gl.useProgram(progs.gradSub.program);
            gl.uniform2f(progs.gradSub.uniforms.u_texelSize, velocity.texelX, velocity.texelY);
            bindTex(pressure.read.tex, 0, progs.gradSub.uniforms.u_pressure);
            bindTex(velocity.read.tex, 1, progs.gradSub.uniforms.u_velocity);
            blit(velocity.write);
            velocity.swap();

            // 9. Advect smoke density + gentle replenishment + hand clearing
            gl.useProgram(progs.advectDye.program);
            bindTex(velocity.read.tex, 0, progs.advectDye.uniforms.u_velocity);
            bindTex(dye.read.tex, 1, progs.advectDye.uniforms.u_dye);
            gl.uniform1f(progs.advectDye.uniforms.u_dt, dt);
            gl.uniform1f(progs.advectDye.uniforms.u_time, simTime);
            gl.uniform1f(progs.advectDye.uniforms.u_aspect, aspect);
            gl.uniform2f(progs.advectDye.uniforms.u_ptrPrev, ptrPrevX, ptrPrevY);
            gl.uniform2f(progs.advectDye.uniforms.u_ptrCurr, ptrCurrX, ptrCurrY);
            gl.uniform2f(progs.advectDye.uniforms.u_ptrVel, ptrVelX, ptrVelY);
            gl.uniform1f(progs.advectDye.uniforms.u_ptrActive, active);
            gl.uniform1f(progs.advectDye.uniforms.u_seed, seed ? 1.0 : 0.0);
            blit(dye.write);
            dye.swap();
          }

          function renderFluid() {
            gl.useProgram(progs.display.program);
            bindTex(dye.read.tex, 0, progs.display.uniforms.u_dye);
            bindTex(velocity.read.tex, 1, progs.display.uniforms.u_velocity);
            gl.uniform1f(progs.display.uniforms.u_time, simTime);
            gl.uniform1f(progs.display.uniforms.u_aspect, aspect);
            gl.uniform1f(progs.display.uniforms.u_scroll, scrollShift);
            blit(null);
          }

          initOrResizeTargets();

          // Pre-warm so the very first frame displays full-strength, richly curled crimson plumes
          const warmupSteps = mobileRendering ? 10 : 28;
          for (let i = 0; i < warmupSteps; i++) {
            stepFluid(0.045, false, i === 0);
          }
          renderFluid();

          let lastNow = performance.now();
          function drawFluid(now) {
            if (contextLost || document.hidden) {
              raf = null;
              return;
            }
            const rawDt = (now - lastNow) * 0.001;
            if (mobileRendering && now - lastNow < mobileFrameInterval) {
              raf = requestAnimationFrame(drawFluid);
              return;
            }
            lastNow = now;
            const dt = Number.isFinite(rawDt) && rawDt > 0 ? Math.min(rawDt, mobileRendering ? 0.05 : 0.033) : 0.016;

            if (hasPointer) {
              ptrPrevX = ptrCurrX;
              ptrPrevY = ptrCurrY;
              const follow = 1.0 - Math.exp(-26.0 * dt);
              ptrCurrX += (pendingX - ptrCurrX) * follow;
              ptrCurrY += (pendingY - ptrCurrY) * follow;

              const instVx = ((ptrCurrX - ptrPrevX) * aspect) / dt;
              const instVy = (ptrCurrY - ptrPrevY) / dt;
              const vSmooth = 1.0 - Math.exp(-16.0 * dt);
              ptrVelX += (instVx - ptrVelX) * vSmooth;
              ptrVelY += (instVy - ptrVelY) * vSmooth;

              const speed = Math.hypot(ptrVelX, ptrVelY);
              if (speed > 2.8) {
                const s = 2.8 / speed;
                ptrVelX *= s;
                ptrVelY *= s;
              }

              const idleMs = now - lastMoveTime;
              const targetActive = !ptrInWindow ? 0.0 : idleMs > 650 ? 0.2 : 1.0;
              const aRate = targetActive > ptrActive ? 14.0 : 4.2;
              ptrActive += (targetActive - ptrActive) * (1.0 - Math.exp(-aRate * dt));
            } else {
              ptrActive = 0.0;
            }

            scrollImpulse *= Math.exp(-7.5 * dt);
            if (Math.abs(scrollImpulse) < 0.002) scrollImpulse = 0;

            stepFluid(dt, true, false);
            renderFluid();
            raf = requestAnimationFrame(drawFluid);
          }

          window.addEventListener("resize", initOrResizeTargets, { passive: true });
          canvas.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            contextLost = true;
            if (raf) {
              cancelAnimationFrame(raf);
              raf = null;
            }
          });
          document.addEventListener("visibilitychange", () => {
            if (document.hidden && raf) {
              cancelAnimationFrame(raf);
              raf = null;
            } else if (!document.hidden && !contextLost && !raf) {
              lastNow = performance.now();
              raf = requestAnimationFrame(drawFluid);
            }
          });

          raf = requestAnimationFrame(drawFluid);
          return;
        }

        Object.keys(progs).forEach((k) => {
          if (progs[k]) gl.deleteProgram(progs[k].program);
        });
      }

      // Graceful fallback to procedural fBM crimson mist shader if float FBOs are unsupported
      const vertSrc = `
        attribute vec2 a_pos;
        void main() {
          gl_Position = vec4(a_pos, 0.0, 1.0);
        }
      `;

      const fragSrc = `
        precision mediump float;
        uniform vec2 u_res;
        uniform float u_time;
        uniform vec2 u_mouse;
        uniform float u_scroll;
        uniform vec3 u_wake[12];

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.52;
          mat2 rot = mat2(0.82, 0.57, -0.57, 0.82);
          for (int i = 0; i < 6; i++) {
            v += a * noise(p);
            p = rot * p * 2.04 + vec2(1.7, 9.2);
            a *= 0.49;
          }
          return v;
        }

        float ridgedSmoke(vec2 p) {
          float v = 0.0;
          float a = 0.52;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 5; i++) {
            float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
            v += a * (n * n);
            p = rot * p * 2.08 + vec2(3.1, 7.4);
            a *= 0.48;
          }
          return v;
        }

        void main() {
          vec2 uv = gl_FragCoord.xy / u_res.xy;
          float aspect = u_res.x / u_res.y;
          vec2 p = uv * vec2(aspect, 1.0) * 1.65;
          p.y -= u_scroll;

          vec2 pushTotal = vec2(0.0);
          float clearMask = 0.0;
          float rimPile = 0.0;

          for (int i = 0; i < 12; i++) {
            float s = u_wake[i].z;
            if (s > 0.005) {
              vec2 d = (uv - u_wake[i].xy) * vec2(aspect, 1.0);
              float dist = length(d);
              float inner = exp(-dist * dist * 26.0) * s;
              float rs = (dist - 0.17) * 7.0;
              float ring = exp(-(rs * rs)) * s;

              pushTotal += normalize(d + vec2(0.0001)) * inner * 0.24;
              clearMask = max(clearMask, inner);
              rimPile += ring * 0.22;
            }
          }

          vec2 cd = (uv - u_mouse) * vec2(aspect, 1.0);
          float cDist = length(cd);
          float handCore = exp(-cDist * cDist * 30.0) * 0.55;
          pushTotal += normalize(cd + vec2(0.0001)) * handCore * 0.18;
          clearMask = clamp(max(clearMask, handCore), 0.0, 0.88);

          p -= pushTotal;

          float t = u_time * 0.09;
          vec2 flow = vec2(sin(t * 0.4) * 0.24, -t * 0.62);

          vec2 q = vec2(
            fbm(p + flow + vec2(0.0, 0.0)),
            fbm(p + flow * 0.8 + vec2(5.2, 1.3))
          );

          vec2 r = vec2(
            fbm(p + 2.8 * q + vec2(1.7, 9.2) + vec2(t * 0.34, -t * 0.52)),
            fbm(p + 2.8 * q + vec2(8.3, 2.8) + vec2(-t * 0.26, -t * 0.44))
          );

          float body = fbm(p + 2.3 * r + flow * 0.5);
          float tendrils = ridgedSmoke(p * 1.25 + 2.6 * r + flow * 0.7);

          float smoke = mix(body, tendrils, 0.58);
          float density = clamp((1.0 - clearMask * 0.85) + min(rimPile, 0.35), 0.0, 1.35);

          float plumes = smoothstep(0.36, 0.82, smoke) * density;
          float wisps = smoothstep(0.56, 0.94, tendrils * body * 1.65) * density;

          vec3 baseBlack = vec3(0.02, 0.02, 0.024);
          vec3 darkSmoke = vec3(0.32, 0.022, 0.036);
          vec3 crimsonSmoke = vec3(0.68, 0.075, 0.095);
          vec3 brightWisp = vec3(0.84, 0.14, 0.16);

          vec3 col = baseBlack;
          col = mix(col, darkSmoke, clamp(plumes * 0.78, 0.0, 1.0));
          col = mix(col, crimsonSmoke, clamp(wisps * 0.62, 0.0, 1.0));
          col += brightWisp * clamp(wisps * min(rimPile, 0.4) * 0.5, 0.0, 0.25);

          float vig = 1.0 - smoothstep(0.42, 1.25, distance(uv, vec2(0.5)));
          col *= mix(0.64, 1.0, vig);

          gl_FragColor = vec4(col, 1.0);
        }
      `;

      const fallbackProg = createProgram(vertSrc, fragSrc, ["u_res", "u_time", "u_mouse", "u_scroll", "u_wake"]);
      if (fallbackProg) {
        gl.useProgram(fallbackProg.program);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
          gl.STATIC_DRAW
        );
        const loc = gl.getAttribLocation(fallbackProg.program, "a_pos");
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

        const uRes = fallbackProg.uniforms.u_res;
        const uTime = fallbackProg.uniforms.u_time;
        const uMouse = fallbackProg.uniforms.u_mouse;
        const uScroll = fallbackProg.uniforms.u_scroll;
        const uWake = fallbackProg.uniforms.u_wake;
        const wakeData = new Float32Array(WAKE_COUNT * 3);

        function resizeGL() {
          const scale = mobileRendering ? Math.min(0.55, 720 / Math.max(window.innerWidth, window.innerHeight)) : 0.65;
          canvas.width = Math.max(2, Math.floor(window.innerWidth * scale));
          canvas.height = Math.max(2, Math.floor(window.innerHeight * scale));
          gl.viewport(0, 0, canvas.width, canvas.height);
        }

        const start = performance.now();
        let lastDraw = -Infinity;
        function drawGL(now) {
          if (document.hidden) {
            raf = null;
            return;
          }
          if (mobileRendering && now - lastDraw < mobileFrameInterval) {
            raf = requestAnimationFrame(drawGL);
            return;
          }
          lastDraw = now;
          cx += (tx - cx) * 0.1;
          cy += (ty - cy) * 0.1;
          for (let i = 0; i < WAKE_COUNT; i++) {
            wake[i].s *= 0.978;
            if (wake[i].s < 0.004) wake[i].s = 0;
            wakeData[i * 3] = wake[i].x;
            wakeData[i * 3 + 1] = wake[i].y;
            wakeData[i * 3 + 2] = wake[i].s;
          }
          gl.uniform2f(uRes, canvas.width, canvas.height);
          gl.uniform1f(uTime, (now - start) * 0.001);
          gl.uniform2f(uMouse, cx, cy);
          gl.uniform1f(uScroll, scrollShift);
          gl.uniform3fv(uWake, wakeData);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
          raf = requestAnimationFrame(drawGL);
        }

        resizeGL();
        window.addEventListener("resize", resizeGL, { passive: true });
        document.addEventListener("visibilitychange", () => {
          if (document.hidden && raf) {
            cancelAnimationFrame(raf);
            raf = null;
          } else if (!document.hidden && !raf) {
            raf = requestAnimationFrame(drawGL);
          }
        });
        raf = requestAnimationFrame(drawGL);
        return;
      }
    }

    // Graceful 2D fallback if WebGL is unavailable
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let w = 0, h = 0, t = 0;

    function resize2D() {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w;
      canvas.height = h;
    }

    function draw2D() {
      if (document.hidden) {
        raf = null;
        return;
      }
      t += 0.005;
      cx += (tx - cx) * 0.04;
      cy += (ty - cy) * 0.04;
      ctx.fillStyle = "#050506";
      ctx.fillRect(0, 0, w, h);

      const clouds = [
        { x: (0.3 + Math.sin(t * 0.6) * 0.25) * w, y: (0.35 + Math.cos(t * 0.5) * 0.2) * h, r: Math.max(w, h) * 0.55, a: 0.08 },
        { x: (0.72 + Math.cos(t * 0.45) * 0.22) * w, y: (0.65 + Math.sin(t * 0.55) * 0.2) * h, r: Math.max(w, h) * 0.6, a: 0.06 },
        { x: cx * w, y: (1 - cy) * h, r: Math.max(w, h) * 0.42, a: 0.05 },
      ];
      clouds.forEach((c) => {
        const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
        g.addColorStop(0, `rgba(185, 22, 30, ${c.a})`);
        g.addColorStop(0.5, `rgba(95, 10, 16, ${c.a * 0.45})`);
        g.addColorStop(1, "rgba(5, 5, 6, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      });
      raf = requestAnimationFrame(draw2D);
    }

    resize2D();
    window.addEventListener("resize", resize2D, { passive: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && raf) {
        cancelAnimationFrame(raf);
        raf = null;
      } else if (!document.hidden && !raf) {
        raf = requestAnimationFrame(draw2D);
      }
    });
    raf = requestAnimationFrame(draw2D);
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
        const genGrid = document.querySelector(".generative-grid");
        if (genGrid) {
          genGrid.style.display = cat === "selected" ? "none" : "";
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
