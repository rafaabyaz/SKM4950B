import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";

// MediaPipe Pose landmark indices used by the try-on canvas.
export const LANDMARK = {
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
};

// Landmark pairs used to draw the skeleton overlay.
export const POSE_CONNECTIONS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
];

let landmarkerPromise = null;

// Loads the model once and reuses it (the first call takes a few seconds).
function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = FilesetResolver.forVisionTasks("/mediapipe")
      .then((vision) =>
        PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: "/models/pose_landmarker_lite.task" },
          runningMode: "IMAGE",
          numPoses: 1,
        }),
      )
      .catch((error) => {
        landmarkerPromise = null; // allow a retry after a failure
        throw error;
      });
  }
  return landmarkerPromise;
}

// Detects body landmarks in an <img> element.
// Returns { landmarks, ms } where landmarks are normalised (0-1) {x, y, z, visibility},
// or { landmarks: null, ms } when no person is found.
export async function detectPose(imageElement) {
  const landmarker = await getLandmarker();
  const started = performance.now();
  const result = landmarker.detect(imageElement);
  const ms = performance.now() - started;
  const landmarks = result.landmarks?.[0] ?? null;
  return { landmarks, ms };
}