import {
  PI,
  clamp,
  add,
  sub,
  scale,
  dot,
  cross,
  length,
  normalize,
  randInt,
  finite3,
} from "./math.js";

export const SIM_LIGHT_SPEED = 8.0;
export const MIN_CAPTURE_RADIUS = 0.06;
export const DISK_INNER_RADIUS = 1.28;
export const DISK_OUTER_RADIUS = 5.5;
export const DISK_RADIAL_WIDTH = DISK_OUTER_RADIUS - DISK_INNER_RADIUS;
export const JET_QUASAR_MIN_GRAVITY = 55;
export const JET_QUASAR_MIN_DISK_SIZE = 3.0;
export const JET_STANDARD_POWER_MAX = 0.7;
export const DISK_SHADER_INFLOW = 0.035;
export const BLACK_HOLE_POSITION = [0, 1, 0];
const KERR_HALF_PI = Math.PI * 0.5;

// ==========================================
// JET & QUASAR CONFIGURATION
// ==========================================

// Maximum power for ordinary relativistic jets.
const JET_STANDARD_MAX_POWER = 0.7;

// Quasar mode begins at 85% power.
const JET_QUASAR_MIN_POWER = 0.85;

// Gameplay requirements for Quasar unlock.
const QUASAR_MIN_GRAVITY = 60.0;
const QUASAR_MIN_DISK_OUTER_RADIUS = 17.0;

// Disk visual scaling limits.
const JET_DISK_SIZE_MIN = 0.75;
const JET_DISK_SIZE_MAX = 4.0;

export class SingularitySimulation {
  constructor() {
    this.gravitationalParameter = 16.0;
    this.blackHoleSpin = 0.35;
    this.diskSize = 1.0;
    this.diskTilt = 0;
    this.diskColorTemperature = 0;

    // Jet configuration
    this.jetEnabled = false;
    this.jetPower = 0.35;

    this.bodies = [];
    this.accretionDisk = [];
    this.simulationTime = 0;
    this.paused = false;
    this.showGrid = false;
    this.showDiskPreview = false;
    this.capturedCount = 0;
    this.fragmentedCount = 0;
    this.debrisTransferredCount = 0;
    this.diskAccretedCount = 0;
    this.diskMaterialMass = 0;
    this.launchStart = [...BLACK_HOLE_POSITION];
    this.launchEnd = [...BLACK_HOLE_POSITION];
    this.isDraggingToLaunch = false;
    this.spawnDefaults();
  }

  getSchwarzschildRadius() {
    return (
      (2 * this.gravitationalParameter) / (SIM_LIGHT_SPEED * SIM_LIGHT_SPEED)
    );
  }
  getGravitationalRadius() {
    return this.gravitationalParameter / (SIM_LIGHT_SPEED * SIM_LIGHT_SPEED);
  }
  getDimensionlessKerrSpin() {
    return clamp(this.blackHoleSpin, -0.95, 0.95);
  }
  getKerrHorizonRadius() {
    const a = this.getDimensionlessKerrSpin();
    return 1 + Math.sqrt(Math.max(1 - a * a, 0));
  }
  getKerrHorizonWorldRadius() {
    return this.getGravitationalRadius() * this.getKerrHorizonRadius();
  }
  getCaptureRadius() {
    return Math.max(
      MIN_CAPTURE_RADIUS,
      this.getKerrHorizonWorldRadius() * 1.01,
    );
  }
  getKerrISCOForOrbitDirection(direction) {
    const aAligned =
      this.getDimensionlessKerrSpin() * (direction >= 0 ? 1 : -1);
    const a2 = aAligned * aAligned;
    const z1 =
      1 +
      Math.cbrt(1 - a2) * (Math.cbrt(1 + aAligned) + Math.cbrt(1 - aAligned));
    const z2 = Math.sqrt(3 * a2 + z1 * z1);
    const sign = aAligned >= 0 ? 1 : -1;
    const radicand = Math.max((3 - z1) * (3 + z1 + 2 * z2), 0);
    return 3 + z2 - sign * Math.sqrt(radicand);
  }
  getKerrISCORadius() {
    const spin = this.getDimensionlessKerrSpin();
    return this.getKerrISCOForOrbitDirection(spin >= 0 ? 1 : -1);
  }
  getDiskInnerRadius() {
    const iscoWorld = this.getKerrISCORadius() * this.getGravitationalRadius();

    const physicalInner = Math.max(
      DISK_INNER_RADIUS * 0.55,
      Math.max(iscoWorld * 1.07, this.getKerrHorizonWorldRadius() * 1.45),
    );

    return physicalInner;
  }

  getDiskOuterRadius() {
    return this.getDiskInnerRadius() + DISK_RADIAL_WIDTH;
  }

  // ==========================================
  // JET & QUASAR SYSTEM
  // ==========================================

  // Calculate the actual rendered outer disk radius.
  getRenderedDiskOuterRadius() {
    const diskSize = clamp(
      this.diskSize ?? 1.0,
      JET_DISK_SIZE_MIN,
      JET_DISK_SIZE_MAX,
    );

    const inner = this.getDiskInnerRadius();
    const baseOuter = this.getDiskOuterRadius();

    return inner + (baseOuter - inner) * diskSize;
  }

  // Check whether Quasar requirements are fulfilled.
  isQuasarUnlocked() {
    const massRequirement = this.gravitationalParameter >= QUASAR_MIN_GRAVITY;

    const diskRequirement =
      this.getRenderedDiskOuterRadius() >= QUASAR_MIN_DISK_OUTER_RADIUS;

    return massRequirement && diskRequirement;
  }

  // Maximum available jet power.
  getJetPowerLimit() {
    return this.isQuasarUnlocked() ? 1.0 : JET_STANDARD_MAX_POWER;
  }

  // Current effective jet power.
  getJetPower() {
    const value = Number.isFinite(this.jetPower) ? this.jetPower : 0.35;

    return clamp(value, 0, this.getJetPowerLimit());
  }

  // Enable / disable jet.
  setJetEnabled(enabled) {
    this.jetEnabled = Boolean(enabled);
  }

  // Change jet power.
  setJetPower(value) {
    const next = Number(value);

    this.jetPower = clamp(
      Number.isFinite(next) ? next : 0,
      0,
      this.getJetPowerLimit(),
    );

    return this.jetPower;
  }

  // Update disk size and maintain jet power limit.
  setDiskSize(value) {
    const next = Number(value);

    if (!Number.isFinite(next)) {
      return this.diskSize;
    }

    this.diskSize = clamp(next, JET_DISK_SIZE_MIN, JET_DISK_SIZE_MAX);

    this.clampJetPowerToLimit();

    return this.diskSize;
  }

  // Keep power within the currently unlocked range.
  clampJetPowerToLimit() {
    const current = Number.isFinite(this.jetPower) ? this.jetPower : 0.35;

    this.jetPower = clamp(current, 0, this.getJetPowerLimit());

    return this.jetPower;
  }

  // Check whether the simulation is currently in Quasar mode.
  isQuasarMode() {
    return (
      this.isQuasarUnlocked() && this.getJetPower() >= JET_QUASAR_MIN_POWER
    );
  }

  // Black hole spin contribution to jet intensity.
  getJetSpinFactor() {
    return clamp(Math.abs(this.getDimensionlessKerrSpin()) / 0.95, 0, 1);
  }

  getCoronaOuterRadius() {
    const h = this.getKerrHorizonWorldRadius();
    return Math.max(h * 1.85, h + 0.04);
  }
  getSpinInfluence(radius) {
    const safe = Math.max(radius, this.getSchwarzschildRadius());
    return (
      clamp(this.blackHoleSpin, -0.95, 0.95) *
      0.25 *
      Math.pow(this.getSchwarzschildRadius() / Math.max(safe, 0.001), 1.5)
    );
  }

  // ==========================================
  // RELATIVISTIC JET SYSTEM
  // ==========================================

  getJetSpinFactor() {
    const normalizedSpin = Math.abs(this.getDimensionlessKerrSpin()) / 0.95;

    return Math.pow(clamp(normalizedSpin, 0, 1), 1.5);
  }

  isQuasarUnlocked() {
    return (
      this.gravitationalParameter >= JET_QUASAR_MIN_GRAVITY &&
      this.diskSize >= JET_QUASAR_MIN_DISK_SIZE
    );
  }

  setJetPower(value) {
    const maxPower = this.isQuasarUnlocked() ? 1.0 : JET_STANDARD_POWER_MAX;

    this.jetPower = clamp(Number(value) || 0, 0, maxPower);
  }

  getJetPower() {
    const maxPower = this.isQuasarUnlocked() ? 1.0 : JET_STANDARD_POWER_MAX;

    return clamp(this.jetPower ?? 0.35, 0, maxPower);
  }

  isQuasarMode() {
    return (
      this.jetEnabled &&
      this.isQuasarUnlocked() &&
      this.getJetPower() > JET_STANDARD_POWER_MAX
    );
  }

  evaluateKerrMetric(radius, theta) {
    const a = this.getDimensionlessKerrSpin();
    if (
      !Number.isFinite(radius) ||
      !Number.isFinite(theta) ||
      radius <= this.getKerrHorizonRadius()
    )
      return { valid: false };
    const r2 = radius * radius,
      a2 = a * a;
    const sinTheta = Math.sin(theta),
      cosTheta = Math.cos(theta);
    const sin2 = Math.max(sinTheta * sinTheta, 1e-12),
      cos2 = cosTheta * cosTheta;
    const sigma = r2 + a2 * cos2;
    const delta = r2 - 2 * radius + a2;
    const A = (r2 + a2) * (r2 + a2) - a2 * delta * sin2;
    if (sigma <= 0 || delta <= 0 || A <= 0) return { valid: false };
    const lapse = Math.sqrt((sigma * delta) / A);
    const frameDragging = (2 * a * radius) / A;
    const gPhiPhi = (A * sin2) / sigma;
    return {
      sigma,
      delta,
      A,
      lapse,
      frameDragging,
      gPhiPhi,
      valid: [lapse, frameDragging, gPhiPhi].every(Number.isFinite),
    };
  }
  kerrRadialPotential(r, E, L, Q) {
    const a = this.getDimensionlessKerrSpin(),
      r2 = r * r,
      delta = r2 - 2 * r + a * a;
    const P = E * (r2 + a * a) - a * L,
      angularTerm = L - a * E;
    return P * P - delta * (r2 + angularTerm * angularTerm + Q);
  }
  kerrRadialPotentialDerivative(r, E, L, Q) {
    const a = this.getDimensionlessKerrSpin(),
      r2 = r * r,
      delta = r2 - 2 * r + a * a;
    const P = E * (r2 + a * a) - a * L,
      angularTerm = L - a * E,
      B = r2 + angularTerm * angularTerm + Q;
    return 4 * E * r * P - 2 * (r - 1) * B - 2 * r * delta;
  }
  kerrPolarPotential(theta, E, L, Q) {
    const a = this.getDimensionlessKerrSpin(),
      sinTheta = Math.max(Math.abs(Math.sin(theta)), 1e-8),
      cosTheta = Math.cos(theta);
    return (
      Q -
      cosTheta *
        cosTheta *
        (a * a * (1 - E * E) + (L * L) / (sinTheta * sinTheta))
    );
  }
  kerrPolarPotentialDerivative(theta, E, L) {
    const a = this.getDimensionlessKerrSpin(),
      sinTheta = Math.max(Math.abs(Math.sin(theta)), 1e-8),
      cosTheta = Math.cos(theta);
    return (
      2 * cosTheta * sinTheta * a * a * (1 - E * E) +
      (2 * L * L * cosTheta) / (sinTheta * sinTheta * sinTheta)
    );
  }
  stateFinite(s) {
    return [
      s.radius,
      s.polarAngle,
      s.azimuth,
      s.radialMinoVelocity,
      s.polarMinoVelocity,
      s.coordinateTime,
    ].every(Number.isFinite);
  }
  evaluateKerrMinoDerivative(body, state) {
    if (!this.stateFinite(state)) return null;
    const a = this.getDimensionlessKerrSpin(),
      r = state.radius,
      theta = state.polarAngle,
      rPlus = this.getKerrHorizonRadius();
    if (r <= rPlus + 1e-7) return null;
    const sinTheta = Math.sin(theta),
      sin2 = Math.max(sinTheta * sinTheta, 1e-10),
      r2 = r * r,
      delta = r2 - 2 * r + a * a;
    if (delta <= 1e-12) return null;
    const p = body.kerrEnergy * (r2 + a * a) - a * body.kerrAngularMomentum;
    const radialPotential = this.kerrRadialPotential(
      r,
      body.kerrEnergy,
      body.kerrAngularMomentum,
      body.kerrCarterConstant,
    );
    const polarPotential = this.kerrPolarPotential(
      theta,
      body.kerrEnergy,
      body.kerrAngularMomentum,
      body.kerrCarterConstant,
    );
    const radialAcceleration =
      0.5 *
      this.kerrRadialPotentialDerivative(
        r,
        body.kerrEnergy,
        body.kerrAngularMomentum,
        body.kerrCarterConstant,
      );
    const polarAcceleration =
      0.5 *
      this.kerrPolarPotentialDerivative(
        theta,
        body.kerrEnergy,
        body.kerrAngularMomentum,
      );
    const azimuthRate =
      body.kerrAngularMomentum / sin2 - a * body.kerrEnergy + (a * p) / delta;
    const coordinateTimeRate =
      a * (body.kerrAngularMomentum - a * body.kerrEnergy * sin2) +
      ((r2 + a * a) * p) / delta;
    const radialTolerance = 1e-8 * Math.max(1, Math.pow(r, 4));
    const polarTolerance =
      1e-8 *
      Math.max(
        1,
        body.kerrAngularMomentum * body.kerrAngularMomentum +
          body.kerrCarterConstant +
          a * a +
          1,
      );
    if (radialPotential < -radialTolerance || polarPotential < -polarTolerance)
      return null;
    if (
      ![
        radialAcceleration,
        polarAcceleration,
        azimuthRate,
        coordinateTimeRate,
      ].every(Number.isFinite) ||
      coordinateTimeRate <= 0
    )
      return null;
    return {
      radialRate: state.radialMinoVelocity,
      radialAcceleration,
      polarRate: state.polarMinoVelocity,
      polarAcceleration,
      azimuthRate,
      coordinateTimeRate,
    };
  }
  advanceKerrState(s, d, h) {
    return {
      radius: s.radius + d.radialRate * h,
      radialMinoVelocity: s.radialMinoVelocity + d.radialAcceleration * h,
      polarAngle: s.polarAngle + d.polarRate * h,
      polarMinoVelocity: s.polarMinoVelocity + d.polarAcceleration * h,
      azimuth: s.azimuth + d.azimuthRate * h,
      coordinateTime: s.coordinateTime + d.coordinateTimeRate * h,
    };
  }
  addKerrWeighted(s, k1, k2, k3, k4, h) {
    const q = h / 6;
    return {
      radius:
        s.radius +
        q *
          (k1.radialRate +
            2 * k2.radialRate +
            2 * k3.radialRate +
            k4.radialRate),
      radialMinoVelocity:
        s.radialMinoVelocity +
        q *
          (k1.radialAcceleration +
            2 * k2.radialAcceleration +
            2 * k3.radialAcceleration +
            k4.radialAcceleration),
      polarAngle:
        s.polarAngle +
        q * (k1.polarRate + 2 * k2.polarRate + 2 * k3.polarRate + k4.polarRate),
      polarMinoVelocity:
        s.polarMinoVelocity +
        q *
          (k1.polarAcceleration +
            2 * k2.polarAcceleration +
            2 * k3.polarAcceleration +
            k4.polarAcceleration),
      azimuth:
        s.azimuth +
        q *
          (k1.azimuthRate +
            2 * k2.azimuthRate +
            2 * k3.azimuthRate +
            k4.azimuthRate),
      coordinateTime:
        s.coordinateTime +
        q *
          (k1.coordinateTimeRate +
            2 * k2.coordinateTimeRate +
            2 * k3.coordinateTimeRate +
            k4.coordinateTimeRate),
    };
  }
  kerrStateToWorldPosition(s) {
    const rWorld = s.radius * this.getGravitationalRadius(),
      st = Math.sin(s.polarAngle);
    return [
      st * Math.cos(s.azimuth) * rWorld,
      1 + Math.cos(s.polarAngle) * rWorld,
      st * Math.sin(s.azimuth) * rWorld,
    ];
  }
  getKerrLocalVelocity(body) {
    if (!body.kerrInitialized || !body.kerrValid) return [0, 0, 0];
    const s = body.kerrState,
      m = this.evaluateKerrMetric(s.radius, s.polarAngle),
      d = this.evaluateKerrMinoDerivative(body, s);
    if (!m.valid || !d) return [0, 0, 0];
    const ut = d.coordinateTimeRate / m.sigma,
      ur = s.radialMinoVelocity / m.sigma,
      utheta = s.polarMinoVelocity / m.sigma,
      uphi = d.azimuthRate / m.sigma;
    const uHatTime = m.lapse * ut;
    if (!Number.isFinite(uHatTime) || uHatTime <= 1e-8) return [0, 0, 0];
    const uHatR = Math.sqrt(m.sigma / m.delta) * ur,
      uHatTheta = Math.sqrt(m.sigma) * utheta,
      uHatPhi =
        Math.sqrt(Math.max(m.gPhiPhi, 0)) * (uphi - m.frameDragging * ut);
    const betaR = uHatR / uHatTime,
      betaTheta = uHatTheta / uHatTime,
      betaPhi = uHatPhi / uHatTime;
    const th = s.polarAngle,
      ph = s.azimuth;
    const er = [
      Math.sin(th) * Math.cos(ph),
      Math.cos(th),
      Math.sin(th) * Math.sin(ph),
    ];
    const et = [
      Math.cos(th) * Math.cos(ph),
      -Math.sin(th),
      Math.cos(th) * Math.sin(ph),
    ];
    const ep = [-Math.sin(ph), 0, Math.cos(ph)];
    return add(
      add(
        scale(er, betaR * SIM_LIGHT_SPEED),
        scale(et, betaTheta * SIM_LIGHT_SPEED),
      ),
      scale(ep, betaPhi * SIM_LIGHT_SPEED),
    );
  }
  initializeKerrGeodesic(body, localVelocity) {
    const rg = this.getGravitationalRadius();
    if (rg <= 0) return false;
    const relative = sub(body.position, BLACK_HOLE_POSITION),
      worldRadius = length(relative);
    if (worldRadius <= this.getCaptureRadius() * 1.001) return false;
    const r = worldRadius / rg,
      theta = Math.acos(clamp(relative[1] / worldRadius, -1, 1)),
      phi = Math.atan2(relative[2], relative[0]);
    const metric = this.evaluateKerrMetric(r, theta);
    if (!metric.valid) return false;
    const sinTheta = Math.max(Math.abs(Math.sin(theta)), 1e-8);
    const er = [
      Math.sin(theta) * Math.cos(phi),
      Math.cos(theta),
      Math.sin(theta) * Math.sin(phi),
    ];
    const et = [
      Math.cos(theta) * Math.cos(phi),
      -Math.sin(theta),
      Math.cos(theta) * Math.sin(phi),
    ];
    const ep = [-Math.sin(phi), 0, Math.cos(phi)];
    let speedSquared = dot(localVelocity, localVelocity),
      maxSpeed = SIM_LIGHT_SPEED * 0.95;
    if (speedSquared > maxSpeed * maxSpeed)
      localVelocity = scale(localVelocity, maxSpeed / Math.sqrt(speedSquared));
    const betaR = dot(localVelocity, er) / SIM_LIGHT_SPEED,
      betaTheta = dot(localVelocity, et) / SIM_LIGHT_SPEED,
      betaPhi = dot(localVelocity, ep) / SIM_LIGHT_SPEED;
    const betaSquared = Math.min(
        betaR * betaR + betaTheta * betaTheta + betaPhi * betaPhi,
        0.95 * 0.95,
      ),
      gamma = 1 / Math.sqrt(Math.max(1 - betaSquared, 1e-8));
    const L = Math.sqrt(Math.max(metric.gPhiPhi, 0)) * gamma * betaPhi,
      E = metric.lapse * gamma + metric.frameDragging * L,
      pTheta = Math.sqrt(metric.sigma) * gamma * betaTheta,
      cosTheta = Math.cos(theta);
    const carter =
      pTheta * pTheta +
      cosTheta *
        cosTheta *
        (this.getDimensionlessKerrSpin() ** 2 * (1 - E * E) +
          (L * L) / (sinTheta * sinTheta));
    const radialPotential = this.kerrRadialPotential(r, E, L, carter),
      polarPotential = this.kerrPolarPotential(theta, E, L, carter);
    if (
      ![E, L, carter].every(Number.isFinite) ||
      radialPotential < -1e-5 ||
      polarPotential < -1e-5
    )
      return false;
    body.kerrEnergy = E;
    body.kerrAngularMomentum = L;
    body.kerrCarterConstant = Math.max(carter, 0);
    body.kerrState = {
      radius: r,
      polarAngle: theta,
      azimuth: phi,
      radialMinoVelocity:
        (betaR < 0 ? -1 : 1) * Math.sqrt(Math.max(radialPotential, 0)),
      polarMinoVelocity:
        (betaTheta < 0 ? -1 : 1) * Math.sqrt(Math.max(polarPotential, 0)),
      coordinateTime: 0,
    };
    body.kerrInitialized = true;
    body.kerrValid = true;
    body.geodesicInitialized = true;
    body.geodesicValid = true;
    body.position = this.kerrStateToWorldPosition(body.kerrState);
    if (body.restRadius <= 0) body.restRadius = body.radius;
    if (body.mass <= 0)
      body.mass = (4 / 3) * PI * Math.max(body.restRadius, 0.001) ** 3;
    return true;
  }
  integrateKerrGeodesic(body, physicalDt) {
    if (!body.kerrInitialized || !body.kerrValid || physicalDt < 0)
      return "invalid";
    const rg = this.getGravitationalRadius();
    if (rg <= 0) return "invalid";
    let remaining = (physicalDt * SIM_LIGHT_SPEED) / rg;
    if (!Number.isFinite(remaining)) return "invalid";
    let state = { ...body.kerrState },
      acceptedSteps = 0;
    const rPlus = this.getKerrHorizonRadius(),
      captureBL = this.getCaptureRadius() / rg;
    while (remaining > 1e-9 && acceptedSteps < 256) {
      const k1 = this.evaluateKerrMinoDerivative(body, state);
      if (!k1)
        return state.radius <= captureBL * 1.001 ? "captured" : "invalid";
      const coordinateChunk = Math.min(remaining, 0.04);
      let h = coordinateChunk / k1.coordinateTimeRate;
      const radialSpeed = Math.abs(state.radialMinoVelocity),
        gap = Math.max(state.radius - rPlus, 1e-8);
      if (radialSpeed > 1e-9) h = Math.min(h, (0.1 * gap) / radialSpeed);
      let accepted = false,
        candidate = null,
        advance = 0;
      for (let retry = 0; retry < 12; retry++) {
        const s2 = this.advanceKerrState(state, k1, h * 0.5),
          k2 = this.evaluateKerrMinoDerivative(body, s2);
        let k3 = null,
          k4 = null;
        if (k2) {
          const s3 = this.advanceKerrState(state, k2, h * 0.5);
          k3 = this.evaluateKerrMinoDerivative(body, s3);
        }
        if (k3) {
          const s4 = this.advanceKerrState(state, k3, h);
          k4 = this.evaluateKerrMinoDerivative(body, s4);
        }
        if (k2 && k3 && k4) {
          candidate = this.addKerrWeighted(state, k1, k2, k3, k4, h);
          advance = candidate.coordinateTime - state.coordinateTime;
          accepted =
            this.stateFinite(candidate) &&
            candidate.radius > rPlus + 1e-7 &&
            advance > 0 &&
            Number.isFinite(advance);
        }
        if (accepted) break;
        h *= 0.5;
      }
      if (!accepted)
        return state.radius <= captureBL * 1.01 ? "captured" : "invalid";
      state = candidate;
      remaining -= advance;
      if (remaining < 0 && remaining > -1e-5) remaining = 0;
      if (state.radius <= captureBL) return "captured";
      acceptedSteps++;
    }
    if (remaining > 1e-7) return "invalid";
    body.kerrState = state;
    body.position = this.kerrStateToWorldPosition(state);
    return "advanced";
  }

  // Retry a rejected frame step as four smaller intervals.
  // Restore the last valid state if any retry fails.
  integrateKerrWithRetry(body, physicalDt) {
    const savedState = body.kerrState ? { ...body.kerrState } : null;

    const savedPosition = [...body.position];

    // First attempt: normal integration.
    const initialStatus = this.integrateKerrGeodesic(body, physicalDt);

    if (initialStatus !== "invalid") {
      return initialStatus;
    }

    if (!savedState) return "invalid";

    // Retry using four smaller time intervals.
    for (let retryStep = 0; retryStep < 4; retryStep++) {
      const retryStatus = this.integrateKerrGeodesic(body, physicalDt * 0.25);

      if (retryStatus === "captured") {
        return "captured";
      }

      if (retryStatus !== "advanced") {
        // Roll back partial progress.
        body.kerrState = { ...savedState };
        body.position = [...savedPosition];

        return "invalid";
      }
    }

    return "advanced";
  }

  getBodyTidalRadius(body) {
    if (body.mass <= 1e-12 || body.restRadius <= 0) return 0;
    return (
      body.restRadius * Math.cbrt((2 * this.gravitationalParameter) / body.mass)
    );
  }
  updateBodyTidalState(body, distance) {
    body.tidalRadius = this.getBodyTidalRadius(body);
    const ratio = body.tidalRadius / Math.max(distance, 1e-4);
    body.tidalRatio = ratio ** 3;
    const x = clamp((body.tidalRatio - 0.2) / 0.95, 0, 1);
    body.tidalDeformation = x * x * (3 - 2 * x);
  }
  initializeSchwarzschildGeodesic(body, localVelocity) {
    const relative = sub(body.position, BLACK_HOLE_POSITION),
      radius = length(relative),
      rs = this.getSchwarzschildRadius();
    if (radius <= this.getCaptureRadius() || radius <= rs) return false;
    const lapse = 1 - rs / radius;
    if (lapse <= 0) return false;
    let speedSquared = dot(localVelocity, localVelocity),
      maxSpeed = SIM_LIGHT_SPEED * 0.95;
    if (speedSquared > maxSpeed * maxSpeed) {
      localVelocity = scale(localVelocity, maxSpeed / Math.sqrt(speedSquared));
      speedSquared = maxSpeed * maxSpeed;
    }
    const betaSquared = speedSquared / (SIM_LIGHT_SPEED * SIM_LIGHT_SPEED),
      gamma = 1 / Math.sqrt(Math.max(1 - betaSquared, 0.0001));
    const radialDirection = scale(relative, 1 / radius),
      radialSpeed = dot(localVelocity, radialDirection);
    const tangentialVelocity = sub(
      localVelocity,
      scale(radialDirection, radialSpeed),
    );
    body.specificEnergy = Math.sqrt(lapse) * gamma;
    const radialProper = scale(
        radialDirection,
        Math.sqrt(lapse) * gamma * radialSpeed,
      ),
      tangentialProper = scale(tangentialVelocity, gamma);
    body.properVelocity = add(radialProper, tangentialProper);
    body.specificAngularMomentum = length(cross(relative, body.properVelocity));
    const L = body.specificAngularMomentum,
      radialPotential =
        body.specificEnergy ** 2 -
        lapse *
          (1 + (L * L) / (SIM_LIGHT_SPEED * SIM_LIGHT_SPEED * radius * radius));
    body.geodesicValid =
      [body.specificEnergy, L, radialPotential].every(Number.isFinite) &&
      radialPotential >= -0.0001;
    body.geodesicInitialized = body.geodesicValid;
    return body.geodesicValid;
  }
  evaluateSchwarzschildGeodesic(body, state) {
    const relative = sub(state.position, BLACK_HOLE_POSITION),
      radius = Math.max(length(relative), 0.0001),
      rs = this.getSchwarzschildRadius();
    const lapse = Math.max(1 - rs / radius, 0.00001),
      properTimeRate = lapse / Math.max(body.specificEnergy, 0.00001);
    const radial = scale(relative, 1 / radius),
      L2 = body.specificAngularMomentum ** 2,
      r2 = radius * radius,
      r4 = r2 * r2;
    const radialAcceleration =
      -this.gravitationalParameter / r2 -
      (3 * this.gravitationalParameter * L2) /
        (SIM_LIGHT_SPEED * SIM_LIGHT_SPEED * r4);
    return {
      positionRate: scale(state.properVelocity, properTimeRate),
      velocityRate: scale(radial, radialAcceleration * properTimeRate),
    };
  }
  integrateSchwarzschildGeodesic(body, dt) {
    if (!body.geodesicInitialized || !body.geodesicValid) return false;
    const initial = {
      position: [...body.position],
      properVelocity: [...body.properVelocity],
    };
    const advance = (s, d, h) => ({
      position: add(s.position, scale(d.positionRate, h)),
      properVelocity: add(s.properVelocity, scale(d.velocityRate, h)),
    });
    const k1 = this.evaluateSchwarzschildGeodesic(body, initial),
      k2 = this.evaluateSchwarzschildGeodesic(
        body,
        advance(initial, k1, dt * 0.5),
      ),
      k3 = this.evaluateSchwarzschildGeodesic(
        body,
        advance(initial, k2, dt * 0.5),
      ),
      k4 = this.evaluateSchwarzschildGeodesic(body, advance(initial, k3, dt));
    const weighted = (a, b, c, d) =>
      scale(add(add(a, scale(b, 2)), add(scale(c, 2), d)), dt / 6);
    body.position = add(
      initial.position,
      weighted(
        k1.positionRate,
        k2.positionRate,
        k3.positionRate,
        k4.positionRate,
      ),
    );
    body.properVelocity = add(
      initial.properVelocity,
      weighted(
        k1.velocityRate,
        k2.velocityRate,
        k3.velocityRate,
        k4.velocityRate,
      ),
    );
    return finite3(body.position) && finite3(body.properVelocity);
  }
  makeBody(position = [0, 0, 0], color = [255, 170, 90, 255]) {
    return {
      position: [...position],
      properVelocity: [0, 0, 0],
      radius: 0.16,
      restRadius: 0.16,
      color: [...color],
      trail: [],
      specificEnergy: 0,
      specificAngularMomentum: 0,
      geodesicInitialized: false,
      geodesicValid: false,
      kerrEnergy: 0,
      kerrAngularMomentum: 0,
      kerrCarterConstant: 0,
      kerrState: null,
      kerrInitialized: false,
      kerrValid: false,
      mass: 0,
      tidalRadius: 0,
      tidalRatio: 0,
      tidalDeformation: 0,
      debrisAge: 0,
      fragmentationGeneration: 0,
      isDebris: false,
      tidalDisruptionEnabled: true,
      visualLensWeight: 0,
      visualLensWeightInitialized: false,
    };
  }
  createOrbitingBody(orbitRadius, prograde = true) {
    const angle = (randInt(0, 359) * PI) / 180,
      rg = this.getGravitationalRadius(),
      spin = this.getDimensionlessKerrSpin(),
      spinDir = spin >= 0 ? 1 : -1,
      dir = prograde ? spinDir : -spinDir;
    const rBL = Math.max(
        orbitRadius / rg,
        this.getKerrISCOForOrbitDirection(dir) + 0.35,
      ),
      rWorld = rBL * rg;
    const body = this.makeBody([
      rWorld * Math.cos(angle),
      1,
      rWorld * Math.sin(angle),
    ]);
    const metric = this.evaluateKerrMetric(rBL, KERR_HALF_PI);
    let betaPhi = 0;
    if (metric.valid) {
      const omega = dir / (Math.pow(rBL, 1.5) + dir * spin);
      betaPhi =
        ((omega - metric.frameDragging) * Math.sqrt(metric.gPhiPhi)) /
        metric.lapse;
    }
    betaPhi = clamp(betaPhi, -0.9, 0.9);
    const tangent = [-Math.sin(angle), 0, Math.cos(angle)];
    const palette = [
      [90, 190, 255, 255],
      [255, 170, 90, 255],
      [160, 120, 255, 255],
      [100, 230, 180, 255],
      [255, 110, 130, 255],
    ];
    body.color = palette[randInt(0, 4)];
    this.initializeKerrGeodesic(
      body,
      scale(tangent, betaPhi * SIM_LIGHT_SPEED),
    );
    return body;
  }
  createInclinedBody(orbitRadius) {
    const phi = (randInt(0, 359) * PI) / 180,
      theta = 1.08,
      rg = this.getGravitationalRadius(),
      rBL = Math.max(orbitRadius / rg, this.getKerrHorizonRadius() + 0.5),
      spin = this.getDimensionlessKerrSpin(),
      direction = spin >= 0 ? 1 : -1,
      rw = rBL * rg;
    const body = this.makeBody(
      [
        rw * Math.sin(theta) * Math.cos(phi),
        1 + rw * Math.cos(theta),
        rw * Math.sin(theta) * Math.sin(phi),
      ],
      [130, 205, 255, 255],
    );
    const metric = this.evaluateKerrMetric(rBL, theta);
    if (!metric.valid) return body;
    const omega = direction / (Math.pow(rBL, 1.5) + direction * spin),
      betaPhi = clamp(
        ((omega - metric.frameDragging) * Math.sqrt(metric.gPhiPhi)) /
          metric.lapse,
        -0.75,
        0.75,
      ),
      betaTheta = 0.075;
    const et = [
        Math.cos(theta) * Math.cos(phi),
        -Math.sin(theta),
        Math.cos(theta) * Math.sin(phi),
      ],
      ep = [-Math.sin(phi), 0, Math.cos(phi)];
    this.initializeKerrGeodesic(
      body,
      add(
        scale(et, betaTheta * SIM_LIGHT_SPEED),
        scale(ep, betaPhi * SIM_LIGHT_SPEED),
      ),
    );
    return body;
  }
  createFallingBody(startRadius) {
    const a = (randInt(0, 359) * PI) / 180,
      body = this.makeBody([
        startRadius * Math.cos(a),
        1,
        startRadius * Math.sin(a),
      ]);
    this.initializeKerrGeodesic(body, [
      -Math.cos(a) * 0.8,
      0,
      -Math.sin(a) * 0.8,
    ]);
    return body;
  }
  createNearCriticalBody(factor, color) {
    const a = this.getDimensionlessKerrSpin(),
      direction = a >= 0 ? 1 : -1,
      aa = direction * a,
      rMB = 2 - aa + 2 * Math.sqrt(Math.max(1 - aa, 0)),
      rStart = Math.max(2 * rMB, this.getKerrHorizonRadius() + 1),
      criticalL = direction * 2 * (1 + Math.sqrt(Math.max(1 - aa, 0))),
      targetL = criticalL * factor;
    const metric = this.evaluateKerrMetric(rStart, KERR_HALF_PI);
    if (!metric.valid) return this.makeBody();
    const gamma = (1 - metric.frameDragging * targetL) / metric.lapse;
    if (!Number.isFinite(gamma) || gamma <= 1) return this.makeBody();
    const betaPhi = targetL / (Math.sqrt(metric.gPhiPhi) * gamma),
      betaRSq = 1 - 1 / (gamma * gamma) - betaPhi * betaPhi;
    if (betaRSq <= 0) return this.makeBody();
    const betaR = -Math.sqrt(betaRSq),
      angle = (randInt(0, 359) * PI) / 180,
      rWorld = rStart * this.getGravitationalRadius(),
      body = this.makeBody(
        [Math.cos(angle) * rWorld, 1, Math.sin(angle) * rWorld],
        color,
      );
    const radial = [Math.cos(angle), 0, Math.sin(angle)],
      tangent = [-Math.sin(angle), 0, Math.cos(angle)];
    body.tidalDisruptionEnabled = false;
    this.initializeKerrGeodesic(
      body,
      add(
        scale(radial, betaR * SIM_LIGHT_SPEED),
        scale(tangent, betaPhi * SIM_LIGHT_SPEED),
      ),
    );
    return body;
  }
  createAccretionParticle() {
    const random = randInt(0, 10000) / 10000;

    const inner = this.getDiskInnerRadius();
    const outer = this.getDiskOuterRadius();

    const r = inner + Math.pow(random, 1.35) * (outer - inner);

    const radial = clamp((r - inner) / Math.max(outer - inner, 0.001), 0, 1);

    const color =
      radial < 0.22
        ? [255, 225, 160, 255]
        : radial < 0.6
          ? [255, 145, 65, 255]
          : [190, 65, 35, 255];

    return {
      orbitRadius: r,

      angle: (randInt(0, 359) * PI) / 180,

      height: randInt(-5, 5) / 100,

      size: 0.035 + randInt(0, 25) / 1000,

      inflowSpeed: 0.1 + randInt(0, 60) / 1000,

      mass: 0.0001,

      color,
    };
  }
  fragmentBodyIntoDebris(parent) {
    const count = 7,
      radial = normalize(sub(parent.position, BLACK_HOLE_POSITION));
    let tangent = normalize(cross([0, 1, 0], radial));
    if (length(tangent) < 1e-5) tangent = normalize(cross([1, 0, 0], radial));
    const pv = this.getKerrLocalVelocity(parent),
      fr = parent.radius * Math.cbrt(1 / count),
      fm = parent.mass / count,
      fragments = [];
    for (let i = 0; i < count; i++) {
      const offset = (i - 0.5 * (count - 1)) / (0.5 * (count - 1)),
        color = [
          clamp(parent.color[0] + 20, 0, 255),
          clamp(parent.color[1] + 18, 0, 255),
          clamp(parent.color[2] + 8, 0, 255),
          255,
        ];
      const posOffset = add(
        scale(radial, offset * parent.radius * 0.72),
        scale(tangent, offset * parent.radius * 0.1),
      );
      const fragment = this.makeBody(add(parent.position, posOffset), color);
      fragment.radius = fr;
      fragment.restRadius = fr;
      fragment.mass = fm;
      fragment.isDebris = true;
      fragment.fragmentationGeneration = parent.fragmentationGeneration + 1;
      const velocity = add(
        pv,
        add(
          scale(radial, offset * SIM_LIGHT_SPEED * 0.012),
          scale(tangent, offset * SIM_LIGHT_SPEED * 0.006),
        ),
      );
      if (this.initializeKerrGeodesic(fragment, velocity)) {
        fragment.trail.push([...fragment.position]);
        fragments.push(fragment);
      }
    }
    return fragments;
  }
  worldToDiskLocalPosition(position) {
    const relative = sub(position, BLACK_HOLE_POSITION);

    const angle = ((this.diskTilt ?? 0) * PI) / 180;

    const c = Math.cos(angle);
    const s = Math.sin(angle);

    return [
      relative[0],

      relative[1] * c + relative[2] * s,

      -relative[1] * s + relative[2] * c,
    ];
  }
  transferDebrisToAccretionDisk(body, previousPosition) {
    if (!body.isDebris || body.debrisAge < 0.22) {
      return false;
    }

    const previousLocal = this.worldToDiskLocalPosition(previousPosition);

    const currentLocal = this.worldToDiskLocalPosition(body.position);

    const y0 = previousLocal[1];
    const y1 = currentLocal[1];

    if (!(y0 * y1 <= 0 || Math.abs(y1) <= Math.max(0.06, body.radius * 1.5))) {
      return false;
    }

    const denominator = y0 - y1;

    const t = Math.abs(denominator) > 1e-6 ? clamp(y0 / denominator, 0, 1) : 1;

    const worldPoint = add(
      previousPosition,
      scale(sub(body.position, previousPosition), t),
    );

    const localPoint = this.worldToDiskLocalPosition(worldPoint);

    const radius = Math.hypot(localPoint[0], localPoint[2]);

    const inner = this.getDiskInnerRadius();
    const outer = this.getDiskOuterRadius();

    if (radius < inner || radius > outer) {
      return false;
    }

    if (this.accretionDisk.length < 1000) {
      const material = this.createAccretionParticle();

      material.orbitRadius = clamp(radius, inner + 0.015, outer - 0.015);

      material.angle = Math.atan2(localPoint[2], localPoint[0]);

      material.height = 0;

      material.size = clamp(body.radius * 1.8, 0.018, 0.085);

      material.inflowSpeed = 0.16 + clamp(body.radius, 0, 0.1);

      material.mass = body.mass;

      material.color = [255, 185, 105, 255];

      this.accretionDisk.push(material);
    }

    this.diskMaterialMass += body.mass;

    return true;
  }
  segmentIntersectsSphere(start, end, center, radius) {
    const segment = sub(end, start),
      toCenter = sub(center, start),
      l2 = dot(segment, segment);
    let t = 0;
    if (l2 > 1e-8) t = clamp(dot(toCenter, segment) / l2, 0, 1);
    return (
      dot(
        sub(add(start, scale(segment, t)), center),
        sub(add(start, scale(segment, t)), center),
      ) <=
      radius * radius
    );
  }
  remapDiskParticles(oldInner, oldOuter) {
    const newInner = this.getDiskInnerRadius();
    const newOuter = this.getDiskOuterRadius();

    const oldWidth = Math.max(oldOuter - oldInner, 0.000001);

    const newWidth = Math.max(newOuter - newInner, 0.000001);

    for (const particle of this.accretionDisk) {
      const radialPosition = clamp(
        (particle.orbitRadius - oldInner) / oldWidth,
        0,
        1,
      );

      particle.orbitRadius = newInner + radialPosition * newWidth;
    }
  }
  setSpinPreservingLocalVelocities(value) {
    const oldInner = this.getDiskInnerRadius();
    const oldOuter = this.getDiskOuterRadius();

    const velocities = this.bodies.map((body) =>
      this.getKerrLocalVelocity(body),
    );

    this.blackHoleSpin = clamp(value, -0.95, 0.95);

    this.clampJetPowerToLimit();

    this.remapDiskParticles(oldInner, oldOuter);

    this.bodies.forEach((body, index) => {
      if (!this.initializeKerrGeodesic(body, velocities[index])) {
        body.kerrValid = false;
      }
    });
  }
  setGravityPreservingLocalVelocities(value) {
    const oldInner = this.getDiskInnerRadius();
    const oldOuter = this.getDiskOuterRadius();

    const velocities = this.bodies.map((body) =>
      this.getKerrLocalVelocity(body),
    );

    this.gravitationalParameter = clamp(value, 2, 80);

    this.clampJetPowerToLimit();

    this.remapDiskParticles(oldInner, oldOuter);

    this.bodies.forEach((body, index) => {
      if (!this.initializeKerrGeodesic(body, velocities[index])) {
        body.kerrValid = false;
      }
    });
  }
  spawnDefaults() {
    this.accretionDisk = Array.from({ length: 650 }, () =>
      this.createAccretionParticle(),
    );
    this.bodies = [this.createOrbitingBody(8)];
  }
  launchBody(start, end) {
    const velocity = [(end[0] - start[0]) * 0.8, 0, (end[2] - start[2]) * 0.8],
      speed = length(velocity),
      max = SIM_LIGHT_SPEED * 0.95;
    const bounded = speed > max ? scale(velocity, max / speed) : velocity,
      body = this.makeBody(start, [255, 210, 120, 255]);
    if (this.initializeKerrGeodesic(body, bounded)) {
      this.bodies.push(body);
      return true;
    }
    return false;
  }
  update(dt) {
    const frameTime = Math.min(dt, 0.05);
    if (this.paused) return;
    let nearest = 1e6;
    for (const b of this.bodies)
      nearest = Math.min(nearest, length(sub(b.position, BLACK_HOLE_POSITION)));
    nearest = Math.max(nearest, this.getCaptureRadius() * 1.02);
    const dynamical = Math.sqrt(
      (nearest * nearest * nearest) /
        Math.max(this.gravitationalParameter, 0.001),
    );
    const target = Math.max(0.01 * dynamical, 0.00015);
    const substeps = clamp(Math.ceil(frameTime / target), 8, 96),
      step = frameTime / substeps;
    const pending = [];
    for (let s = 0; s < substeps; s++) {
      for (let i = this.bodies.length - 1; i >= 0; i--) {
        const body = this.bodies[i],
          prev = [...body.position],
          cap = this.getCaptureRadius(),
          current = length(sub(body.position, BLACK_HOLE_POSITION));
        if (current <= cap) {
          this.bodies.splice(i, 1);
          this.capturedCount++;
          continue;
        }

        // Invalid numerical integration does not mean
        // that the planet has physically disappeared.
        if (!body.kerrInitialized || !body.kerrValid) {
          continue;
        }

        const status = this.integrateKerrWithRetry(body, step);

        if (status === "captured") {
          this.bodies.splice(i, 1);
          this.capturedCount++;
          continue;
        }

        if (status === "invalid") {
          // Hold the last valid position.
          // Retry on the next simulation substep/frame.
          continue;
        }

        const crossed = this.segmentIntersectsSphere(
            prev,
            body.position,
            BLACK_HOLE_POSITION,
            cap,
          ),
          distance = length(sub(body.position, BLACK_HOLE_POSITION));
        if (crossed || distance <= cap) {
          this.bodies.splice(i, 1);
          this.capturedCount++;
          continue;
        }
        if (body.isDebris) body.debrisAge += step;
        if (body.tidalDisruptionEnabled)
          this.updateBodyTidalState(body, distance);
        else body.tidalDeformation = 0;
        if (
          body.tidalDisruptionEnabled &&
          !body.isDebris &&
          body.tidalRatio >= 1.15
        ) {
          const fragments = this.fragmentBodyIntoDebris(body);
          pending.push(...fragments);
          if (fragments.length) this.fragmentedCount++;
          this.bodies.splice(i, 1);
          continue;
        }
        if (body.isDebris && this.transferDebrisToAccretionDisk(body, prev)) {
          this.debrisTransferredCount++;
          this.diskAccretedCount++;
          this.bodies.splice(i, 1);
          continue;
        }
      }
    }
    this.bodies.push(...pending);

    for (const b of this.bodies) {
      const last = b.trail[b.trail.length - 1];

      // Avoid adding duplicate points when a planet
      // is temporarily held at its last valid position.
      if (!last || length(sub(b.position, last)) > 1e-6) {
        b.trail.push([...b.position]);

        if (b.trail.length > 180) {
          b.trail.shift();
        }
      }
    }

    const diskInner = this.getDiskInnerRadius();
    const diskOuter = this.getDiskOuterRadius();

    for (const p of this.accretionDisk) {
      const r = Math.max(p.orbitRadius, 0.001);

      const omega =
        Math.sqrt(this.gravitationalParameter / (r * r * r)) *
        (1 + this.getSpinInfluence(r));

      p.angle = (p.angle + omega * frameTime) % (2 * PI);

      const multiplier = 1 + (diskOuter - r) * 0.12;

      p.orbitRadius -= p.inflowSpeed * multiplier * frameTime;

      const radial = clamp(
        (p.orbitRadius - diskInner) / Math.max(diskOuter - diskInner, 0.001),
        0,
        1,
      );

      p.color =
        radial < 0.22
          ? [255, 225, 160, 255]
          : radial < 0.6
            ? [255, 145, 65, 255]
            : [190, 65, 35, 255];

      if (p.orbitRadius <= diskInner) {
        this.diskAccretedCount++;

        p.orbitRadius = diskOuter - randInt(0, 150) / 1000;

        p.angle = (randInt(0, 359) * PI) / 180;

        p.height = randInt(-5, 5) / 100;

        p.color = [190, 65, 35, 255];
      }
    }
    this.simulationTime += frameTime;
  }
  reset() {
    this.gravitationalParameter = 16.0;
    this.blackHoleSpin = 0.35;
    this.diskSize = 1.0;
    this.diskColorTemperature = 0;

    this.jetEnabled = false;
    this.jetPower = 0.35;
    this.bodies = [];
    this.accretionDisk = Array.from({ length: 650 }, () =>
      this.createAccretionParticle(),
    );
    this.simulationTime = 0;
    this.capturedCount = 0;
    this.fragmentedCount = 0;
    this.debrisTransferredCount = 0;
    this.diskAccretedCount = 0;
    this.diskMaterialMass = 0;
    this.diskTilt = 0;
    this.jetEnabled = false;
    this.jetPower = 0.35;
    this.paused = false;
    this.spawnDefaults();
  }
}
