import { LANDMARK, POSE_CONNECTIONS } from "./pose.js";

/* ---------- Loading and cleaning garment images ---------- */

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load image."));
    image.src = url;
  });
}

// Makes the plain background around a garment photo transparent by flood-filling
// inward from the borders, using the corner colours as the background colour.
export function removeBackground(imageData, tolerance = 32) {
  const { data, width, height } = imageData;
  const pixel = (x, y) => (y * width + x) * 4;

  const corners = [
    pixel(0, 0),
    pixel(width - 1, 0),
    pixel(0, height - 1),
    pixel(width - 1, height - 1),
  ];
  // Already has a transparent background (e.g. a PNG cut-out): nothing to do.
  if (corners.every((index) => data[index + 3] < 10)) return;

  let r = 0;
  let g = 0;
  let b = 0;
  for (const index of corners) {
    r += data[index];
    g += data[index + 1];
    b += data[index + 2];
  }
  r /= 4;
  g /= 4;
  b /= 4;

  const isBackground = (index) =>
    data[index + 3] < 10 ||
    (Math.abs(data[index] - r) <= tolerance &&
      Math.abs(data[index + 1] - g) <= tolerance &&
      Math.abs(data[index + 2] - b) <= tolerance);

  const visited = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let top = 0;

  const push = (x, y) => {
    const position = y * width + x;
    if (visited[position] || !isBackground(position * 4)) return;
    visited[position] = 1;
    stack[top++] = position;
  };

  for (let x = 0; x < width; x += 1) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    push(0, y);
    push(width - 1, y);
  }

  while (top > 0) {
    const position = stack[--top];
    const x = position % width;
    const y = (position - x) / width;
    data[position * 4 + 3] = 0;
    if (x > 0) push(x - 1, y);
    if (x < width - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < height - 1) push(x, y + 1);
  }
}

// Tight bounding box of the visible (non-transparent) pixels.
export function findBounds(imageData) {
  const { data, width, height } = imageData;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 20) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/* ---------- Splitting a garment into torso and sleeves ---------- */

// Squared distance from every pixel to the nearest "source" pixel
// (Felzenszwalb & Huttenlocher distance transform).
function squaredDistance(isSource, width, height) {
  const INF = 1e20;
  const size = Math.max(width, height);
  const f = new Float64Array(size);
  const d = new Float64Array(size);
  const v = new Int32Array(size);
  const z = new Float64Array(size + 1);
  const out = new Float64Array(width * height);
  for (let i = 0; i < out.length; i += 1) out[i] = isSource[i] ? 0 : INF;

  const pass = (n) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q += 1) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k -= 1;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k += 1;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q += 1) {
      while (z[k + 1] < q) k += 1;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };

  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) f[y] = out[y * width + x];
    pass(height);
    for (let y = 0; y < height; y += 1) out[y * width + x] = d[y];
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) f[x] = out[y * width + x];
    pass(width);
    for (let x = 0; x < width; x += 1) out[y * width + x] = d[x];
  }
  return out;
}

// Morphological opening: removes parts of the shape thinner than 2 * radius
// (such as sleeves) and keeps the thick body.
export function openMask(mask, width, height, radius) {
  const r2 = radius * radius;
  const n = width * height;
  const background = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) background[i] = mask[i] ? 0 : 1;
  const fromBackground = squaredDistance(background, width, height);

  const eroded = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) eroded[i] = mask[i] && fromBackground[i] > r2 ? 1 : 0;
  const fromEroded = squaredDistance(eroded, width, height);

  const opened = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) opened[i] = mask[i] && fromEroded[i] <= r2 ? 1 : 0;
  return opened;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

// Works out where the torso and the two sleeves of a garment are.
// Returns the torso measurements plus a separate pixel layer for the torso and
// for each sleeve, so sleeves can later follow the person's arms.
export function analyseGarment(imageData) {
  const { data, width, height } = imageData;
  const n = width * height;
  const bounds = findBounds(imageData);
  if (!bounds) return null;

  const bw = bounds.x1 - bounds.x0;
  const mask = new Uint8Array(n);
  let maskArea = 0;
  for (let i = 0; i < n; i += 1) {
    if (data[i * 4 + 3] > 20) {
      mask[i] = 1;
      maskArea += 1;
    }
  }

  // Torso = what survives removing everything thinner than a sleeve.
  const radius = Math.max(3, Math.round(0.1 * bw));
  const opened = openMask(mask, width, height, radius);

  let top = -1;
  let bottom = -1;
  const rowLeft = new Int32Array(height).fill(-1);
  const rowRight = new Int32Array(height).fill(-1);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (opened[y * width + x]) {
        if (rowLeft[y] < 0) rowLeft[y] = x;
        rowRight[y] = x + 1;
      }
    }
    if (rowLeft[y] >= 0) {
      if (top < 0) top = y;
      bottom = y + 1;
    }
  }

  let torso;
  if (top < 0) {
    torso = { left: bounds.x0, right: bounds.x1, top: bounds.y0, bottom: bounds.y1 };
  } else {
    const th = bottom - top;
    const lefts = [];
    const rights = [];
    for (let y = Math.floor(top + 0.3 * th); y < Math.ceil(top + 0.8 * th); y += 1) {
      if (rowLeft[y] >= 0) {
        lefts.push(rowLeft[y]);
        rights.push(rowRight[y]);
      }
    }
    torso = { left: median(lefts), right: median(rights), top, bottom };
    if (torso.right - torso.left < 0.25 * bw) {
      torso = { left: bounds.x0, right: bounds.x1, top: bounds.y0, bottom: bounds.y1 };
    }
  }
  torso.shoulderY = torso.top + 0.06 * (torso.bottom - torso.top);

  // Sleeves = whatever sticks out sideways beyond the torso columns. (The torso
  // columns come from the opened mask, so splayed sleeves are cut off cleanly.)
  const margin = Math.max(2, Math.round(0.01 * bw));
  const sleeves = [];
  const torsoData = new Uint8ClampedArray(data);
  const queue = new Int32Array(n);

  for (const side of ["left", "right"]) {
    const outside = (position) => {
      if (!mask[position]) return false;
      const x = position % width;
      return side === "left" ? x < torso.left - margin : x >= torso.right + margin;
    };

    // The sleeve is the sideways piece that reaches up to the shoulder; a flared
    // hem (cut off from the shoulder) stays part of the torso.
    let seed = -1;
    for (let position = 0; position < n && seed < 0; position += 1) {
      if (outside(position)) seed = position;
    }
    if (seed < 0) continue;

    const piece = new Uint8Array(n);
    let area = 0;
    let minY = height;
    let maxY = 0;
    let head = 0;
    let tail = 0;
    queue[tail++] = seed;
    piece[seed] = 1;
    while (head < tail) {
      const position = queue[head++];
      const x = position % width;
      const y = (position - x) / width;
      area += 1;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const neighbours = [
        x > 0 ? position - 1 : -1,
        x < width - 1 ? position + 1 : -1,
        y > 0 ? position - width : -1,
        y < height - 1 ? position + width : -1,
      ];
      for (const next of neighbours) {
        if (next >= 0 && !piece[next] && outside(next)) {
          piece[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    if (area < 0.015 * maskArea) continue;

    // Root = the shoulder end of the sleeve: the average of its highest pixels.
    const capLimit = minY + Math.max(2, 0.06 * (maxY - minY));
    let jx = 0;
    let jy = 0;
    let jn = 0;
    for (let position = 0; position < n; position += 1) {
      if (!piece[position]) continue;
      const x = position % width;
      const y = (position - x) / width;
      if (y <= capLimit) {
        jx += x;
        jy += y;
        jn += 1;
      }
    }
    const root = [jx / jn, jy / jn];

    // Cuff = average of the sleeve pixels farthest from the root.
    const distances = [];
    for (let position = 0; position < n; position += 1) {
      if (!piece[position]) continue;
      const x = position % width;
      const y = (position - x) / width;
      distances.push([(x - root[0]) ** 2 + (y - root[1]) ** 2, x, y]);
    }
    distances.sort((a, b) => b[0] - a[0]);
    const take = Math.max(1, Math.floor(distances.length * 0.03));
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < take; i += 1) {
      cx += distances[i][1];
      cy += distances[i][2];
    }
    const cuff = [cx / take, cy / take];

    // Sleeve layer = the sleeve plus a small patch of torso under the joint.
    const patch = 0.05 * bw;
    const sleeveData = new Uint8ClampedArray(data.length);
    for (let position = 0; position < n; position += 1) {
      if (!mask[position]) continue;
      const x = position % width;
      const y = (position - x) / width;
      const nearJoint = (x - root[0]) ** 2 + (y - root[1]) ** 2 <= patch * patch;
      if (piece[position] || nearJoint) {
        sleeveData.set(data.subarray(position * 4, position * 4 + 4), position * 4);
      }
      if (piece[position]) torsoData[position * 4 + 3] = 0;
    }
    sleeves.push({ side, data: sleeveData, root, cuff });
  }

  return { bounds, torso, torsoData, sleeves };
}

const toCanvas = (rgba, width, height) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.putImageData(new ImageData(rgba, width, height), 0, 0);
  return canvas;
};

// Loads a garment photo, removes its background and splits it into layers.
// Returns { canvas, bounds, torso, torsoCanvas, sleeves }.
export async function prepareGarment(url) {
  const image = await loadImage(url);
  const shrink = Math.min(1, 800 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * shrink));
  const height = Math.max(1, Math.round(image.naturalHeight * shrink));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);

  const imageData = context.getImageData(0, 0, width, height);
  removeBackground(imageData);
  context.putImageData(imageData, 0, 0);

  const analysis = analyseGarment(imageData);
  if (!analysis) throw new Error("No garment found in the image.");

  return {
    canvas,
    bounds: analysis.bounds,
    torso: analysis.torso,
    torsoCanvas: toCanvas(analysis.torsoData, width, height),
    sleeves: analysis.sleeves.map((sleeve) => ({
      side: sleeve.side,
      root: sleeve.root,
      cuff: sleeve.cuff,
      canvas: toCanvas(sleeve.data, width, height),
    })),
  };
}

/* ---------- Affine maths ---------- */

// Solves the 2x3 affine matrix that maps three source points onto three
// destination points. Returns [a, b, c, d, e, f] for ctx.setTransform, where
// x' = a*x + c*y + e and y' = b*x + d*y + f.
export function computeAffine(src, dst) {
  const [[x1, y1], [x2, y2], [x3, y3]] = src;
  const det = x1 * (y2 - y3) - y1 * (x2 - x3) + (x2 * y3 - x3 * y2);
  if (Math.abs(det) < 1e-9) return null;

  const solve = (v1, v2, v3) => {
    const a = (v1 * (y2 - y3) + v2 * (y3 - y1) + v3 * (y1 - y2)) / det;
    const c = (v1 * (x3 - x2) + v2 * (x1 - x3) + v3 * (x2 - x1)) / det;
    const e =
      (v1 * (x2 * y3 - x3 * y2) +
        v2 * (x3 * y1 - x1 * y3) +
        v3 * (x1 * y2 - x2 * y1)) /
      det;
    return [a, c, e];
  };

  const [a, c, e] = solve(dst[0][0], dst[1][0], dst[2][0]);
  const [b, d, f] = solve(dst[0][1], dst[1][1], dst[2][1]);
  return [a, b, c, d, e, f];
}

/* ---------- Reading the body ---------- */

const point = (landmarks, index, width, height) => [
  landmarks[index].x * width,
  landmarks[index].y * height,
];
const visible = (landmarks, index) => (landmarks[index].visibility ?? 1) >= 0.5;
const midpoint = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const mul = (p, k) => [p[0] * k, p[1] * k];
const byX = (p, q) => (p[0] <= q[0] ? [p, q] : [q, p]);

// Shrinks or grows the destination points around a fixed anchor on the body
// (the neckline for tops, the waist for bottoms), so the garment stays attached.
function scaleAround(points, factor, origin) {
  return points.map((p) => add(origin, mul(sub(p, origin), factor)));
}

export function hasTorso(landmarks) {
  return [
    LANDMARK.LEFT_SHOULDER,
    LANDMARK.RIGHT_SHOULDER,
    LANDMARK.LEFT_HIP,
    LANDMARK.RIGHT_HIP,
  ].every((index) => visible(landmarks, index));
}

function readTorso(landmarks, width, height) {
  const [shoulderA, shoulderB] = byX(
    point(landmarks, LANDMARK.LEFT_SHOULDER, width, height),
    point(landmarks, LANDMARK.RIGHT_SHOULDER, width, height),
  );
  const [hipA, hipB] = byX(
    point(landmarks, LANDMARK.LEFT_HIP, width, height),
    point(landmarks, LANDMARK.RIGHT_HIP, width, height),
  );
  const shoulderMid = midpoint(shoulderA, shoulderB);
  const hipMid = midpoint(hipA, hipB);
  return { shoulderA, shoulderB, hipA, hipB, shoulderMid, hipMid };
}

/* ---------- Fitting garments to the pose ---------- */

// Maps the garment's torso (shoulder line and hem) onto the body's shoulders
// and a point just below the hips.
export function fitTop(landmarks, garment, width, height, scale = 1) {
  if (!hasTorso(landmarks)) return null;
  const { shoulderA, shoulderB, shoulderMid, hipMid } = readTorso(landmarks, width, height);

  const { torso } = garment;
  const src = [
    [torso.left, torso.shoulderY],
    [torso.right, torso.shoulderY],
    [(torso.left + torso.right) / 2, torso.bottom],
  ];

  const body = sub(hipMid, shoulderMid);
  const drop = mul(body, -0.06);
  const dst = scaleAround(
    [
      add(add(shoulderMid, mul(sub(shoulderA, shoulderMid), 1.4)), drop),
      add(add(shoulderMid, mul(sub(shoulderB, shoulderMid), 1.4)), drop),
      add(hipMid, mul(body, 0.15)),
    ],
    scale,
    add(shoulderMid, drop),
  );
  return computeAffine(src, dst);
}

const applyMatrix = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

// Rotates and scales a sleeve about its root so it lies along the person's arm.
function fitSleeve(landmarks, sleeve, torsoMatrix, width, height) {
  const leftIsLower = landmarks[LANDMARK.LEFT_SHOULDER].x < landmarks[LANDMARK.RIGHT_SHOULDER].x;
  const onLeft = sleeve.side === "left";
  const useLeftArm = onLeft === leftIsLower;
  const shoulderIndex = useLeftArm ? LANDMARK.LEFT_SHOULDER : LANDMARK.RIGHT_SHOULDER;
  const elbowIndex = useLeftArm ? 13 : 14;
  const wristIndex = useLeftArm ? 15 : 16;

  const hasElbow = visible(landmarks, elbowIndex);
  const hasWrist = visible(landmarks, wristIndex);
  if (!hasElbow && !hasWrist) return null;

  const shoulder = point(landmarks, shoulderIndex, width, height);
  const elbow = hasElbow ? point(landmarks, elbowIndex, width, height) : null;
  const wrist = hasWrist
    ? point(landmarks, wristIndex, width, height)
    : add(shoulder, mul(sub(elbow, shoulder), 2));

  const torsoScale = Math.sqrt(Math.abs(torsoMatrix[0] * torsoMatrix[3] - torsoMatrix[1] * torsoMatrix[2]));
  const along = sub(sleeve.cuff, sleeve.root);
  const sleeveLength = Math.hypot(along[0], along[1]) * torsoScale;
  if (sleeveLength < 1) return null;

  // Short sleeves follow the upper arm; long sleeves follow the whole arm.
  const upperArm = elbow ? Math.hypot(...sub(elbow, shoulder)) : Infinity;
  const target = elbow && sleeveLength <= 1.1 * upperArm ? elbow : wrist;
  const armVector = sub(target, shoulder);
  const armLength = Math.hypot(armVector[0], armVector[1]);
  if (armLength < 1) return null;
  const direction = mul(armVector, 1 / armLength);

  // Keep the sleeve centred on the arm: slide its root along the arm line.
  const rootOnTorso = applyMatrix(torsoMatrix, sleeve.root);
  const offset = Math.max(0, (rootOnTorso[0] - shoulder[0]) * direction[0] + (rootOnTorso[1] - shoulder[1]) * direction[1]);
  const destRoot = add(shoulder, mul(direction, offset));

  const stretch = Math.min(1.2, Math.max(0.85, (armLength - offset) / sleeveLength));
  const s = torsoScale * stretch;
  const theta = Math.atan2(direction[1], direction[0]) - Math.atan2(along[1], along[0]);
  const a = s * Math.cos(theta);
  const b = s * Math.sin(theta);
  const c = -b;
  const d = a;
  const e = destRoot[0] - (a * sleeve.root[0] + c * sleeve.root[1]);
  const f = destRoot[1] - (b * sleeve.root[0] + d * sleeve.root[1]);
  return [a, b, c, d, e, f];
}

// Draws a top: the torso is fitted first, then the sleeves are laid along the
// arms on top of it.
export function drawTop(context, garment, landmarks, width, height, scale = 1) {
  const torsoMatrix = fitTop(landmarks, garment, width, height, scale);
  if (!torsoMatrix) return;

  drawGarment(context, garment.torsoCanvas, torsoMatrix);
  for (const sleeve of garment.sleeves) {
    const matrix = fitSleeve(landmarks, sleeve, torsoMatrix, width, height) ?? torsoMatrix;
    drawGarment(context, sleeve.canvas, matrix);
  }
}

// Maps the garment's waist corners and hem-centre onto the hips and ankles
// (or an estimated leg length when the ankles are out of frame).
export function fitBottom(landmarks, bounds, width, height, scale = 1) {
  if (!hasTorso(landmarks)) return null;
  const { hipA, hipB, shoulderMid, hipMid } = readTorso(landmarks, width, height);

  const bw = bounds.x1 - bounds.x0;
  const src = [
    [bounds.x0, bounds.y0],
    [bounds.x0 + bw, bounds.y0],
    [bounds.x0 + 0.5 * bw, bounds.y1],
  ];

  const torso = sub(hipMid, shoulderMid);
  const lift = mul(torso, -0.1);

  let hem;
  if (visible(landmarks, LANDMARK.LEFT_ANKLE) && visible(landmarks, LANDMARK.RIGHT_ANKLE)) {
    const ankleMid = midpoint(
      point(landmarks, LANDMARK.LEFT_ANKLE, width, height),
      point(landmarks, LANDMARK.RIGHT_ANKLE, width, height),
    );
    hem = add(ankleMid, mul(sub(ankleMid, hipMid), 0.03));
  } else {
    hem = add(hipMid, mul(torso, 1.8));
  }

  const dst = scaleAround(
    [
      add(add(hipMid, mul(sub(hipA, hipMid), 1.4)), lift),
      add(add(hipMid, mul(sub(hipB, hipMid), 1.4)), lift),
      hem,
    ],
    scale,
    add(hipMid, lift),
  );
  return computeAffine(src, dst);
}

// Baseline for the evaluation: ignores the pose and drops the garment at a
// fixed position and size. "top" or "bottom" selects the placement.
export function fitFixed(kind, bounds, width, height, scale = 1) {
  const bw = bounds.x1 - bounds.x0;
  const bh = bounds.y1 - bounds.y0;
  const targetWidth = (kind === "top" ? 0.5 : 0.36) * width * scale;
  const targetHeight = targetWidth * (bh / bw);
  const left = width / 2 - targetWidth / 2;
  const topEdge = (kind === "top" ? 0.2 : 0.48) * height;
  const src = [
    [bounds.x0, bounds.y0],
    [bounds.x1, bounds.y0],
    [bounds.x0, bounds.y1],
  ];
  const dst = [
    [left, topEdge],
    [left + targetWidth, topEdge],
    [left, topEdge + targetHeight],
  ];
  return computeAffine(src, dst);
}

/* ---------- Drawing ---------- */

export function drawGarment(context, garmentCanvas, matrix) {
  if (!matrix) return;
  context.save();
  context.setTransform(...matrix);
  context.drawImage(garmentCanvas, 0, 0);
  context.restore();
}

export function drawSkeleton(context, landmarks, width, height) {
  context.save();
  context.strokeStyle = "#141414";
  context.fillStyle = "#e5371f";
  context.lineWidth = 2;
  for (const [from, to] of POSE_CONNECTIONS) {
    context.beginPath();
    context.moveTo(landmarks[from].x * width, landmarks[from].y * height);
    context.lineTo(landmarks[to].x * width, landmarks[to].y * height);
    context.stroke();
  }
  for (const landmark of landmarks) {
    context.beginPath();
    context.arc(landmark.x * width, landmark.y * height, 3.5, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}