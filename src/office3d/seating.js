// Pure seat assignment and route planning for the 3D office (no three.js, testable in Node).
import { CORRIDOR_Z, LOUNGE_SEATS, SHARED_STATION, UNASSIGNED_DEPARTMENT, WORK_STATIONS } from './constants.js';

export const ACTOR_CLEARANCE = 0.72;

export function deskSeat(department, actorId) {
  const { aisleX, door, desks } = WORK_STATIONS[department];
  const seat = desks[actorId];
  const approach = [{ x: aisleX, z: seat.z }];
  if (door) approach.unshift(door, { x: aisleX, z: door.z });
  return { ...seat, department, rotY: Math.PI, approach };
}

export function sharedSeat(actorId) {
  const seat = SHARED_STATION.desks[actorId];
  if (!seat) return null;
  return {
    ...seat,
    department: UNASSIGNED_DEPARTMENT,
    shared: true,
    rotY: SHARED_STATION.rotY,
    approach: [{ x: SHARED_STATION.aisleX, z: seat.z }],
  };
}

// Every seat an actor may use while working, keyed by department.
export function workSeatsFor(id, kind) {
  if (kind === 'bot') return { [id]: deskSeat(id, id) };
  const seats = Object.fromEntries(Object.keys(WORK_STATIONS).map((department) => [department, deskSeat(department, id)]));
  const shared = sharedSeat(id);
  if (shared) seats[UNASSIGNED_DEPARTMENT] = shared;
  return seats;
}

export function isDeskStatus(status) {
  return status === 'working' || status === 'waiting' || status === 'error';
}

// Working actors sit in their department; employees without a known department use
// their own chair at the shared bench instead of borrowing another department's desk.
export function resolveSeat(available, id, kind, status, activeDepartment) {
  if (!isDeskStatus(status)) return LOUNGE_SEATS[id];
  const department = kind === 'bot' ? id : activeDepartment;
  if (department && Object.hasOwn(available, department)) return available[department];
  return available[UNASSIGNED_DEPARTMENT] ?? Object.values(available)[0];
}

export function planWaypoints(from, to) {
  const exit = [...from.approach].reverse();
  const entrance = to.approach;
  const waypoints = from.department && from.department === to.department
    ? [exit[0], entrance.at(-1), to]
    : [
        ...exit,
        { x: exit.at(-1).x, z: CORRIDOR_Z },
        { x: entrance[0].x, z: CORRIDOR_Z },
        ...entrance,
        to,
      ];
  return waypoints.filter((point, i) => {
    const previous = waypoints[i - 1] ?? from;
    return point.x !== previous.x || point.z !== previous.z;
  });
}

export function pointToSegment(point, start, end) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  if (!lengthSquared) return Math.hypot(point.x - start.x, point.z - start.z);
  const t = Math.min(1, Math.max(0, ((point.x - start.x) * dx + (point.z - start.z) * dz) / lengthSquared));
  return Math.hypot(point.x - start.x - t * dx, point.z - start.z - t * dz);
}

function sideOfSegment(start, end, point) {
  return (end.x - start.x) * (point.z - start.z) - (end.z - start.z) * (point.x - start.x);
}

function segmentsConflict(a, b, c, d) {
  return (sideOfSegment(a, b, c) * sideOfSegment(a, b, d) < 0 &&
          sideOfSegment(c, d, a) * sideOfSegment(c, d, b) < 0) ||
    pointToSegment(a, c, d) < ACTOR_CLEARANCE || pointToSegment(b, c, d) < ACTOR_CLEARANCE ||
    pointToSegment(c, a, b) < ACTOR_CLEARANCE || pointToSegment(d, a, b) < ACTOR_CLEARANCE;
}

// Keep walking routes clear of occupied seats and other walkers, including at the glass doorway.
// `actors` is any iterable of { root: { position: {x, z} }, waypoints: [] }.
export function routeIsClear(actor, waypoints, actors) {
  return [...actors].every((other) => {
    if (other === actor) return true;
    const otherStart = other.root.position;
    return waypoints.every((end, i) => {
      const start = waypoints[i - 1] ?? actor.root.position;
      return pointToSegment(otherStart, start, end) >= ACTOR_CLEARANCE &&
        other.waypoints.every((point, j) => !segmentsConflict(start, end, other.waypoints[j - 1] ?? otherStart, point));
    });
  });
}
