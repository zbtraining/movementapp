# Revive Movement Score: Scoring Rubric v1.2

Overhead squat, front view then right side view. Every checkpoint is scored on a sliding scale: full points at the "full" value, zero at the "zero" value, straight line in between. Distances are a percentage of the client's body height (or foot length / stance width where stated).

## Test protocol
- iPad on a tripod at hip height, about 3 m away, taped marks for tripod and feet.
- Feet shoulder width, toes out 15–20°. Arms overhead in a V.
- Tempo: 3 s down, 1 s hold at the bottom, 2 s up. 3 reps per view.
- Front view first, then turn left so the right side faces the camera.
- Standard distance set once per room by calibration.

## Mobility (30)
| Checkpoint | Points | Full | Zero |
|---|---|---|---|
| Depth (knee angle at bottom) | 10 | ≤ 40° (calf to hamstring) | ≥ 120° |
| Trunk hold (change in lean after it peaks, to the bottom) | 10 | ≤ 5° | ≥ 30° |
| Arms overhead (arms vs. trunk line, side view) | 10 | ≤ 10° forward | ≥ 40° forward |

## Stability (25)
| Checkpoint | Points | Full | Zero |
|---|---|---|---|
| Bottom pause shaking (tracked points' wobble, % of height) | 10 | ≤ 0.6% (reference ≈ 0.1–0.4%) | ≥ 2.0% (provisional, tune with real clients) |
| Bottom pause drift (centre of gravity vs. mid-foot) | 10 | within 10% of foot length | 50% (heels or toes) |
| Whole-rep control (same measure over the whole rep) | 5 | ≤ 0.6% | ≥ 2.0% (provisional) |

## Posture (25)
| Checkpoint | Points | Full | Zero |
|---|---|---|---|
| Starting stack (hips and shoulders over the ankle; wrists not included) | 8 | ≤ 2% | ≥ 10% |
| Hinge (peak trunk lean; lean and knee bend happen together) | 9 | 20–25° | < 5° or > 50° |
| Up path matches down path (trunk angle) | 8 | ≤ 5° difference | ≥ 25° |

## Symmetry (20)
| Checkpoint | Points | Full | Zero |
|---|---|---|---|
| Knee tracking (each knee vs. toe line, 3 pts per side) | 6 | ≤ 5° | ≥ 20° in or out |
| Hip level (tilt change from the client's own standing start) | 4 | ≤ 2° | ≥ 10° |
| Shoulder level (tilt change from standing start) | 4 | ≤ 2° | ≥ 10° |
| Arm symmetry (wrist height difference) | 3 | ≤ 3% | ≥ 15% |
| Shift off centre (hips/shoulders vs. midpoint of feet) | 3 | ≤ 3% of stance width | ≥ 20% |

## Body map flags
- Ankles: trunk tipping forward on the way down, limited depth, heels lifting (heel lift is a flag, not points).
- Knees: caving in or bowing out, left/right difference.
- Hips: hip line tilting, shifting sideways, poor hinge.
- Core/trunk: lean not holding, shaking or drift in the bottom pause.
- Shoulders: arms falling forward, uneven arms, shoulder line tilting.

## How it's measured (v1.2 engine)
- Reps are found from the hip path in each view; every checkpoint is averaged over the reps found.
- Feet are taken from the standing frames just before each rep (they stay planted, and the tracker loses them at depth).
- Knee tracking is judged only in the lower half of each rep.
- Body map: a region is green if it loses under 15% of its points, yellow under 40%, red above. Knees are coloured per side. Heel lift turns ankles yellow at least.
- Top focus areas: the three checkpoints with the biggest point losses (at least 0.8 points).

## Change log
- v1.0: first draft.
- v1.1: arms in a V; hinge = lean and knee bend together, peak 20–25°; trunk hold measured after the peak.
- v1.2: wrists removed from the starting stack (arms scored once, under Arms overhead); hip and shoulder tilt measured relative to the client's standing start, so camera tilt does not cost points.
- v1.2 engine: stability thresholds set provisionally (0.6% full, 2.0% zero); feet fixed from standing frames; knee tracking judged while squatting.
