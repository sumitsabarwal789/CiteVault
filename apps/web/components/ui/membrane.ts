/* The living membrane from "Prompt Bond", part of 000h by Cojeev (MIT licence):
   https://21st.dev/@luv-jeri_c92deb60/components/prompt-bond
   Cut down to what the question box needs: rounded bodies that melt into each other. */

export interface Cell {
  /** Centre, in CSS pixels of the canvas. */
  x: number;
  y: number;
  /** Half the width and height. */
  hw: number;
  hh: number;
  /** Corner radius. */
  r: number;
  /** Index into the palette. */
  tone: number;
  /** In radians. */
  rot: number;
}

export interface Tone {
  fill: string;
  /** For the edge and the shading inside. */
  deep: string;
}

const MAX_CELLS = 4;
const TONES = 4;

const VERTEX = `
attribute vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }
`;

const FRAGMENT = `
precision highp float;
uniform vec2 uSize;
uniform float uDpr;
uniform float uTime;
uniform int uCount;
uniform vec4 uCellA[${MAX_CELLS}];
uniform vec2 uCellB[${MAX_CELLS}];
uniform vec3 uFill[${MAX_CELLS}];
uniform vec3 uDeep[${MAX_CELLS}];

const float BLEND = 22.0;

float sdCell(vec2 p, vec4 a, vec2 b) {
  vec2 q = p - a.xy;
  float c = cos(b.y), s = sin(b.y);
  q = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
  float r = min(b.x, min(a.z, a.w));
  vec2 d = abs(q) - max(a.zw - vec2(r), 0.0);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}
float smin(float a, float b) {
  float h = max(BLEND - abs(a - b), 0.0) / BLEND;
  return min(a, b) - h * h * BLEND * 0.25;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
  float d = 1e5, total = 0.0;
  vec3 fill = vec3(0.0), deep = vec3(0.0);
  for (int i = 0; i < ${MAX_CELLS}; i++) {
    if (i >= uCount) break;
    float di = sdCell(p, uCellA[i], uCellB[i]);
    d = smin(d, di);
    float w = exp(-clamp(di, -80.0, 200.0) / 14.0);
    fill += w * uFill[i]; deep += w * uDeep[i]; total += w;
  }
  fill /= max(total, 1e-5); deep /= max(total, 1e-5);
  d += (sin(p.x * 0.021 + uTime * 0.9) * sin(p.y * 0.027 - uTime * 0.7) * 0.6 + sin((p.x - p.y) * 0.017 + uTime * 1.3) * 0.4) * 0.9;
  float cover = 1.0 - smoothstep(-0.9, 0.9, d);
  if (cover <= 0.003) discard;
  vec3 body = mix(fill, deep, clamp(-d / 56.0, 0.0, 1.0) * 0.2);
  body = mix(body, deep, (1.0 - smoothstep(0.0, 1.9, abs(d + 1.1))) * 0.8);
  gl_FragColor = vec4(body * cover, cover);
}
`;

export interface Membrane {
  /** maxDpr caps the pixels drawn, for slow devices. */
  resize(width: number, height: number, maxDpr: number): void;
  setTones(tones: Tone[]): void;
  draw(cells: Cell[], time: number): void;
  dispose(): void;
}

function toRgb(color: string): number[] {
  const n = parseInt(color.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function compile(gl: WebGLRenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // freed along with the program
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** Tones are #rrggbb. Null when WebGL isn't available. */
export function createMembrane(canvas: HTMLCanvasElement): Membrane | null {
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "low-power" });
  const program = gl && compile(gl);
  if (!gl || !program) return null;

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.useProgram(program);
  const position = gl.getAttribLocation(program, "aPosition");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.clearColor(0, 0, 0, 0);

  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = { size: at("uSize"), dpr: at("uDpr"), time: at("uTime"), count: at("uCount"), a: at("uCellA"), b: at("uCellB"), fill: at("uFill"), deep: at("uDeep") };
  let tones: { fill: number[]; deep: number[] }[] = Array.from({ length: TONES }, () => ({ fill: [1, 1, 1], deep: [0, 0, 0] }));

  return {
    resize(width, height, maxDpr) {
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u.size, width, height);
      gl.uniform1f(u.dpr, dpr);
    },
    setTones(next) {
      tones = next.map((t) => ({ fill: toRgb(t.fill), deep: toRgb(t.deep) }));
    },
    draw(cells, time) {
      const shown = cells.slice(0, MAX_CELLS);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(u.time, time);
      gl.uniform1i(u.count, shown.length);
      gl.uniform4fv(u.a, shown.flatMap((c) => [c.x, c.y, c.hw, c.hh]));
      gl.uniform2fv(u.b, shown.flatMap((c) => [c.r, c.rot]));
      gl.uniform3fv(u.fill, shown.flatMap((c) => tones[c.tone]!.fill));
      gl.uniform3fv(u.deep, shown.flatMap((c) => tones[c.tone]!.deep));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
