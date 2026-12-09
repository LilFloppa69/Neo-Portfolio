import test from 'node:test';
import assert from 'node:assert/strict';
import { SingularitySimulation } from '../src/singularity/physics.js';

test('initial system matches the original simulation scale', () => {
  const sim = new SingularitySimulation();
  assert.equal(sim.accretionDisk.length, 650);
  assert.equal(sim.bodies.length, 1);
  assert.equal(sim.bodies[0].kerrValid, true);
  assert.ok(Math.abs(sim.getGravitationalRadius() - 0.25) < 1e-9);
  assert.ok(sim.getKerrHorizonWorldRadius() > 0.45);
  assert.ok(sim.getDiskInnerRadius() > 1.2);
});

test('near-critical Kerr trajectories distinguish capture and flyby', () => {
  const sim = new SingularitySimulation();
  const capture = sim.createNearCriticalBody(0.99999, [255, 100, 70, 255]);
  const flyby = sim.createNearCriticalBody(1.00001, [90, 210, 255, 255]);
  assert.equal(capture.kerrValid, true);
  assert.equal(flyby.kerrValid, true);
  let captureStatus = 'advanced';
  for (let i = 0; i < 700 && captureStatus === 'advanced'; i++) captureStatus = sim.integrateKerrGeodesic(capture, 1 / 120);
  assert.equal(captureStatus, 'captured');
  let flybyStatus = 'advanced';
  for (let i = 0; i < 2400 && flybyStatus === 'advanced'; i++) flybyStatus = sim.integrateKerrGeodesic(flyby, 1 / 120);
  assert.equal(flybyStatus, 'advanced');
  assert.ok(Math.hypot(...flyby.position) > 10);
});

test('tidal disruption creates independently integrated debris fragments', () => {
  const sim = new SingularitySimulation();
  const closeBody = sim.createOrbitingBody(1.8);
  assert.equal(closeBody.kerrValid, true);
  sim.bodies = [closeBody];
  for (let i = 0; i < 10; i++) sim.update(1 / 60);
  assert.equal(sim.fragmentedCount, 1);
  assert.equal(sim.bodies.length, 7);
  assert.ok(sim.bodies.every((body) => body.isDebris && body.kerrValid));
});

test('simulation advances the accretion flow and respects pause', () => {
  const sim = new SingularitySimulation();
  const before = sim.accretionDisk.map((p) => p.angle);
  sim.update(1 / 60);
  assert.ok(sim.simulationTime > 0);
  assert.ok(sim.accretionDisk.some((p, i) => p.angle !== before[i]));
  sim.paused = true;
  const time = sim.simulationTime;
  sim.update(1 / 60);
  assert.equal(sim.simulationTime, time);
});
