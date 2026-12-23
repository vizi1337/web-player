import React, { useEffect, useRef } from 'react';

// Liquid Grainient WebGL Backdrop (monopo saigon × Ciridae × WEB Grainient)
// Slow molten ember, deep twilight slate-teal, and warm obsidian with tactile organic film grain.
// Gracefully falls back to a smooth animated CSS mesh if WebGL is unavailable.
const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
varying vec2 v_uv;
uniform float u_time;
uniform vec2 u_res;
uniform vec2 u_mouse;
uniform float u_dark;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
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
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 1.92;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Subtle pointer attraction
  vec2 m = (u_mouse - 0.5) * vec2(aspect, 1.0);
  float t = u_time * 0.11;

  vec2 q = vec2(
    fbm(p * 1.15 + vec2(t, -t * 0.6)),
    fbm(p * 1.15 + vec2(-t * 0.5, t * 0.8) + 3.7)
  );

  float f = fbm(p * 1.25 + q * 1.55 - m * 0.22 + vec2(0.0, t * 0.4));
  float ridge = smoothstep(0.22, 0.82, f);
  float emberMask = smoothstep(0.46, 0.92, fbm(p * 1.45 - q * 1.2 + vec2(1.8, -t * 0.7)));

  // Soft radial focus biased toward upper-right / center-right (meets spider-web)
  float cornerGlow = exp(-length((uv - vec2(0.76, 0.64)) * vec2(1.1, 1.35)) * 1.75);
  float leftPool = exp(-length((uv - vec2(0.22, 0.34)) * vec2(1.0, 1.2)) * 1.85);

  // Dark palette: Warm Obsidian + Deep Slate Teal + Smoked Oxblood + Molten Terracotta Ember
  vec3 dBase = vec3(0.039, 0.035, 0.031);     // #0A0908
  vec3 dTeal = vec3(0.094, 0.196, 0.235);     // #18323C
  vec3 dOxblood = vec3(0.322, 0.125, 0.086);  // #522016
  vec3 dEmber = vec3(0.851, 0.420, 0.263);    // #D96B43

  vec3 darkCol = mix(dBase, dTeal, ridge * 0.85 * (0.45 + leftPool * 0.85));
  darkCol = mix(darkCol, dOxblood, emberMask * 0.92 * (0.5 + cornerGlow * 0.85));
  darkCol += dEmber * pow(emberMask, 2.0) * (0.24 + cornerGlow * 0.44);

  // Light palette: Warm Gallery Paper + Expressive Slate-Sage Mist + Sunlit Apricot & Terracotta Silk
  vec3 lBase = vec3(0.961, 0.945, 0.910);     // #F5F1E8 exact match with CSS --background
  vec3 lMist = vec3(0.678, 0.788, 0.808);     // #ADC9CE
  vec3 lLinen = vec3(0.933, 0.776, 0.659);    // #EEC6A8
  vec3 lClay = vec3(0.835, 0.451, 0.286);     // #D57349

  vec3 lightCol = mix(lBase, lMist, ridge * 0.78 * (0.42 + leftPool * 0.88));
  lightCol = mix(lightCol, lLinen, emberMask * 0.90 * (0.48 + cornerGlow * 0.88));
  lightCol = mix(lightCol, lClay, pow(emberMask, 1.9) * (0.22 + cornerGlow * 0.42));

  vec3 col = mix(lightCol, darkCol, u_dark);

  // Seamless fade into exact solid base color along bottom edge (zero visible seam)
  float bottomFade = smoothstep(0.0, 0.34, uv.y);
  col = mix(mix(lBase, dBase, u_dark), col, bottomFade);

  // Fine organic film grain faded smoothly at the seam so canvas blends invisibly into next section
  float grain = (hash(gl_FragCoord.xy + fract(u_time * 13.7)) - 0.5) * mix(0.030, 0.034, u_dark);
  col += grain * bottomFade;

  gl_FragColor = vec4(col, 1.0);
}
`;

export function GrainientBackdrop({
  isDark,
  containerRef
}: {
  isDark: boolean;
  containerRef: React.RefObject<HTMLElement | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const darkTargetRef = useRef(isDark ? 1 : 0);
  darkTargetRef.current = isDark ? 1 : 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = containerRef.current;
    if (!canvas || !host) return;

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power'
    });
    if (!gl) return;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uMouse = gl.getUniformLocation(prog, 'u_mouse');
    const uDark = gl.getUniformLocation(prog, 'u_dark');

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mouse = { x: 0.62, y: 0.58, tx: 0.62, ty: 0.58 };
    let darkSmooth = darkTargetRef.current;
    let visible = true;
    let rafId: number | null = null;
    const t0 = performance.now();

    const resize = () => {
      const rect = host.getBoundingClientRect();
      // Half-resolution render upscaled smoothly by GPU — silky 60fps & organic grain
      const scale = Math.min(window.devicePixelRatio || 1, 1.5) * 0.65;
      const w = Math.max(160, Math.round((rect.width || window.innerWidth) * scale));
      const h = Math.max(160, Math.round((rect.height || window.innerHeight) * scale));
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    };

    const onMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      mouse.tx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      mouse.ty = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    };

    host.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('resize', resize, { passive: true });

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible && rafId === null) rafId = requestAnimationFrame(draw);
      },
      { threshold: 0.02 }
    );
    io.observe(host);

    let lastNow = performance.now();
    const draw = (now: number) => {
      if (!visible) {
        rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;
      mouse.x += (mouse.tx - mouse.x) * Math.min(1, dt * 3.5);
      mouse.y += (mouse.ty - mouse.y) * Math.min(1, dt * 3.5);
      darkSmooth += (darkTargetRef.current - darkSmooth) * (1 - Math.exp(-dt * 9));

      const elapsed = reduced ? 12.0 : (now - t0) * 0.001 + 12.0;
      gl.uniform1f(uTime, elapsed);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.uniform1f(uDark, darkSmooth);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      rafId = requestAnimationFrame(draw);
    };

    resize();
    rafId = requestAnimationFrame(draw);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      io.disconnect();
      window.removeEventListener('resize', resize);
      host.removeEventListener('pointermove', onMove);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [containerRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    />
  );
}
