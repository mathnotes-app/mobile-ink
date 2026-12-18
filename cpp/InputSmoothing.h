#pragma once

#include <string>

namespace nativedrawing {

/**
 * User-selectable positional smoothing for live ink.
 *
 * Low is the engine's historical behavior and the default: a fixed
 * exponential filter whose factor depends only on the tool profile.
 * Off feeds raw coordinates. Medium and High stabilize harder while the pen
 * moves slowly (where hand tremor is visible) and relax toward raw input as
 * it speeds up (where lag would be visible). Pressure and altitude keep
 * their existing filters at every level because they only shape width.
 */
enum class InkSmoothingLevel : int {
    Off = 0,
    Low = 1,
    Medium = 2,
    High = 3,
};

/** Parses "off", "low", "medium" or "high". Returns false for anything else. */
bool parseInkSmoothingLevel(const std::string& value, InkSmoothingLevel& level);

/**
 * Pen speed in engine units per millisecond, estimated from a filtered
 * velocity vector. Tremor alternates direction and cancels out, so it does
 * not read as fast movement and disable the stabilization meant for it.
 */
class InkVelocityEstimator {
public:
    void reset(float x, float y, long timestamp);
    /** Adds a raw sample and returns the filtered speed. */
    float update(float x, float y, long timestamp);

private:
    float lastX_ = 0.0f;
    float lastY_ = 0.0f;
    long lastTimestamp_ = 0;
    float velocityX_ = 0.0f;
    float velocityY_ = 0.0f;
};

/**
 * Interpolation factor for the next coordinate sample: 1 keeps the raw sample,
 * smaller values keep the filtered point closer to its previous position.
 *
 * @param legacyFactor The factor the engine used before smoothing levels existed.
 * @param speed        Filtered pen speed from InkVelocityEstimator.
 */
float inkSmoothingCoordinateFactor(InkSmoothingLevel level, float legacyFactor, float speed);

/**
 * True for the speed-adaptive levels (Medium, High). They lag far enough
 * behind the pen that the live stroke is joined to the raw pen position. The
 * join is drawn as a transient segment while the pen moves and committed as
 * the final point when it lifts, so the saved stroke matches the last frame
 * the user saw.
 */
bool inkSmoothingIsAdaptive(InkSmoothingLevel level);

} // namespace nativedrawing
