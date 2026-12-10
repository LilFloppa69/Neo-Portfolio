import { useCallback, useEffect, useRef, useState } from "react";
import {
  SingularitySimulation,
  BLACK_HOLE_POSITION,
  JET_QUASAR_MIN_GRAVITY,
  JET_QUASAR_MIN_DISK_SIZE,
  JET_STANDARD_POWER_MAX,
} from "./physics.js";
import { SingularityRenderer } from "./webgl.js";
import {
  add,
  sub,
  scale,
  normalize,
  cross,
  length,
  clamp,
  rand,
  randInt,
} from "./math.js";
import "./singularity.css";

function makeCamera() {
  const position = [6, 5, 7];
  const offset = sub(position, BLACK_HOLE_POSITION);
  const distance = length(offset);
  return {
    target: [...BLACK_HOLE_POSITION],
    position,
    distance,
    yaw: Math.atan2(offset[2], offset[0]),
    pitch: Math.asin(offset[1] / distance),
  };
}

function cameraPosition(camera) {
  const cp = Math.cos(camera.pitch);
  camera.position = [
    camera.target[0] + camera.distance * cp * Math.cos(camera.yaw),
    camera.target[1] + camera.distance * Math.sin(camera.pitch),
    camera.target[2] + camera.distance * cp * Math.sin(camera.yaw),
  ];
}

function rayToOrbitPlane(canvas, camera, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const x = ((clientX - rect.left) / rect.width) * 2 - 1;
  const y = 1 - ((clientY - rect.top) / rect.height) * 2;
  const forward = normalize(sub(camera.target, camera.position));
  const right = normalize(cross(forward, [0, 1, 0]));
  const up = normalize(cross(right, forward));
  const tanHalf = Math.tan((45 * Math.PI) / 180 / 2);
  const ray = normalize(
    add(
      add(forward, scale(right, x * (rect.width / rect.height) * tanHalf)),
      scale(up, y * tanHalf),
    ),
  );
  if (Math.abs(ray[1]) < 0.0001) return null;
  const distance = (BLACK_HOLE_POSITION[1] - camera.position[1]) / ray[1];
  if (distance < 0) return null;
  return add(camera.position, scale(ray, distance));
}

function wrapAngleDelta(angle) {
  if (angle > Math.PI) angle -= Math.PI * 2;
  if (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function makeTouchGesture(pointers) {
  const entries = Array.from(pointers.entries()).slice(0, 2);

  if (entries.length < 2) return null;

  const [[idA, a], [idB, b]] = entries;

  const dx = b.x - a.x;
  const dy = b.y - a.y;

  const distance = Math.max(Math.hypot(dx, dy), 1);

  const centerX = (a.x + b.x) * 0.5;
  const centerY = (a.y + b.y) * 0.5;

  const angle = Math.atan2(dy, dx);

  return {
    pointerIds: [idA, idB],

    // Initial gesture baseline
    startDistance: distance,
    startCenterX: centerX,
    startCenterY: centerY,
    startAngle: angle,

    // Last frame
    lastDistance: distance,
    lastCenterX: centerX,
    lastCenterY: centerY,
    lastAngle: angle,

    // null | zoom | rotate
    mode: null,
  };
}

function getCameraDistanceLimits(sim) {
  const diskSize = clamp(sim.diskSize ?? 1, 0.75, 4);

  const inner = sim.getDiskInnerRadius();
  const baseOuter = sim.getDiskOuterRadius();

  const renderedOuter = inner + (baseOuter - inner) * diskSize;

  return {
    minDistance: Math.max(1.5, sim.getKerrHorizonWorldRadius() * 1.35),
    maxDistance: Math.max(30, renderedOuter * 4.2),
  };
}

function format(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : "—";
}

export default function SingularityExperience() {
  const experienceRef = useRef(null);
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const controlsRef = useRef(null);
  const engineRef = useRef(null);
  const frameRef = useRef(0);
  const inputRef = useRef({
    cameraDrag: false,
    lastX: 0,
    lastY: 0,
    touchPointers: new Map(),
    touchGesture: null,
    touchLaunchPointerId: null,
    suppressTouchLaunch: false,
  });
  const [engineReady, setEngineReady] = useState(false);
  const [error, setError] = useState("");
  const [stats, setStats] = useState({
    fps: 0,
    bodies: 1,
    particles: 650,
    captured: 0,
    fragmented: 0,
    transfers: 0,
    gravity: 16,
    spin: 0.35,
    horizon: 0.48,
    inner: 1.5,
    isco: 0.75,
    diskAccreted: 0,
    energy: 0,
    angularMomentum: 0,
    carter: 0,
    diskMass: 0,
    paused: false,
    preview: false,
    grid: false,
  });
  const [gravity, setGravity] = useState(16);
  const [spin, setSpin] = useState(0.35);
  const [diskSize, setDiskSize] = useState(1.0);
  const [diskColorTemperature, setDiskColorTemperature] = useState(0);
  const [diskTilt, setDiskTilt] = useState(0);
  const [jetEnabled, setJetEnabled] = useState(false);
  const [jetPower, setJetPower] = useState(35);
  const missionStartRef = useRef(null);
  const [missionComplete, setMissionComplete] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);

  const [mobileLandscapeFallback, setMobileLandscapeFallback] = useState(false);

  const [mobilePseudoFullscreen, setMobilePseudoFullscreen] = useState(false);

  // ==========================================
  // QUASAR UNLOCK CONDITIONS
  // ==========================================

  const quasarUnlocked =
    gravity >= JET_QUASAR_MIN_GRAVITY && diskSize >= JET_QUASAR_MIN_DISK_SIZE;

  const standardJetMaxPercent = Math.round(JET_STANDARD_POWER_MAX * 100);

  const jetPowerMax = quasarUnlocked ? 100 : standardJetMaxPercent;

  const jetStatus = !jetEnabled
    ? "JET OFF"
    : !quasarUnlocked
      ? "STANDARD JET"
      : jetPower > standardJetMaxPercent
        ? "QUASAR ACTIVE"
        : "QUASAR READY";

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let renderer;
    const sim = new SingularitySimulation();
    const camera = makeCamera();
    let last = performance.now();
    let statsTimer = 0;
    try {
      renderer = new SingularityRenderer(canvas, sim);
      engineRef.current = { sim, camera, renderer };
      setEngineReady(true);
    } catch (err) {
      setError(err?.message || "Unable to initialize WebGL 2.");
      return undefined;
    }

    const loop = (now) => {
      const delta = Math.min((now - last) / 1000, 0.05);
      last = now;
      const engine = engineRef.current;
      if (!engine) return;
      engine.sim.update(delta);
      engine.renderer.updateFps(delta);
      const frameInfo = engine.renderer.render(engine.sim, engine.camera, {
        delta,
      });
      statsTimer += delta;
      if (statsTimer > 0.16) {
        statsTimer = 0;
        setStats({
          fps: frameInfo?.fps || 0,
          bodies: engine.sim.bodies.length,
          particles: engine.sim.accretionDisk.length,
          captured: engine.sim.capturedCount,
          fragmented: engine.sim.fragmentedCount,
          transfers: engine.sim.debrisTransferredCount,
          gravity: engine.sim.gravitationalParameter,
          spin: engine.sim.blackHoleSpin,
          horizon: engine.sim.getKerrHorizonWorldRadius(),
          inner: engine.sim.getDiskInnerRadius(),
          isco:
            engine.sim.getKerrISCORadius() *
            engine.sim.getGravitationalRadius(),
          diskAccreted: engine.sim.diskAccretedCount,
          energy: engine.sim.bodies[0]?.kerrEnergy ?? 0,
          angularMomentum: engine.sim.bodies[0]?.kerrAngularMomentum ?? 0,
          carter: engine.sim.bodies[0]?.kerrCarterConstant ?? 0,
          diskMass: engine.sim.diskMaterialMass,
          paused: engine.sim.paused,
          preview: engine.sim.showDiskPreview,
          grid: engine.sim.showGrid,
        });
        if (
          missionStartRef.current !== null &&
          engine.sim.capturedCount > missionStartRef.current
        )
          setMissionComplete(true);
      }
      frameRef.current = requestAnimationFrame(loop);
    };
    frameRef.current = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frameRef.current);
      engineRef.current = null;
      renderer?.destroy();
    };
  }, []);

  const runAction = useCallback((action) => {
    const engine = engineRef.current;
    if (!engine) return;
    action(engine.sim, engine.camera);
    setStats((current) => ({
      ...current,
      bodies: engine.sim.bodies.length,
      captured: engine.sim.capturedCount,
      paused: engine.sim.paused,
      preview: engine.sim.showDiskPreview,
      grid: engine.sim.showGrid,
    }));
  }, []);

  // ==========================================
  // KEEP JET POWER WITHIN UNLOCK LIMIT
  // ==========================================

  useEffect(() => {
    const maxFraction = jetPowerMax / 100;

    setJetPower((current) => Math.min(current, jetPowerMax));

    const sim = engineRef.current?.sim;

    if (sim) {
      sim.setJetPower(Math.min(sim.jetPower ?? 0.35, maxFraction));
    }
  }, [jetPowerMax]);

  const spawnChallenge = () => {
    const engine = engineRef.current;
    if (!engine) return;
    missionStartRef.current = engine.sim.capturedCount;
    setMissionComplete(false);
    const body = engine.sim.createNearCriticalBody(
      0.99999,
      [255, 100, 70, 255],
    );
    if (body.kerrValid) engine.sim.bodies.push(body);
  };

  const handleKeyDown = useCallback((event) => {
    const target = event.target;
    if (
      target &&
      (["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(
        target.tagName,
      ) ||
        target.isContentEditable)
    )
      return;
    const engine = engineRef.current;
    if (!engine) return;
    const sim = engine.sim;
    const key = event.key.toLowerCase();
    if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key))
      event.preventDefault();
    switch (key) {
      case "arrowup":
        sim.setGravityPreservingLocalVelocities(sim.gravitationalParameter + 2);
        setGravity(sim.gravitationalParameter);
        break;
      case "arrowdown":
        sim.setGravityPreservingLocalVelocities(sim.gravitationalParameter - 2);
        setGravity(sim.gravitationalParameter);
        break;
      case "arrowleft":
        sim.setSpinPreservingLocalVelocities(sim.blackHoleSpin - 0.05);
        setSpin(sim.blackHoleSpin);
        break;
      case "arrowright":
        sim.setSpinPreservingLocalVelocities(sim.blackHoleSpin + 0.05);
        setSpin(sim.blackHoleSpin);
        break;
      case "o":
        sim.bodies.push(sim.createOrbitingBody(randInt(50, 100) / 10));
        break;
      case "d":
        sim.bodies.push(sim.createFallingBody(randInt(70, 100) / 10));
        break;
      case "r":
        sim.bodies.push(sim.createOrbitingBody(randInt(70, 100) / 10, false));
        break;
      case "i": {
        const b = sim.createInclinedBody(randInt(70, 100) / 10);
        if (b.kerrValid) sim.bodies.push(b);
        break;
      }
      case "z": {
        const b = sim.createNearCriticalBody(0.99999, [255, 100, 70, 255]);
        if (b.kerrValid) sim.bodies.push(b);
        break;
      }
      case "x": {
        const b = sim.createNearCriticalBody(1.00001, [90, 210, 255, 255]);
        if (b.kerrValid) sim.bodies.push(b);
        break;
      }
      case "m":
        for (let i = 0; i < 10; i++)
          sim.bodies.push(sim.createOrbitingBody(randInt(50, 100) / 10));
        break;
      case " ":
        sim.paused = !sim.paused;
        break;
      case "c":
        sim.bodies = [];
        break;
      case "g":
        sim.showGrid = !sim.showGrid;
        break;
      case "v":
        sim.showDiskPreview = !sim.showDiskPreview;
        break;
      default:
        return;
    }
  }, []);

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  const onPointerDown = (event) => {
    const engine = engineRef.current;
    if (!engine) return;

    const canvas = canvasRef.current;
    canvas?.focus();

    // =====================================
    // MOBILE: TOUCH INPUT
    // =====================================

    if (event.pointerType === "touch") {
      event.preventDefault();

      const input = inputRef.current;

      try {
        canvas?.setPointerCapture(event.pointerId);
      } catch {}

      input.touchPointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });

      // ONE FINGER = LAUNCH OBJECT
      if (input.touchPointers.size === 1) {
        input.suppressTouchLaunch = false;
        input.touchGesture = null;
        input.touchLaunchPointerId = event.pointerId;

        const point = rayToOrbitPlane(
          canvas,
          engine.camera,
          event.clientX,
          event.clientY,
        );

        if (point) {
          engine.sim.isDraggingToLaunch = true;
          engine.sim.launchStart = point;
          engine.sim.launchEnd = point;
        }

        return;
      }

      // TWO FINGERS = CAMERA GESTURE
      if (input.touchPointers.size >= 2) {
        engine.sim.isDraggingToLaunch = false;

        input.suppressTouchLaunch = true;
        input.touchLaunchPointerId = null;

        if (input.touchPointers.size === 2) {
          input.touchGesture = makeTouchGesture(input.touchPointers);
        }
      }

      return;
    }

    // =====================================
    // DESKTOP: MOUSE INPUT
    // =====================================

    if (event.button === 2) {
      inputRef.current.cameraDrag = true;
      inputRef.current.lastX = event.clientX;
      inputRef.current.lastY = event.clientY;

      canvas?.setPointerCapture?.(event.pointerId);
    }

    if (event.button === 0) {
      const point = rayToOrbitPlane(
        canvas,
        engine.camera,
        event.clientX,
        event.clientY,
      );

      if (point) {
        engine.sim.isDraggingToLaunch = true;
        engine.sim.launchStart = point;
        engine.sim.launchEnd = point;

        canvas?.setPointerCapture?.(event.pointerId);
      }
    }
  };

  const onPointerMove = (event) => {
    const engine = engineRef.current;
    if (!engine) return;

    // =====================================
    // MOBILE: TWO-FINGER GESTURES
    // =====================================

    if (event.pointerType === "touch") {
      const input = inputRef.current;

      if (!input.touchPointers.has(event.pointerId)) return;

      input.touchPointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });

      const gesture = input.touchGesture;

      if (gesture) {
        const [idA, idB] = gesture.pointerIds;

        const a = input.touchPointers.get(idA);
        const b = input.touchPointers.get(idB);

        if (!a || !b) return;

        const dx = b.x - a.x;
        const dy = b.y - a.y;

        const currentDistance = Math.max(Math.hypot(dx, dy), 1);

        const centerX = (a.x + b.x) * 0.5;
        const centerY = (a.y + b.y) * 0.5;

        const currentAngle = Math.atan2(dy, dx);

        // =====================================
        // DETECT GESTURE MODE
        // =====================================

        const pinchChange =
          Math.abs(currentDistance - gesture.startDistance) /
          gesture.startDistance;

        const centerMovement = Math.hypot(
          centerX - gesture.startCenterX,
          centerY - gesture.startCenterY,
        );

        const twistMovement = Math.abs(
          wrapAngleDelta(currentAngle - gesture.startAngle),
        );

        // Lock the gesture to ONE mode.
        // Pinch always gets priority when distance changes enough.

        if (!gesture.mode) {
          if (pinchChange >= 0.035) {
            gesture.mode = "zoom";
          } else if (centerMovement >= 10 || twistMovement >= 0.06) {
            gesture.mode = "rotate";
          }
        }

        const camera = engine.camera;

        // =====================================
        // MODE 1: PINCH ZOOM ONLY
        // =====================================

        if (gesture.mode === "zoom") {
          const zoomFactor = gesture.lastDistance / currentDistance;

          const limits = getCameraDistanceLimits(engine.sim);

          camera.distance = clamp(
            camera.distance * zoomFactor,
            limits.minDistance,
            limits.maxDistance,
          );

          // Update baseline.
          gesture.lastDistance = currentDistance;
          gesture.lastCenterX = centerX;
          gesture.lastCenterY = centerY;
          gesture.lastAngle = currentAngle;

          // IMPORTANT:
          // Do not modify yaw or pitch during zoom.
          cameraPosition(camera);

          return;
        }

        // =====================================
        // MODE 2: ROTATION ONLY
        // =====================================

        if (gesture.mode === "rotate") {
          const centerDeltaX = centerX - gesture.lastCenterX;

          const centerDeltaY = centerY - gesture.lastCenterY;

          const angleDelta = wrapAngleDelta(currentAngle - gesture.lastAngle);

          // Horizontal movement = yaw
          camera.yaw -= centerDeltaX * 0.005;

          // Vertical movement = pitch
          camera.pitch = clamp(camera.pitch - centerDeltaY * 0.005, -1.5, 1.5);

          // Two-finger twist = additional yaw rotation
          camera.yaw -= angleDelta * 0.8;

          // Update baseline.
          gesture.lastDistance = currentDistance;
          gesture.lastCenterX = centerX;
          gesture.lastCenterY = centerY;
          gesture.lastAngle = currentAngle;

          // IMPORTANT:
          // Do not modify distance during rotation.
          cameraPosition(camera);

          return;
        }

        // No gesture selected yet.
        return;
      }

      // ONE FINGER = UPDATE LAUNCH DIRECTION
      if (
        !input.suppressTouchLaunch &&
        input.touchLaunchPointerId === event.pointerId &&
        engine.sim.isDraggingToLaunch
      ) {
        const point = rayToOrbitPlane(
          canvasRef.current,
          engine.camera,
          event.clientX,
          event.clientY,
        );

        if (point) {
          engine.sim.launchEnd = point;
        }
      }

      return;
    }

    // =====================================
    // DESKTOP: MOUSE CAMERA ROTATION
    // =====================================

    const input = inputRef.current;

    if (input.cameraDrag) {
      const dx = event.clientX - input.lastX;
      const dy = event.clientY - input.lastY;

      input.lastX = event.clientX;
      input.lastY = event.clientY;

      engine.camera.yaw -= dx * 0.005;

      engine.camera.pitch = clamp(engine.camera.pitch - dy * 0.005, -1.5, 1.5);

      cameraPosition(engine.camera);
    }

    // LEFT MOUSE = LAUNCH
    if (engine.sim.isDraggingToLaunch && event.buttons & 1) {
      const point = rayToOrbitPlane(
        canvasRef.current,
        engine.camera,
        event.clientX,
        event.clientY,
      );

      if (point) {
        engine.sim.launchEnd = point;
      }
    }
  };

  const onPointerUp = (event) => {
    const engine = engineRef.current;
    if (!engine) return;

    // =====================================
    // MOBILE: FINISH TOUCH
    // =====================================

    if (event.pointerType === "touch") {
      const input = inputRef.current;

      const isSingleFingerLaunch =
        input.touchPointers.size === 1 &&
        !input.suppressTouchLaunch &&
        input.touchLaunchPointerId === event.pointerId &&
        engine.sim.isDraggingToLaunch;

      if (isSingleFingerLaunch) {
        const point = rayToOrbitPlane(
          canvasRef.current,
          engine.camera,
          event.clientX,
          event.clientY,
        );

        if (point) {
          engine.sim.launchEnd = point;
        }

        engine.sim.launchBody(engine.sim.launchStart, engine.sim.launchEnd);

        engine.sim.isDraggingToLaunch = false;
      }

      input.touchPointers.delete(event.pointerId);

      if (input.touchPointers.size === 0) {
        input.touchGesture = null;
        input.touchLaunchPointerId = null;
        input.suppressTouchLaunch = false;
        engine.sim.isDraggingToLaunch = false;
      } else {
        // Never turn the remaining finger into an accidental launch.
        input.suppressTouchLaunch = true;
        input.touchLaunchPointerId = null;
        engine.sim.isDraggingToLaunch = false;

        input.touchGesture =
          input.touchPointers.size >= 2
            ? makeTouchGesture(input.touchPointers)
            : null;
      }

      return;
    }

    // =====================================
    // DESKTOP: FINISH MOUSE INPUT
    // =====================================

    if (event.button === 2) {
      inputRef.current.cameraDrag = false;
    }

    if (event.button === 0 && engine.sim.isDraggingToLaunch) {
      const point = rayToOrbitPlane(
        canvasRef.current,
        engine.camera,
        event.clientX,
        event.clientY,
      );

      if (point) {
        engine.sim.launchEnd = point;
      }

      engine.sim.launchBody(engine.sim.launchStart, engine.sim.launchEnd);

      engine.sim.isDraggingToLaunch = false;
    }
  };

  const onPointerCancel = (event) => {
    const engine = engineRef.current;
    if (!engine) return;

    if (event.pointerType === "touch") {
      const input = inputRef.current;

      input.touchPointers.delete(event.pointerId);

      input.touchLaunchPointerId = null;
      input.suppressTouchLaunch = true;

      engine.sim.isDraggingToLaunch = false;

      input.touchGesture =
        input.touchPointers.size >= 2
          ? makeTouchGesture(input.touchPointers)
          : null;

      if (input.touchPointers.size === 0) {
        input.suppressTouchLaunch = false;
      }

      return;
    }

    inputRef.current.cameraDrag = false;
    engine.sim.isDraggingToLaunch = false;
  };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const handleWheel = (event) => {
      event.preventDefault();

      const engine = engineRef.current;
      if (!engine) return;

      const { minDistance, maxDistance } = getCameraDistanceLimits(engine.sim);

      const zoomFactor = Math.exp(event.deltaY * 0.001);

      engine.camera.distance = clamp(
        engine.camera.distance * zoomFactor,
        minDistance,
        maxDistance,
      );

      cameraPosition(engine.camera);
    };

    stage.addEventListener("wheel", handleWheel, {
      passive: false,
    });

    return () => {
      stage.removeEventListener("wheel", handleWheel);
    };
  }, []);

  const addOrbit = () =>
    runAction((sim) =>
      sim.bodies.push(sim.createOrbitingBody(randInt(50, 100) / 10)),
    );
  const addDrop = () =>
    runAction((sim) =>
      sim.bodies.push(sim.createFallingBody(randInt(70, 100) / 10)),
    );
  const addRetrograde = () =>
    runAction((sim) =>
      sim.bodies.push(sim.createOrbitingBody(randInt(70, 100) / 10, false)),
    );
  const addInclined = () =>
    runAction((sim) => {
      const b = sim.createInclinedBody(randInt(70, 100) / 10);
      if (b.kerrValid) sim.bodies.push(b);
    });
  const addCapture = () =>
    runAction((sim) => {
      const b = sim.createNearCriticalBody(0.99999, [255, 100, 70, 255]);
      if (b.kerrValid) sim.bodies.push(b);
    });
  const addFlyby = () =>
    runAction((sim) => {
      const b = sim.createNearCriticalBody(1.00001, [90, 210, 255, 255]);
      if (b.kerrValid) sim.bodies.push(b);
    });

  const toggleFullscreen = async () => {
    const isMobile = window.matchMedia("(max-width: 900px)").matches;

    // Exit native fullscreen.
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch (err) {
        console.warn("Unable to exit fullscreen.", err);
      }
      return;
    }

    // Exit CSS fullscreen fallback.
    if (mobilePseudoFullscreen) {
      setMobilePseudoFullscreen(false);
      setIsFullscreen(false);
      setMobileControlsOpen(false);
      setMobileLandscapeFallback(false);
      return;
    }

    // Mobile fullscreen uses the entire experience.
    // Desktop fullscreen keeps the original stage-only behavior.
    const target = isMobile ? experienceRef.current : stageRef.current;

    if (!target) return;

    try {
      if (typeof target.requestFullscreen !== "function") {
        throw new Error("Fullscreen API unavailable.");
      }

      await target.requestFullscreen();

      if (isMobile) {
        const orientation = window.screen?.orientation;

        if (typeof orientation?.lock === "function") {
          try {
            await orientation.lock("landscape");
            setMobileLandscapeFallback(false);
          } catch {
            setMobileLandscapeFallback(true);
          }
        } else {
          setMobileLandscapeFallback(true);
        }
      }
    } catch (err) {
      if (isMobile) {
        // Fallback for browsers without element fullscreen support.
        setMobilePseudoFullscreen(true);
        setIsFullscreen(true);
        setMobileLandscapeFallback(true);
      } else {
        console.warn("Fullscreen request was not accepted.", err);
      }
    }
  };

  useEffect(() => {
    const update = () => {
      const active = Boolean(document.fullscreenElement);

      if (active) {
        setIsFullscreen(true);
      } else if (!mobilePseudoFullscreen) {
        setIsFullscreen(false);
        setMobileControlsOpen(false);
        setMobileLandscapeFallback(false);

        try {
          window.screen?.orientation?.unlock?.();
        } catch {}
      }
    };

    document.addEventListener("fullscreenchange", update);

    return () => {
      document.removeEventListener("fullscreenchange", update);
    };
  }, [mobilePseudoFullscreen]);

  useEffect(() => {
    if (!mobilePseudoFullscreen) return undefined;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setMobilePseudoFullscreen(false);
        setIsFullscreen(false);
        setMobileControlsOpen(false);
        setMobileLandscapeFallback(false);
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleEscape);
    };
  }, [mobilePseudoFullscreen]);

  return (
    <section
      ref={experienceRef}
      className={[
        "singularity-experience",
        mobileLandscapeFallback ? "is-mobile-landscape-fallback" : "",
        mobilePseudoFullscreen ? "is-mobile-pseudo-fullscreen" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="singularity-meta-row">
        <div className="singularity-live">
          <span className="singularity-live-dot" /> WEBGL 2 SIMULATION
        </div>
        <div className="singularity-meta-tags">
          <span>JAVASCRIPT</span>
          <span>WEBGL 2</span>
          <span>GLSL ES 3.00</span>
          <span>REAL-TIME PHYSICS</span>
        </div>
      </div>

      <div className="singularity-stage" ref={stageRef}>
        <canvas
          ref={canvasRef}
          className="singularity-canvas"
          tabIndex={0}
          aria-label="Interactive black hole simulation. Drag with the right mouse button to orbit the camera, scroll to zoom, and drag with the left mouse button to launch an object."
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
        />
        <div className="singularity-stage-topline">
          <span>EVENT HORIZON / FIELD STUDY 01</span>
          <div className="singularity-stage-actions">
            <span className={stats.paused ? "is-paused" : ""}>
              {stats.paused ? "PAUSED" : "LIVE"}
            </span>
            <button
              type="button"
              onClick={() => {
                if (
                  document.fullscreenElement === experienceRef.current ||
                  mobilePseudoFullscreen
                ) {
                  setMobileControlsOpen(true);
                } else {
                  controlsRef.current?.scrollIntoView({
                    behavior: "smooth",
                    block: "center",
                  });
                }
              }}
            >
              FOCUS CONTROLS
            </button>
            <button type="button" onClick={toggleFullscreen}>
              {isFullscreen ? "EXIT FULLSCREEN" : "FULLSCREEN ↗"}
            </button>
          </div>
        </div>
        <div className="singularity-hud-left">
          <span>
            GM <b>{format(stats.gravity, 1)}</b>
          </span>
          <span>
            SPIN <b>{format(stats.spin, 2)}</b>
          </span>
          <span>
            HORIZON <b>{format(stats.horizon, 3)}</b>
          </span>
          <span>
            ISCO <b>{format(stats.isco, 2)}</b>
          </span>
          <span>
            DISK IN <b>{format(stats.inner, 2)}</b>
          </span>
        </div>
        <div className="singularity-hud-right">
          <strong>
            {stats.fps || "—"} <small>FPS</small>
          </strong>
          <span>{stats.bodies} ACTIVE BODIES</span>
        </div>
        {stats.preview && (
          <div className="singularity-preview-label">DISK ONLY BUFFER</div>
        )}
        {!engineReady && !error && (
          <div className="singularity-loading">INITIALIZING WEBGL 2…</div>
        )}
        {error && (
          <div className="singularity-error">
            <b>SIMULATION UNAVAILABLE</b>
            <span>{error}</span>
          </div>
        )}
        <div className="singularity-stage-bottom">
          <span>LEFT DRAG · LAUNCH OBJECT</span>
          <span>RIGHT DRAG · ORBIT CAMERA</span>
          <span>SCROLL · ZOOM</span>
        </div>

        <button
          type="button"
          className="singularity-mobile-controls-toggle"
          aria-controls="singularity-dashboard"
          aria-expanded={mobileControlsOpen}
          onClick={() => setMobileControlsOpen((current) => !current)}
        >
          <span aria-hidden="true">{mobileControlsOpen ? "×" : "☷"}</span>

          {mobileControlsOpen ? "CLOSE CONTROLS" : "CONTROLS"}
        </button>
      </div>

      <div
        id="singularity-dashboard"
        className={`singularity-dashboard ${
          mobileControlsOpen ? "is-mobile-open" : ""
        }`}
        ref={controlsRef}
      >
        <div className="singularity-control-panel">
          <div className="singularity-panel-heading">
            <div>
              <span className="singularity-eyebrow">CONTROL DECK / 01</span>
              <h3>Shape the system.</h3>
            </div>
            <button
              type="button"
              className="singularity-reset"
              onClick={() => {
                runAction((sim) => sim.reset());
                setGravity(16);
                setSpin(0.35);
                setDiskSize(1.0);
                setDiskColorTemperature(0);
                setDiskTilt(0);
                setJetEnabled(false);
                setJetPower(35);
              }}
            >
              RESET SYSTEM ↺
            </button>
          </div>
          <div className="singularity-slider-grid">
            <label className="singularity-slider">
              <span>
                Gravitational parameter <b>{format(gravity, 1)} GM</b>
              </span>
              <input
                type="range"
                min="2"
                max="80"
                step="1"
                value={gravity}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  setGravity(value);
                  runAction((sim) =>
                    sim.setGravityPreservingLocalVelocities(value),
                  );
                }}
              />
            </label>
            <label className="singularity-slider">
              <span>
                Black hole spin <b>{format(spin, 2)}</b>
              </span>
              <input
                type="range"
                min="-0.95"
                max="0.95"
                step="0.01"
                value={spin}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  setSpin(value);
                  runAction((sim) =>
                    sim.setSpinPreservingLocalVelocities(value),
                  );
                }}
              />
            </label>
            <label className="singularity-slider">
              <span>
                Accretion disk size <b>{format(diskSize, 2)}×</b>
              </span>

              <input
                type="range"
                min="0.75"
                max="4"
                step="0.01"
                value={diskSize}
                onChange={(e) => {
                  const value = Number(e.target.value);

                  setDiskSize(value);

                  runAction((sim) => {
                    sim.diskSize = value;
                  });
                }}
              />
            </label>

            <label className="singularity-slider">
              <span>
                Disk color <b>{format(diskColorTemperature, 0)}</b>
              </span>

              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={diskColorTemperature}
                onChange={(e) => {
                  const value = Number(e.target.value);

                  setDiskColorTemperature(value);

                  runAction((sim) => {
                    sim.diskColorTemperature = value;
                  });
                }}
              />
            </label>

            <label className="singularity-slider">
              <span>
                Accretion disk tilt <b>{format(diskTilt, 0)}°</b>
              </span>

              <input
                type="range"
                min="-90"
                max="90"
                step="1"
                value={diskTilt}
                onChange={(e) => {
                  const value = Number(e.target.value);

                  setDiskTilt(value);

                  runAction((sim) => {
                    sim.diskTilt = value;
                  });
                }}
              />
            </label>

            <div className="singularity-jet-control">
              {/* JET CHECKBOX */}

              {/* <label className="singularity-jet-toggle">
                <span>
                  <input
                    type="checkbox"
                    checked={jetEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;

                      setJetEnabled(checked);

                      runAction((sim) => {
                        sim.jetEnabled = checked;
                      });
                    }}
                  />
                  Relativistic Jets
                </span>

                <b>{jetStatus}</b>
              </label> */}

              {/* JET POWER SLIDER */}

              {/* <label className="singularity-slider singularity-jet-power">
                <span>
                  Jet power
                  <b>{format(jetPower, 0)}%</b>
                </span>

                <input
                  type="range"
                  min="0"
                  max={jetPowerMax}
                  step="1"
                  value={Math.min(jetPower, jetPowerMax)}
                  onChange={(e) => {
                    const value = Number(e.target.value);

                    setJetPower(value);

                    runAction((sim) => {
                      sim.setJetPower(value / 100);
                    });
                  }}
                />
              </label> */}

              {/* QUASAR REQUIREMENTS */}

              {/* <small className="singularity-jet-requirements">
                {quasarUnlocked
                  ? "QUASAR UNLOCKED · POWER ABOVE 70% TO ACTIVATE"
                  : `QUASAR LOCKED · REQUIRES ${JET_QUASAR_MIN_GRAVITY} GM + ${JET_QUASAR_MIN_DISK_SIZE.toFixed(2)}× DISK`}
              </small> */}
            </div>
          </div>
          <div className="singularity-button-grid">
            <button type="button" onClick={addOrbit}>
              + PROGRADE ORBIT <kbd>O</kbd>
            </button>
            <button type="button" onClick={addRetrograde}>
              + RETROGRADE <kbd>R</kbd>
            </button>
            <button type="button" onClick={addDrop}>
              + FALLING BODY <kbd>D</kbd>
            </button>
            <button type="button" onClick={addInclined}>
              + INCLINED ORBIT <kbd>I</kbd>
            </button>
            <button type="button" onClick={addCapture}>
              NEAR-CRITICAL CAPTURE <kbd>Z</kbd>
            </button>
            <button type="button" onClick={addFlyby}>
              NEAR-CRITICAL FLYBY <kbd>X</kbd>
            </button>
          </div>
          <div className="singularity-utility-row">
            <button
              type="button"
              onClick={() =>
                runAction((sim) => {
                  for (let i = 0; i < 10; i++)
                    sim.bodies.push(
                      sim.createOrbitingBody(randInt(50, 100) / 10),
                    );
                })
              }
            >
              SPAWN 10 <kbd>M</kbd>
            </button>
            <button
              type="button"
              onClick={() =>
                runAction((sim) => {
                  sim.paused = !sim.paused;
                })
              }
            >
              {stats.paused ? "RESUME" : "PAUSE"} <kbd>SPACE</kbd>
            </button>
            <button
              type="button"
              onClick={() =>
                runAction((sim) => {
                  sim.showGrid = !sim.showGrid;
                })
              }
            >
              {stats.grid ? "HIDE GRID" : "SHOW GRID"} <kbd>G</kbd>
            </button>
            <button
              type="button"
              onClick={() =>
                runAction((sim) => {
                  sim.showDiskPreview = !sim.showDiskPreview;
                })
              }
            >
              {stats.preview ? "HIDE DISK" : "DISK PREVIEW"} <kbd>V</kbd>
            </button>
            <button
              type="button"
              className="singularity-clear"
              onClick={() =>
                runAction((sim) => {
                  sim.bodies = [];
                })
              }
            >
              CLEAR BODIES <kbd>C</kbd>
            </button>
          </div>
        </div>

        <aside className="singularity-data-panel">
          <span className="singularity-eyebrow">LIVE TELEMETRY / 02</span>
          <div className="singularity-telemetry-grid">
            <div>
              <strong>{stats.bodies}</strong>
              <span>ACTIVE BODIES</span>
            </div>
            <div>
              <strong>{stats.particles}</strong>
              <span>DISK PARTICLES</span>
            </div>
            <div>
              <strong>{stats.captured}</strong>
              <span>CAPTURED</span>
            </div>
            <div>
              <strong>{stats.fragmented}</strong>
              <span>DISRUPTIONS</span>
            </div>
            <div>
              <strong>{stats.transfers}</strong>
              <span>DISK TRANSFERS</span>
            </div>
            <div>
              <strong>{stats.diskAccreted}</strong>
              <span>INNER FLOW</span>
            </div>
            <div>
              <strong>{format(stats.diskMass, 4)}</strong>
              <span>DISK MASS</span>
            </div>
            <div>
              <strong>{format(stats.isco, 2)}</strong>
              <span>ISCO RADIUS</span>
            </div>
          </div>
          <div className="singularity-geodesic-readout">
            <span className="singularity-eyebrow">GEODESIC CONSTANTS</span>
            <p>
              <b>E</b> {format(stats.energy, 3)} <b>Lz</b>{" "}
              {format(stats.angularMomentum, 3)} <b>Q</b>{" "}
              {format(stats.carter, 3)}
            </p>
          </div>
          {/* <div className="singularity-mission">
            <span className="singularity-eyebrow">FIELD CHALLENGE / 03</span>
            <h4>
              {missionComplete ? "Capture confirmed." : "Cross the horizon."}
            </h4>
            <p>
              {missionComplete
                ? "The near-critical test body has crossed the capture boundary."
                : "Launch the near-critical test particle and try to send it into the event horizon."}
            </p>
            <button type="button" onClick={spawnChallenge}>
              {missionComplete ? "RUN AGAIN ↗" : "START CHALLENGE ↗"}
            </button>
          </div> */}
        </aside>
      </div>

      <div className="singularity-instructions">
        <div>
          <span className="singularity-eyebrow">HOW TO EXPLORE</span>
          <p>
            Drag inside the simulation to launch a body. Change the camera angle
            to see how the disk bends around the shadow, then experiment with
            spin and gravity.
          </p>
        </div>
        <div className="singularity-shortcuts">
          <span>
            <kbd>↑ / ↓</kbd> Gravity
          </span>
          <span>
            <kbd>← / →</kbd> Spin
          </span>
          <span>
            <kbd>SPACE</kbd> Pause
          </span>
          <span>
            <kbd>RMB</kbd> Camera
          </span>
          <span>
            <kbd>WHEEL</kbd> Zoom
          </span>
        </div>
      </div>
    </section>
  );
}
