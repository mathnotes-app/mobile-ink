#include "InputSmoothing.h"

#include <algorithm>
#include <cmath>

namespace nativedrawing {

namespace {

// Pen speeds in engine units (device pixels) per millisecond. Below the slow
// bound the filter applies its strongest stabilization; above the fast bound
// it applies its lightest.
constexpr float kSlowSpeed = 0.3f;
constexpr float kFastSpeed = 3.0f;
// Apple Pencil and most Android styluses report at 240 Hz.
constexpr float kFallbackSampleMillis = 4.0f;
constexpr float kMinimumSampleMillis = 1.0f;
// Response of the velocity filter per sample (about 16 ms at 240 Hz).
constexpr float kVelocityResponse = 0.25f;

struct AdaptiveRange {
    float slowFactor;
    float fastFactor;
};

AdaptiveRange adaptiveRange(InkSmoothingLevel level) {
    return level == InkSmoothingLevel::High
        ? AdaptiveRange{0.08f, 0.30f}
        : AdaptiveRange{0.16f, 0.42f};
}

}  // namespace

bool parseInkSmoothingLevel(const std::string& value, InkSmoothingLevel& level) {
    if (value == "off") { level = InkSmoothingLevel::Off; return true; }
    if (value == "low") { level = InkSmoothingLevel::Low; return true; }
    if (value == "medium") { level = InkSmoothingLevel::Medium; return true; }
    if (value == "high") { level = InkSmoothingLevel::High; return true; }
    return false;
}

void InkVelocityEstimator::reset(float x, float y, long timestamp) {
    lastX_ = x;
    lastY_ = y;
    lastTimestamp_ = timestamp;
    velocityX_ = 0.0f;
    velocityY_ = 0.0f;
}

float InkVelocityEstimator::update(float x, float y, long timestamp) {
    const long delta = timestamp - lastTimestamp_;
    const float elapsed = delta > 0
        ? std::max(kMinimumSampleMillis, static_cast<float>(delta))
        : kFallbackSampleMillis;
    const float sampleVelocityX = (x - lastX_) / elapsed;
    const float sampleVelocityY = (y - lastY_) / elapsed;
    lastX_ = x;
    lastY_ = y;
    lastTimestamp_ = timestamp;
    if (std::isfinite(sampleVelocityX) && std::isfinite(sampleVelocityY)) {
        velocityX_ += kVelocityResponse * (sampleVelocityX - velocityX_);
        velocityY_ += kVelocityResponse * (sampleVelocityY - velocityY_);
    }
    return std::hypot(velocityX_, velocityY_);
}

float inkSmoothingCoordinateFactor(InkSmoothingLevel level, float legacyFactor, float speed) {
    switch (level) {
        case InkSmoothingLevel::Off:
            return 1.0f;
        case InkSmoothingLevel::Low:
            return legacyFactor;
        case InkSmoothingLevel::Medium:
        case InkSmoothingLevel::High:
            break;
    }
    const AdaptiveRange range = adaptiveRange(level);
    if (!std::isfinite(speed) || speed <= 0.0f) return range.slowFactor;
    const float t = std::clamp((speed - kSlowSpeed) / (kFastSpeed - kSlowSpeed), 0.0f, 1.0f);
    return range.slowFactor + (range.fastFactor - range.slowFactor) * t;
}

bool inkSmoothingConnectsLiveTip(InkSmoothingLevel level) {
    return level == InkSmoothingLevel::Medium || level == InkSmoothingLevel::High;
}

} // namespace nativedrawing
