import {
  shaderSources,
  basicVertex,
  basicFragment,
  lineVertex,
  lineFragment,
  particleVertex,
  particleFragment,
  copyVertex,
  copyFragment,
} from "./shaders.js";
import {
  PI,
  clamp,
  sub,
  scale,
  dot,
  cross,
  length,
  normalize,
  mat4Multiply,
  perspective,
  lookAt,
  modelMatrix,
  projectToScreen,
  translationMatrix,
} from "./math.js";
import { BLACK_HOLE_POSITION, SIM_LIGHT_SPEED } from "./physics.js";

const BG = [8 / 255, 10 / 255, 18 / 255, 1];
const DISK_HALF_EXTENT = 14.0;
const DISK_GLOW_WIDTH = 0.85;
const DISK_RENDER_PADDING = 2.0;

function getRenderedDiskOuterRadius(sim) {
  const diskSize = clamp(sim.diskSize ?? 1.0, 0.75, 4.0);

  const diskInnerRadius = sim.getDiskInnerRadius();
  const diskBaseOuterRadius = sim.getDiskOuterRadius();

  return diskInnerRadius + (diskBaseOuterRadius - diskInnerRadius) * diskSize;
}

function getRenderedDiskHalfExtent(sim) {
  return Math.max(
    DISK_HALF_EXTENT,
    getRenderedDiskOuterRadius(sim) + DISK_GLOW_WIDTH + DISK_RENDER_PADDING,
  );
}

function getDiskTiltRadians(sim) {
  const degrees = Number.isFinite(sim?.diskTilt) ? sim.diskTilt : 0;

  return clamp(degrees, -90, 90) * (PI / 180);
}

// World coordinates -> disk-local coordinates.
function worldToDiskLocal(position, tiltRadians) {
  const c = Math.cos(tiltRadians);
  const s = Math.sin(tiltRadians);

  return [
    position[0],
    position[1] * c + position[2] * s,
    -position[1] * s + position[2] * c,
  ];
}

// Disk-local coordinates -> world coordinates.
function diskLocalToWorld(position, tiltRadians) {
  const c = Math.cos(tiltRadians);
  const s = Math.sin(tiltRadians);

  return [
    BLACK_HOLE_POSITION[0] + position[0],
    BLACK_HOLE_POSITION[1] + position[1] * c - position[2] * s,
    BLACK_HOLE_POSITION[2] + position[1] * s + position[2] * c,
  ];
}

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log =
      gl.getShaderInfoLog(shader) || "Unknown shader compilation error";
    gl.deleteShader(shader);
    throw new Error(`${label} shader compilation failed:\n${log}`);
  }
  return shader;
}

function makeProgram(gl, vertexSource, fragmentSource, label, attributes = {}) {
  const vs = compileShader(
    gl,
    gl.VERTEX_SHADER,
    vertexSource,
    `${label} vertex`,
  );
  const fs = compileShader(
    gl,
    gl.FRAGMENT_SHADER,
    fragmentSource,
    `${label} fragment`,
  );
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  for (const [name, location] of Object.entries(attributes))
    gl.bindAttribLocation(program, location, name);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || "Unknown program link error";
    gl.deleteProgram(program);
    throw new Error(`${label} program link failed:\n${log}`);
  }
  return { handle: program, uniforms: new Map(), label };
}

function uniform(gl, program, name) {
  if (!program.uniforms.has(name))
    program.uniforms.set(name, gl.getUniformLocation(program.handle, name));
  return program.uniforms.get(name);
}

function set1f(gl, p, n, v) {
  const l = uniform(gl, p, n);
  if (l !== null) gl.uniform1f(l, v);
}
function set1i(gl, p, n, v) {
  const l = uniform(gl, p, n);
  if (l !== null) gl.uniform1i(l, v);
}
function set2f(gl, p, n, v) {
  const l = uniform(gl, p, n);
  if (l !== null) gl.uniform2fv(l, v);
}
function set3f(gl, p, n, v) {
  const l = uniform(gl, p, n);
  if (l !== null) gl.uniform3fv(l, v);
}
function set4f(gl, p, n, v) {
  const l = uniform(gl, p, n);
  if (l !== null) gl.uniform4fv(l, v);
}

function setMat4(gl, p, n, v) {
  const l = uniform(gl, p, n);
  if (l === null) return;

  if (!v || typeof v.length !== "number" || v.length !== 16) {
    console.error(`[WebGL] Invalid matrix for ${p.label}.${n}:`, v);
    return;
  }

  const matrix = v instanceof Float32Array ? v : new Float32Array(v);

  gl.uniformMatrix4fv(l, false, matrix);
}

function createMesh(gl, positions, uvs = null, normals = null, indices = null) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  let uvBuffer = null,
    normalBuffer = null,
    indexBuffer = null;
  if (uvs) {
    uvBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
  }
  if (normals) {
    normalBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(normals), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
  }
  if (indices) {
    indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint16Array(indices),
      gl.STATIC_DRAW,
    );
  }
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  return {
    vao,
    positionBuffer,
    uvBuffer,
    normalBuffer,
    indexBuffer,
    count: indices ? indices.length : positions.length / 3,
    indexed: Boolean(indices),
    mode: gl.TRIANGLES,
  };
}

function createPlane(gl, halfExtent = 7) {
  const p = [
    -halfExtent,
    0,
    -halfExtent,
    halfExtent,
    0,
    -halfExtent,
    halfExtent,
    0,
    halfExtent,
    -halfExtent,
    0,
    halfExtent,
  ];
  const uv = [0, 0, 1, 0, 1, 1, 0, 1];
  const n = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  return createMesh(gl, p, uv, null, [0, 2, 1, 0, 3, 2]);
}

// ==========================================
// RELATIVISTIC JET MESH
// ==========================================

function createJetMesh(gl, radialSegments = 48) {
  const positions = [];
  const indices = [];

  const ringSize = radialSegments + 1;

  // Two circular rings:
  // y = 0 : jet base
  // y = 1 : jet tip
  for (let ring = 0; ring < 2; ring++) {
    const y = ring;

    for (let i = 0; i <= radialSegments; i++) {
      const angle = (i / radialSegments) * Math.PI * 2;

      positions.push(Math.cos(angle), y, Math.sin(angle));
    }
  }

  // Side surface
  for (let i = 0; i < radialSegments; i++) {
    const lower = i;
    const lowerNext = i + 1;

    const upper = ringSize + i;
    const upperNext = ringSize + i + 1;

    indices.push(
      lower,
      upper,
      lowerNext,

      lowerNext,
      upper,
      upperNext,
    );
  }

  // Bottom cap
  const bottomCenter = positions.length / 3;

  positions.push(0, 0, 0);

  // Top cap
  const topCenter = positions.length / 3;

  positions.push(0, 1, 0);

  for (let i = 0; i < radialSegments; i++) {
    // Bottom
    indices.push(bottomCenter, i, i + 1);

    // Top
    indices.push(topCenter, ringSize + i + 1, ringSize + i);
  }

  return createMesh(gl, positions, null, null, indices);
}

function createQuad(gl) {
  return createMesh(
    gl,
    [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
    [0, 0, 1, 0, 1, 1, 0, 1],
    null,
    [0, 1, 2, 0, 2, 3],
  );
}

function createSphere(gl, rows = 24, cols = 32) {
  const p = [],
    n = [],
    indices = [];
  for (let y = 0; y <= rows; y++) {
    const v = y / rows,
      theta = v * PI;
    for (let x = 0; x <= cols; x++) {
      const u = x / cols,
        phi = u * PI * 2;
      const px = -Math.cos(phi) * Math.sin(theta),
        py = Math.cos(theta),
        pz = Math.sin(phi) * Math.sin(theta);
      p.push(px, py, pz);
      n.push(px, py, pz);
    }
  }
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const a = y * (cols + 1) + x,
        b = a + cols + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  return createMesh(gl, p, null, n, indices);
}

function createTarget(gl, width, height, depth = true) {
  const framebuffer = gl.createFramebuffer();
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    width,
    height,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    null,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );
  let depthBuffer = null;
  if (depth) {
    depthBuffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer);
    gl.renderbufferStorage(
      gl.RENDERBUFFER,
      gl.DEPTH_COMPONENT16,
      width,
      height,
    );
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      depthBuffer,
    );
  }
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE)
    throw new Error(`Framebuffer incomplete (${status})`);
  return { framebuffer, texture, depthBuffer, width, height };
}

function deleteTarget(gl, t) {
  if (!t) return;
  gl.deleteFramebuffer(t.framebuffer);
  gl.deleteTexture(t.texture);
  if (t.depthBuffer) gl.deleteRenderbuffer(t.depthBuffer);
}

function bindTarget(gl, target, color = [0, 0, 0, 1]) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer || null);
  gl.viewport(
    0,
    0,
    target?.width || gl.drawingBufferWidth,
    target?.height || gl.drawingBufferHeight,
  );
  gl.clearColor(...color);
  gl.clear(
    gl.COLOR_BUFFER_BIT | (target?.depthBuffer ? gl.DEPTH_BUFFER_BIT : 0),
  );
}

export class SingularityRenderer {
  constructor(canvas, simulation) {
    this.canvas = canvas;
    this.sim = simulation;
    this.gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: true,
      depth: true,
      powerPreference: "high-performance",
    });
    if (!this.gl)
      throw new Error(
        "WebGL 2 is not available in this browser. Try a recent Chrome, Edge, or Firefox with hardware acceleration enabled.",
      );
    this.programs = {};
    this.targets = {};
    this.meshes = {};
    this.width = 1;
    this.height = 1;
    this.renderScale = 0.35;
    this.lastFps = 0;
    this.frameCounter = 0;
    this.fpsTimer = 0;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.init();
    this.resize();
  }

  init() {
    const gl = this.gl;
    this.programs.disk = makeProgram(
      gl,
      shaderSources.diskVertex,
      shaderSources.diskFragment,
      "Accretion disk",
      { vertexPosition: 0, vertexTexCoord: 1 },
    );
    // ==========================================
    // RELATIVISTIC JET PROGRAM
    // ==========================================

    this.programs.jet = makeProgram(
      gl,
      shaderSources.jetVertex,
      shaderSources.jetFragment,
      "Relativistic jets",
      {
        vertexPosition: 0,
      },
    );
    this.programs.corona = makeProgram(
      gl,
      shaderSources.coronaVertex,
      shaderSources.coronaFragment,
      "Volumetric corona",
      { vertexPosition: 0 },
    );
    this.programs.lensing = makeProgram(
      gl,
      shaderSources.diskVertex,
      shaderSources.lensingFragment,
      "Schwarzschild lensing",
      { vertexPosition: 0, vertexTexCoord: 1 },
    );
    this.programs.planetLensing = makeProgram(
      gl,
      shaderSources.diskVertex,
      shaderSources.planetLensingFragment,
      "Planet lensing",
      { vertexPosition: 0, vertexTexCoord: 1 },
    );
    this.programs.bloomBright = makeProgram(
      gl,
      shaderSources.diskVertex,
      shaderSources.bloomBrightFragment,
      "Bloom bright extraction",
      { vertexPosition: 0, vertexTexCoord: 1 },
    );
    this.programs.bloomBlur = makeProgram(
      gl,
      shaderSources.diskVertex,
      shaderSources.bloomBlurFragment,
      "Bloom gaussian blur",
      { vertexPosition: 0, vertexTexCoord: 1 },
    );
    this.programs.final = makeProgram(
      gl,
      shaderSources.diskVertex,
      shaderSources.finalCompositeFragment,
      "Cinematic composite",
      { vertexPosition: 0, vertexTexCoord: 1 },
    );
    this.programs.basic = makeProgram(
      gl,
      basicVertex,
      basicFragment,
      "Body material",
      { aPosition: 0, aNormal: 1 },
    );
    this.programs.lines = makeProgram(
      gl,
      lineVertex,
      lineFragment,
      "Trail lines",
      { aPosition: 0, aColor: 1 },
    );
    this.programs.particles = makeProgram(
      gl,
      particleVertex,
      particleFragment,
      "Accretion particles",
      { aPosition: 0, aColor: 1, aSize: 2 },
    );
    this.programs.copy = makeProgram(
      gl,
      copyVertex,
      copyFragment,
      "Framebuffer copy",
      { vertexPosition: 0, vertexTexCoord: 1 },
    );
    this.lensingReady = true;
    this.planetLensingReady = true;
    this.meshes.plane = createPlane(gl, DISK_HALF_EXTENT);
    this.meshes.quad = createQuad(gl);
    this.meshes.sphere = createSphere(gl, 24, 32);
    this.meshes.jet = createJetMesh(gl, 48);
    this.dynamic = {
      lineVao: gl.createVertexArray(),
      linePosition: gl.createBuffer(),
      lineColor: gl.createBuffer(),
      particleVao: gl.createVertexArray(),
      particlePosition: gl.createBuffer(),
      particleColor: gl.createBuffer(),
      particleSize: gl.createBuffer(),
    };
    this.createGrid();
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(...BG);
  }

  createGrid() {
    const positions = [],
      colors = [];
    for (let i = -25; i <= 25; i++) {
      positions.push(-25, 0, i, 25, 0, i, i, 0, -25, i, 0, 25);
      for (let j = 0; j < 4; j++) colors.push(0.27, 0.31, 0.4, 0.2);
    }
    this.grid = {
      positions: new Float32Array(positions),
      colors: new Float32Array(colors),
      count: positions.length / 3,
    };
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.width = Math.max(320, Math.floor(rect.width * dpr));
    this.height = Math.max(220, Math.floor(rect.height * dpr));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    const scaleFactor = Math.min(
      this.renderScale,
      1280 / this.width,
      900 / this.height,
    );
    const rw = Math.max(1, Math.floor(this.width * scaleFactor));
    const rh = Math.max(1, Math.floor(this.height * scaleFactor));
    Object.values(this.targets).forEach((t) => deleteTarget(this.gl, t));
    this.targets = {
      scene: createTarget(this.gl, rw, rh, true),
      diskOnly: createTarget(this.gl, rw, rh, true),
      diskMap: createTarget(this.gl, 1024, 1024, false),
      lensing: createTarget(this.gl, rw, rh, false),
      planetBehindSource: createTarget(this.gl, rw, rh, true),
      planetBehindLensed: createTarget(this.gl, rw, rh, false),
      planetFront: createTarget(this.gl, rw, rh, true),
      planetComposite: createTarget(this.gl, rw, rh, false),
      bloomBright: createTarget(
        this.gl,
        Math.max(1, rw >> 1),
        Math.max(1, rh >> 1),
        false,
      ),
      bloomTemp: createTarget(
        this.gl,
        Math.max(1, rw >> 1),
        Math.max(1, rh >> 1),
        false,
      ),
      bloomBlur: createTarget(
        this.gl,
        Math.max(1, rw >> 1),
        Math.max(1, rh >> 1),
        false,
      ),
    };
    this.renderWidth = rw;
    this.renderHeight = rh;
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  }

  setTexture(program, name, texture, unit) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    set1i(gl, program, name, unit);
  }

  drawMesh(program, mesh, mvp, mode = null) {
    const gl = this.gl;
    gl.useProgram(program.handle);
    setMat4(gl, program, "mvp", mvp);
    gl.bindVertexArray(mesh.vao);
    if (mesh.indexed)
      gl.drawElements(mode || gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    else gl.drawArrays(mode || gl.TRIANGLES, 0, mesh.count);
    gl.bindVertexArray(null);
  }

  drawFullscreen(program, texture, extraTextures = []) {
    const gl = this.gl;
    const wasDepth = gl.isEnabled(gl.DEPTH_TEST);
    const wasBlend = gl.isEnabled(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    if (!wasBlend) gl.disable(gl.BLEND);
    gl.useProgram(program.handle);
    setMat4(gl, program, "mvp", identity());
    this.setTexture(program, "texture0", texture, 0);
    extraTextures.forEach((entry, i) =>
      this.setTexture(program, entry.name, entry.texture, i + 1),
    );
    gl.bindVertexArray(this.meshes.quad.vao);
    gl.drawElements(gl.TRIANGLES, this.meshes.quad.count, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    if (wasBlend) gl.enable(gl.BLEND);
    else gl.disable(gl.BLEND);
    if (wasDepth) gl.enable(gl.DEPTH_TEST);
    else gl.disable(gl.DEPTH_TEST);
  }

  getCamera(camera) {
    const eye = camera.position,
      target = camera.target,
      up = [0, 1, 0];
    const forward = normalize(sub(target, eye));
    const right = normalize(cross(forward, up));
    const correctedUp = normalize(cross(right, forward));
    const view = lookAt(eye, target, up);

    const diskExtent = getRenderedDiskHalfExtent(this.sim);
    const farPlane = Math.max(100, diskExtent * 8.0);

    const projection = perspective(
      (45 * Math.PI) / 180,
      this.renderWidth / this.renderHeight,
      0.05,
      farPlane,
    );

    const vp = mat4Multiply(projection, view);
    return {
      eye,
      forward,
      right,
      up: correctedUp,
      vp,
      tanHalfFov: Math.tan((45 * Math.PI) / 360),
      aspect: this.renderWidth / this.renderHeight,
    };
  }

  setDiskUniforms(camera, sim, halfExtent = getRenderedDiskHalfExtent(sim)) {
    const gl = this.gl,
      p = this.programs.disk;

    const diskSize = clamp(sim.diskSize ?? 1.0, 0.75, 4.0);

    const diskInnerRadius = sim.getDiskInnerRadius();
    const diskBaseOuterRadius = sim.getDiskOuterRadius();

    const diskOuterRadius =
      diskInnerRadius + (diskBaseOuterRadius - diskInnerRadius) * diskSize;

    gl.useProgram(p.handle);

    set1f(gl, p, "uTime", sim.simulationTime);
    set1f(gl, p, "uGM", sim.gravitationalParameter);
    set1f(gl, p, "uInnerRadius", diskInnerRadius);
    set1f(gl, p, "uDiskInnerRadius", diskInnerRadius);
    set1f(gl, p, "uOuterRadius", diskOuterRadius);
    set1f(gl, p, "uHalfExtent", halfExtent);
    set1f(gl, p, "uInflow", 0.035);
    const cameraLocal = worldToDiskLocal(
      sub(camera.eye, BLACK_HOLE_POSITION),
      getDiskTiltRadians(sim),
    );

    set3f(gl, p, "uCameraPosition", cameraLocal);
    set1f(gl, p, "uLightSpeed", SIM_LIGHT_SPEED);
    set1f(gl, p, "uDopplerStrength", 0.65);
    set1f(gl, p, "uSpin", sim.blackHoleSpin);
    set1f(
      gl,
      p,
      "uColorTemperature",
      clamp(sim.diskColorTemperature ?? 0, 0, 100) / 100,
    );
  }

  drawDisk(camera, sim, vp) {
    const gl = this.gl,
      p = this.programs.disk;

    const halfExtent = getRenderedDiskHalfExtent(sim);
    const planeScale = halfExtent / DISK_HALF_EXTENT;

    gl.useProgram(p.handle);
    this.setDiskUniforms(camera, sim, halfExtent);

    const diskModel = modelMatrix(
      BLACK_HOLE_POSITION,
      [1, 0, 0],
      getDiskTiltRadians(sim),
      [planeScale, 1, planeScale],
    );

    this.drawMesh(p, this.meshes.plane, mat4Multiply(vp, diskModel));
  }

  drawCorona(camera, sim, vp) {
    const gl = this.gl,
      p = this.programs.corona,
      outer = sim.getCoronaOuterRadius();
    const horizon = sim.getKerrHorizonWorldRadius();
    const inner = clamp(horizon / outer, 0.35, 0.9);
    const diskInner = clamp(
      sim.getDiskInnerRadius() / outer,
      inner + 0.01,
      0.97,
    );
    const localCamera = sub(camera.eye, BLACK_HOLE_POSITION).map(
      (v) => v / outer,
    );
    const model = modelMatrix(BLACK_HOLE_POSITION, [0, 1, 0], 0, [
      outer,
      outer,
      outer,
    ]);
    const mvp = mat4Multiply(vp, model);
    gl.useProgram(p.handle);
    setMat4(gl, p, "mvp", mvp);
    set1f(gl, p, "uTime", sim.simulationTime);
    set1f(gl, p, "uSpin", sim.blackHoleSpin);
    set1f(gl, p, "uIntensity", 0.4);
    set3f(gl, p, "uCameraLocalPosition", localCamera);
    set1f(gl, p, "uInnerRadius", inner);
    set1f(gl, p, "uDiskInnerRadius", diskInner);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.drawMesh(p, this.meshes.sphere, mvp);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
  }

  drawJet(camera, sim, vp) {
    const gl = this.gl;
    const p = this.programs.jet;

    // Do not render if jet is disabled.
    if (!sim.jetEnabled || !p || !this.meshes.jet) {
      return;
    }

    if (typeof sim.getJetPower !== "function") {
      return;
    }

    const power = sim.getJetPower();

    if (power <= 0.001) {
      return;
    }

    const quasarMode = sim.isQuasarMode?.() ? 1.0 : 0.0;

    const spinFactor = sim.getJetSpinFactor?.() ?? 0.0;

    const tilt = getDiskTiltRadians(sim);

    const horizon = sim.getKerrHorizonWorldRadius();

    // Jet begins slightly inside the event horizon.
    // The black hole sphere naturally occludes its base.
    const baseOffset = horizon * 0.96;

    // Dynamic jet length.
    const jetLength =
      Math.max(2.8, horizon * (7.0 + power * 5.0)) *
      (quasarMode > 0 ? 1.35 : 1.0);

    // Jet width adapts to black hole mass.
    const jetWidthScale = Math.max(0.75, horizon * 1.25);

    // Convert camera direction into disk-local coordinates.
    const cameraDirection = normalize(
      worldToDiskLocal(sub(camera.eye, BLACK_HOLE_POSITION), tilt),
    );

    // ==========================================
    // PRESERVE WEBGL STATE
    // ==========================================

    const wasDepthTest = gl.isEnabled(gl.DEPTH_TEST);
    const wasCull = gl.isEnabled(gl.CULL_FACE);
    const wasBlend = gl.isEnabled(gl.BLEND);

    const oldDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK);

    const oldCullFace = gl.getParameter(gl.CULL_FACE_MODE);

    const oldBlendSrcRGB = gl.getParameter(gl.BLEND_SRC_RGB);

    const oldBlendDstRGB = gl.getParameter(gl.BLEND_DST_RGB);

    const oldBlendSrcAlpha = gl.getParameter(gl.BLEND_SRC_ALPHA);

    const oldBlendDstAlpha = gl.getParameter(gl.BLEND_DST_ALPHA);

    // ==========================================
    // JET RENDER STATE
    // ==========================================

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    gl.enable(gl.BLEND);

    // Transparent additive plasma.
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Do not write transparent jet surfaces into depth.
    gl.depthMask(false);

    gl.useProgram(p.handle);

    // ==========================================
    // SHADER UNIFORMS
    // ==========================================

    set1f(gl, p, "uTime", sim.simulationTime);

    set1f(gl, p, "uJetPower", power);

    set1f(gl, p, "uSpinFactor", spinFactor);

    set1f(gl, p, "uQuasarMode", quasarMode);

    set3f(gl, p, "uCameraDirection", cameraDirection);

    // ==========================================
    // RENDER BOTH JETS
    // ==========================================

    const directions = [1, -1];

    for (const direction of directions) {
      set1f(gl, p, "uJetDirection", direction);

      // Position at the corresponding black hole pole.
      const jetBase = diskLocalToWorld([0, direction * baseOffset, 0], tilt);

      // Both jets follow the disk's tilted axis.
      const rotationAngle = tilt + (direction < 0 ? PI : 0);

      const model = modelMatrix(jetBase, [1, 0, 0], rotationAngle, [
        jetWidthScale,
        jetLength,
        jetWidthScale,
      ]);

      const mvp = mat4Multiply(vp, model);

      this.drawMesh(p, this.meshes.jet, mvp);
    }

    // ==========================================
    // RESTORE WEBGL STATE
    // ==========================================

    gl.depthMask(oldDepthMask);

    gl.blendFuncSeparate(
      oldBlendSrcRGB,
      oldBlendDstRGB,
      oldBlendSrcAlpha,
      oldBlendDstAlpha,
    );

    gl.cullFace(oldCullFace);

    if (wasDepthTest) gl.enable(gl.DEPTH_TEST);
    else gl.disable(gl.DEPTH_TEST);

    if (wasCull) gl.enable(gl.CULL_FACE);
    else gl.disable(gl.CULL_FACE);

    if (wasBlend) gl.enable(gl.BLEND);
    else gl.disable(gl.BLEND);
  }

  drawBasicSphere(
    position,
    radius,
    color,
    vp,
    scaleVector = null,
    rotationAxis = [0, 1, 0],
    angle = 0,
    alpha = 1,
  ) {
    const gl = this.gl,
      p = this.programs.basic;
    const s = scaleVector || [radius, radius, radius];
    const model = modelMatrix(position, rotationAxis, angle, s),
      mvp = mat4Multiply(vp, model);
    gl.useProgram(p.handle);
    setMat4(gl, p, "uMVP", mvp);
    set4f(gl, p, "uColor", [
      color[0] / 255,
      color[1] / 255,
      color[2] / 255,
      ((color[3] ?? 255) / 255) * alpha,
    ]);
    gl.bindVertexArray(this.meshes.sphere.vao);
    gl.drawElements(
      gl.TRIANGLES,
      this.meshes.sphere.count,
      gl.UNSIGNED_SHORT,
      0,
    );
    gl.bindVertexArray(null);
  }

  drawLines(vertices, rgba, vp, mode = null) {
    if (!vertices.length) return;
    const gl = this.gl,
      d = this.dynamic,
      p = this.programs.lines;
    gl.bindVertexArray(d.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, d.linePosition);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, d.lineColor);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rgba), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.useProgram(p.handle);
    setMat4(gl, p, "uViewProjection", vp);
    gl.drawArrays(mode || gl.LINES, 0, vertices.length / 3);
    gl.bindVertexArray(null);
  }

  drawGrid(vp) {
    this.drawLines(
      Array.from(this.grid.positions),
      Array.from(this.grid.colors),
      vp,
      this.gl.LINES,
    );
  }

  drawBodyTrail(body, vp, alpha = 1) {
    if (!body.trail || body.trail.length < 2) {
      return;
    }

    const verts = [];
    const colors = [];

    const colorAlpha = (body.color[3] ?? 255) / 255;

    for (let i = 1; i < body.trail.length; i++) {
      const fade = i / (body.trail.length - 1);

      const a = ((35 + 180 * fade) / 255) * colorAlpha * alpha;

      verts.push(...body.trail[i - 1], ...body.trail[i]);

      colors.push(
        body.color[0] / 255,
        body.color[1] / 255,
        body.color[2] / 255,
        a,

        body.color[0] / 255,
        body.color[1] / 255,
        body.color[2] / 255,
        a,
      );
    }

    this.drawLines(verts, colors, vp, this.gl.LINES);
  }

  drawBodyVisual(body, vp, alpha = 1) {
    const radial = normalize(sub(body.position, BLACK_HOLE_POSITION));

    const worldUp = [0, 1, 0];

    let axis = cross(worldUp, radial);

    if (length(axis) < 1e-5) {
      axis = [1, 0, 0];
    } else {
      axis = normalize(axis);
    }

    const angle = Math.acos(clamp(dot(worldUp, radial), -1, 1));

    const stretch = 1 + body.tidalDeformation * 1.65;

    const compression = 1 - body.tidalDeformation * 0.28;

    this.drawBasicSphere(
      body.position,
      body.radius,
      body.color,
      vp,
      [
        body.radius * compression,
        body.radius * stretch,
        body.radius * compression,
      ],
      axis,
      angle,
      alpha,
    );
  }

  // Draw trajectories separately from the planet textures.
  drawBodyTrails(vp) {
    for (const body of this.sim.bodies) {
      this.drawBodyTrail(body, vp, 1);
    }
  }

  drawBody(body, vp, alpha = 1, includeTrail = true) {
    if (includeTrail) {
      this.drawBodyTrail(body, vp, alpha);
    }

    this.drawBodyVisual(body, vp, alpha);
  }

  drawBodies(vp, filter = (b) => true, alphaFn = () => 1) {
    for (const body of this.sim.bodies) {
      if (filter(body)) {
        this.drawBody(body, vp, alphaFn(body), true);
      }
    }
  }

  drawParticles(cameraOrVP, maybeVP = null) {
    // Supports both drawParticles(vp)
    // and legacy drawParticles(camera, vp).
    const vp = maybeVP ?? cameraOrVP;

    if (!vp || vp.length !== 16) {
      console.error(
        "[Singularity] drawParticles received invalid VP matrix:",
        vp,
      );
      return;
    }

    const sim = this.sim;
    const gl = this.gl;
    const d = this.dynamic;
    const diskSize = clamp(sim.diskSize ?? 1.0, 0.75, 4);
    const diskInnerRadius = sim.getDiskInnerRadius();
    const diskTilt = getDiskTiltRadians(sim);
    const points = [];
    const colors = [];
    const sizes = [];
    const tails = [];
    const tailColors = [];
    for (const p of sim.accretionDisk) {
      const r = Math.max(p.orbitRadius, 0.001),
        omega =
          Math.sqrt(sim.gravitationalParameter / (r * r * r)) *
          (1 + sim.getSpinInfluence(r));
      const turbulence = Math.sin(p.angle * 3 + sim.simulationTime * 2) * 0.008;
      const visualR = diskInnerRadius + (r - diskInnerRadius) * diskSize;
      const x = Math.cos(p.angle) * visualR,
        z = Math.sin(p.angle) * visualR,
        y = 1 + p.height + turbulence;
      const vx =
        -Math.sin(p.angle) * visualR * omega -
        Math.cos(p.angle) * p.inflowSpeed * diskSize;

      const vz =
        Math.cos(p.angle) * visualR * omega -
        Math.sin(p.angle) * p.inflowSpeed * diskSize;
      const speed = Math.max(Math.hypot(vx, vz), 0.001),
        streak = 0.08 + speed * 0.025;
      const tailLocal = [
        x - (vx / speed) * streak,
        y,
        z - (vz / speed) * streak,
      ];

      const worldPoint = diskLocalToWorld([x, y, z], diskTilt);

      const worldTail = diskLocalToWorld(tailLocal, diskTilt);

      points.push(...worldPoint);
      colors.push(p.color[0] / 255, p.color[1] / 255, p.color[2] / 255, 0.95);
      sizes.push(p.size * 2.4 * 870);
      tails.push(...worldTail, ...worldPoint);
      tailColors.push(
        p.color[0] / 255,
        p.color[1] / 255,
        p.color[2] / 255,
        0.42,
        p.color[0] / 255,
        p.color[1] / 255,
        p.color[2] / 255,
        0.75,
      );
    }
    this.drawLines(tails, tailColors, vp, gl.LINES);
    if (!points.length) return;
    gl.bindVertexArray(d.particleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, d.particlePosition);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, d.particleColor);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(colors), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, d.particleSize);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(sizes), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
    const p = this.programs.particles;
    gl.useProgram(p.handle);
    setMat4(gl, p, "uViewProjection", vp);
    set1f(gl, p, "uViewportScale", this.renderHeight / 720);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, points.length / 3);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(null);
  }

  renderBodyTarget(vp, target, filter, alphaFn = () => 1) {
    const gl = this.gl;
    // Make sure the depth buffer can be cleared.
    gl.depthMask(true);

    bindTarget(gl, target, [0, 0, 0, 0]);

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );

    // Planet texture contains only the sphere.
    // Trajectory is rendered in the base scene.
    for (const body of this.sim.bodies) {
      if (filter(body)) {
        this.drawBodyVisual(body, vp, alphaFn(body));
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  compositeTexture(target, texture, blend = true) {
    const gl = this.gl;
    bindTarget(gl, target, [0, 0, 0, 0]);
    if (blend) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    } else gl.disable(gl.BLEND);
    this.drawFullscreen(this.programs.copy, texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  renderPlanetLens(camera, cam, vp, delta = 1 / 60) {
    const gl = this.gl;
    const sim = this.sim;
    const t = this.targets;

    // =====================================
    // BLACK HOLE LENS GEOMETRY
    // =====================================

    const lensVector = sub(BLACK_HOLE_POSITION, camera.position);

    const lensDistance = length(lensVector);
    const lensAxis = normalize(lensVector);

    const rs = sim.getSchwarzschildRadius();

    const safeLensDistance = Math.max(lensDistance, rs + 0.001);

    const observerMetric = Math.sqrt(Math.max(1 - rs / safeLensDistance, 0.02));

    const criticalShadowAngle =
      (2.5980762 * rs * observerMetric) / Math.max(safeLensDistance, 0.001);

    const lensCenter = projectToScreen(
      BLACK_HOLE_POSITION,
      vp,
      this.renderWidth,
      this.renderHeight,
    );

    const aspect = this.renderWidth / this.renderHeight;

    const tanHalfFov = cam.tanHalfFov;

    const lensStrength = 1.22;

    // Smooth transition based on real render delta.
    const renderDt = clamp(Number.isFinite(delta) ? delta : 1 / 60, 0, 0.05);

    const lensSmoothing = 1 - Math.exp(-renderDt * 22);

    // =====================================
    // PER-BODY LENS STATE
    // =====================================

    const states = new Map();

    for (const body of sim.bodies) {
      const bodyDepth = dot(sub(body.position, camera.position), lensAxis);

      if (bodyDepth <= 0) {
        body.visualLensWeight = 0;
        body.visualLensWeightInitialized = true;

        states.set(body, null);
        continue;
      }

      const half = Math.max(
        body.radius * (1 + body.tidalDeformation * 1.65),
        0.001,
      );

      const depthDelta = bodyDepth - lensDistance;

      const transitionSpan = Math.max(half * 1.5, 0.025);

      const x = clamp(
        (depthDelta + transitionSpan) / (2 * transitionSpan),
        0,
        1,
      );

      const targetWeight = x * x * (3 - 2 * x);

      // Initialize or smoothly update the visual state.
      if (!body.visualLensWeightInitialized) {
        body.visualLensWeight = targetWeight;

        body.visualLensWeightInitialized = true;
      } else {
        body.visualLensWeight +=
          (targetWeight - body.visualLensWeight) * lensSmoothing;
      }

      const lens = clamp(body.visualLensWeight, 0, 1);

      const direct = 1 - lens;

      // Source-to-lens distance.
      const sourceBehindDistance = Math.max(depthDelta, 0);

      const sourceDistance = Math.max(
        lensDistance + sourceBehindDistance,
        safeLensDistance + 0.001,
      );

      // Weak-field Einstein radius.
      const einsteinRadiusSquared =
        (2 * rs * sourceBehindDistance) / (safeLensDistance * sourceDistance);

      const weakEinsteinRadius = Math.sqrt(Math.max(einsteinRadiusSquared, 0));

      // Preserve a visible strong-field response.
      const einsteinRadius = Math.max(
        weakEinsteinRadius,
        criticalShadowAngle * 1.12,
      );

      states.set(body, {
        depth: bodyDepth,
        depthDelta,
        half,
        lens,
        direct,
        einsteinRadius,
      });
    }

    const stateOf = (body) => states.get(body) || null;

    // =====================================
    // FOREGROUND PLANETS
    // =====================================

    // Render direct, undistorted planet images.
    this.renderBodyTarget(
      vp,
      t.planetFront,

      (body) => {
        const state = stateOf(body);

        return state && state.direct > 0.002;
      },

      (body) => stateOf(body)?.direct ?? 0,
    );

    // =====================================
    // BACKGROUND PLANET ACCUMULATION
    // =====================================

    bindTarget(gl, t.planetBehindLensed, [0, 0, 0, 0]);

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);

    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );

    // Composite far planets first, near planets last.
    const lensedBodies = sim.bodies
      .map((body) => ({
        body,
        state: stateOf(body),
      }))
      .filter(({ state }) => state && state.lens > 0.002)
      .sort((a, b) => b.state.depth - a.state.depth);

    let behindCount = 0;

    for (const { body, state } of lensedBodies) {
      behindCount++;

      // =================================
      // CAPTURE ONE PLANET
      // =================================

      // Restore depth writes before clearing the
      // source framebuffer's depth attachment.
      gl.depthMask(true);

      bindTarget(gl, t.planetBehindSource, [0, 0, 0, 0]);

      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.enable(gl.BLEND);

      gl.blendFuncSeparate(
        gl.SRC_ALPHA,
        gl.ONE_MINUS_SRC_ALPHA,
        gl.ONE,
        gl.ONE_MINUS_SRC_ALPHA,
      );

      // No trajectory here.
      this.drawBodyVisual(body, vp, 1);

      // =================================
      // RETURN TO LENS ACCUMULATION
      // =================================

      gl.bindFramebuffer(gl.FRAMEBUFFER, t.planetBehindLensed.framebuffer);

      gl.viewport(
        0,
        0,
        t.planetBehindLensed.width,
        t.planetBehindLensed.height,
      );

      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);

      gl.blendFuncSeparate(
        gl.SRC_ALPHA,
        gl.ONE_MINUS_SRC_ALPHA,
        gl.ONE,
        gl.ONE_MINUS_SRC_ALPHA,
      );

      // =================================
      // APPLY PLANET LENSING SHADER
      // =================================

      const p = this.programs.planetLensing;

      gl.useProgram(p.handle);

      setMat4(gl, p, "mvp", identity());

      this.setTexture(p, "texture0", t.planetBehindSource.texture, 0);

      // Disk alpha is used as an occlusion mask.
      this.setTexture(p, "uDiskMask", t.diskOnly.texture, 1);

      set2f(gl, p, "uLensCenter", lensCenter);

      set1f(gl, p, "uAspectRatio", aspect);

      set1f(gl, p, "uTanHalfFov", tanHalfFov);

      set1f(gl, p, "uEinsteinRadius", state.einsteinRadius);

      set1f(gl, p, "uShadowRadius", criticalShadowAngle);

      set1f(gl, p, "uLensWeight", state.lens);

      set1f(gl, p, "uLensStrength", lensStrength);

      set1f(gl, p, "uSpin", sim.blackHoleSpin);

      gl.bindVertexArray(this.meshes.quad.vao);

      gl.drawElements(
        gl.TRIANGLES,
        this.meshes.quad.count,
        gl.UNSIGNED_SHORT,
        0,
      );

      gl.bindVertexArray(null);
    }

    // =====================================
    // RESTORE WEBGL STATE
    // =====================================

    gl.depthMask(true);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const frontCount = [...states.values()].filter(
      (state) => state && state.direct > 0.002,
    ).length;

    return {
      frontCount,
      behindCount,
      lensCenter,
    };
  }

  render(sim, camera, options = {}) {
    const gl = this.gl,
      t = this.targets,
      cam = this.getCamera(camera),
      vp = cam.vp;
    const diskHalfExtent = getRenderedDiskHalfExtent(sim);
    if (!t.scene) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // Isolated disk-only framebuffer. This remains the source texture for the backward ray tracer.

    // =====================================
    // DISK-ONLY FRAMEBUFFER
    // =====================================

    // Transparent alpha outside the plasma.
    // Alpha is reused as the planet occlusion mask.

    bindTarget(gl, t.diskOnly, [0, 0, 0, 0]);

    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);

    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );

    this.drawDisk(cam, sim, vp);

    gl.depthMask(true);

    this.drawParticles(vp);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Base scene: grid, volumetric corona and event horizon. The disk is reconstructed in screen space below.
    bindTarget(gl, t.scene, BG);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    if (sim.showGrid) this.drawGrid(vp);
    this.drawCorona(cam, sim, vp);
    const horizon = sim.getKerrHorizonWorldRadius();
    this.drawBasicSphere(BLACK_HOLE_POSITION, horizon, [3, 4, 9, 255], vp);

    // NEW: RELATIVISTIC JETS
    this.drawJet(cam, sim, vp);

    // =====================================
    // BODY TRAJECTORY
    // =====================================

    if (!this.lensingReady) {
      gl.disable(gl.CULL_FACE);

      this.drawDisk(cam, sim, vp);
      this.drawParticles(vp);
    }

    // Trajectories are rendered into the clean
    // base scene and lensed only once.
    if (this.planetLensingReady) {
      this.drawBodyTrails(vp);
    } else {
      this.drawBodies(vp);
    }

    // If lensing cannot initialize, retain the original direct disk render as a safe fallback.
    if (!this.planetLensingReady) this.drawBodies(camera, vp);
    if (sim.isDraggingToLaunch) {
      this.drawLines(
        [...sim.launchStart, ...sim.launchEnd],
        [1, 0.8, 0.2, 1, 1, 0.8, 0.2, 1],
        vp,
        gl.LINES,
      );
      this.drawBasicSphere(sim.launchStart, 0.12, [255, 220, 80, 255], vp);
      this.drawBasicSphere(sim.launchEnd, 0.08, [255, 255, 255, 255], vp);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Top-down disk source map, using the exact original procedural disk shader.
    bindTarget(gl, t.diskMap, [0, 0, 0, 1]);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.setDiskUniforms(cam, sim, diskHalfExtent);
    this.drawMesh(this.programs.disk, this.meshes.quad, identity());
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Backward Schwarzschild photon tracing reconstructs the disk and critical photon ring.
    let processed = t.scene.texture;
    let planetInfo = {
      frontCount: 0,
      behindCount: 0,
      lensCenter: [0.5, 0.5],
    };
    if (this.lensingReady) {
      bindTarget(gl, t.lensing, [0, 0, 0, 1]);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      const p = this.programs.lensing;

      const diskInnerRadius = sim.getDiskInnerRadius();
      const diskOuterRadius = getRenderedDiskOuterRadius(sim);
      gl.useProgram(p.handle);
      setMat4(gl, p, "mvp", identity());
      this.setTexture(p, "texture0", t.scene.texture, 0);
      this.setTexture(p, "uDiskTexture", t.diskOnly.texture, 1);
      this.setTexture(p, "uDiskMap", t.diskMap.texture, 2);
      const lensCenter = projectToScreen(
        BLACK_HOLE_POSITION,
        vp,
        this.renderWidth,
        this.renderHeight,
      );
      const rs = sim.getSchwarzschildRadius(),
        shadow = 2.5980762 * rs,
        distance = length(sub(camera.position, BLACK_HOLE_POSITION));
      const observer = Math.sqrt(
        Math.max(1 - rs / Math.max(distance, rs + 0.0001), 0.02),
      );
      const core =
        (shadow * observer) / Math.max(2 * distance * cam.tanHalfFov, 0.0001);
      set2f(gl, p, "uLensCenter", lensCenter);
      set1f(gl, p, "uAspectRatio", cam.aspect);
      set1f(gl, p, "uCoreRadius", core);
      set1f(gl, p, "uSpin", sim.blackHoleSpin);
      set3f(
        gl,
        p,
        "uCameraPosition",
        sub(camera.position, BLACK_HOLE_POSITION),
      );
      set3f(gl, p, "uCameraForward", cam.forward);
      set3f(gl, p, "uCameraRight", cam.right);
      set3f(gl, p, "uCameraUp", cam.up);
      set1f(gl, p, "uTanHalfFov", cam.tanHalfFov);
      set1f(gl, p, "uSchwarzschildRadius", rs);
      set1f(gl, p, "uDiskInnerRadius", diskInnerRadius);
      set1f(gl, p, "uDiskOuterRadius", diskOuterRadius);
      set1f(gl, p, "uDiskHalfExtent", diskHalfExtent);
      set1f(gl, p, "uDiskTilt", getDiskTiltRadians(sim));
      gl.bindVertexArray(this.meshes.quad.vao);
      gl.drawElements(
        gl.TRIANGLES,
        this.meshes.quad.count,
        gl.UNSIGNED_SHORT,
        0,
      );
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      processed = t.lensing.texture;

      // =====================================
      // PLANET LENSING COMPOSITE
      // =====================================

      // Disk lensing is already complete.
      // Composite background planets first,
      // then foreground planets.

      if (this.planetLensingReady) {
        planetInfo = this.renderPlanetLens(camera, cam, vp, options.delta);

        if (planetInfo.frontCount > 0 || planetInfo.behindCount > 0) {
          bindTarget(gl, t.planetComposite, [...BG]);

          gl.disable(gl.DEPTH_TEST);
          gl.disable(gl.BLEND);

          // Base image: disk-lensed scene.
          this.drawFullscreen(this.programs.copy, processed);

          // Overlay planet layers.
          gl.enable(gl.BLEND);

          gl.blendFuncSeparate(
            gl.SRC_ALPHA,
            gl.ONE_MINUS_SRC_ALPHA,
            gl.ONE,
            gl.ONE_MINUS_SRC_ALPHA,
          );

          // Background planets:
          // already distorted and occluded.
          if (planetInfo.behindCount > 0) {
            this.drawFullscreen(
              this.programs.copy,
              t.planetBehindLensed.texture,
            );
          }

          // Foreground planets:
          // original undistorted perspective.
          if (planetInfo.frontCount > 0) {
            this.drawFullscreen(this.programs.copy, t.planetFront.texture);
          }

          gl.bindFramebuffer(gl.FRAMEBUFFER, null);

          processed = t.planetComposite.texture;
        }
      }
    }

    // Original bloom chain: bright extraction, horizontal blur, vertical blur.
    bindTarget(gl, t.bloomBright, [0, 0, 0, 1]);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    let p = this.programs.bloomBright;
    gl.useProgram(p.handle);
    setMat4(gl, p, "mvp", identity());
    this.setTexture(p, "texture0", processed, 0);
    set1f(gl, p, "uThreshold", 0.72);
    set1f(gl, p, "uStrength", 0.7);
    gl.bindVertexArray(this.meshes.quad.vao);
    gl.drawElements(gl.TRIANGLES, this.meshes.quad.count, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    bindTarget(gl, t.bloomTemp, [0, 0, 0, 1]);
    p = this.programs.bloomBlur;
    gl.useProgram(p.handle);
    setMat4(gl, p, "mvp", identity());
    this.setTexture(p, "texture0", t.bloomBright.texture, 0);
    set2f(gl, p, "uTexelSize", [
      1 / t.bloomBright.width,
      1 / t.bloomBright.height,
    ]);
    set2f(gl, p, "uDirection", [1, 0]);
    gl.bindVertexArray(this.meshes.quad.vao);
    gl.drawElements(gl.TRIANGLES, this.meshes.quad.count, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    bindTarget(gl, t.bloomBlur, [0, 0, 0, 1]);
    p = this.programs.bloomBlur;
    gl.useProgram(p.handle);
    setMat4(gl, p, "mvp", identity());
    this.setTexture(p, "texture0", t.bloomTemp.texture, 0);
    set2f(gl, p, "uTexelSize", [1 / t.bloomTemp.width, 1 / t.bloomTemp.height]);
    set2f(gl, p, "uDirection", [0, 1]);
    gl.bindVertexArray(this.meshes.quad.vao);
    gl.drawElements(gl.TRIANGLES, this.meshes.quad.count, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);

    // Cinematic ACES composite to the canvas.
    bindTarget(gl, null, [...BG]);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    p = this.programs.final;
    gl.useProgram(p.handle);
    setMat4(gl, p, "mvp", identity());
    this.setTexture(p, "texture0", processed, 0);
    this.setTexture(p, "uBloomTexture", t.bloomBlur.texture, 1);
    set1f(gl, p, "uBloomStrength", 0.0);
    set1f(gl, p, "uExposure", 0.98);
    set1f(gl, p, "uVignetteStrength", 0.12);
    set1f(gl, p, "uAspectRatio", this.width / this.height);
    gl.bindVertexArray(this.meshes.quad.vao);
    gl.drawElements(gl.TRIANGLES, this.meshes.quad.count, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);

    // Small disk-only preview, equivalent to the original debug framebuffer overlay.
    if (sim.showDiskPreview) {
      const previewW = Math.min(220, Math.floor(this.width * 0.28)),
        previewH = Math.floor(previewW * 0.56);
      gl.viewport(
        this.width - previewW - 18,
        this.height - previewH - 58,
        previewW,
        previewH,
      );
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.drawFullscreen(this.programs.copy, t.diskMap.texture);
      gl.viewport(0, 0, this.width, this.height);
      gl.disable(gl.BLEND);
    }
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.depthMask(true);
    this.frameCounter++;
    return {
      fps: this.lastFps,
      horizon,
      innerRadius: sim.getDiskInnerRadius(),
      planetInfo,
      renderWidth: this.renderWidth,
      renderHeight: this.renderHeight,
    };
  }

  updateFps(delta) {
    this.fpsTimer += delta;
    if (this.fpsTimer >= 0.5) {
      this.lastFps = Math.round(this.frameCounter / this.fpsTimer);
      this.frameCounter = 0;
      this.fpsTimer = 0;
    }
  }
  destroy() {
    this.resizeObserver?.disconnect();
    const gl = this.gl;
    Object.values(this.targets).forEach((t) => deleteTarget(gl, t));
    Object.values(this.programs).forEach((p) => gl.deleteProgram(p.handle));
    if (this.dynamic) {
      gl.deleteVertexArray(this.dynamic.lineVao);
      gl.deleteBuffer(this.dynamic.linePosition);
      gl.deleteBuffer(this.dynamic.lineColor);
      gl.deleteVertexArray(this.dynamic.particleVao);
      gl.deleteBuffer(this.dynamic.particlePosition);
      gl.deleteBuffer(this.dynamic.particleColor);
      gl.deleteBuffer(this.dynamic.particleSize);
    }
    Object.values(this.meshes).forEach((m) => {
      gl.deleteVertexArray(m.vao);
      gl.deleteBuffer(m.positionBuffer);
      if (m.uvBuffer) gl.deleteBuffer(m.uvBuffer);
      if (m.normalBuffer) gl.deleteBuffer(m.normalBuffer);
      if (m.indexBuffer) gl.deleteBuffer(m.indexBuffer);
    });
  }
}

function identity() {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}
