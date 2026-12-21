#pragma once

#include <algorithm>
#include <cmath>
#include <string>

namespace nativedrawing {

/**
 * Grid, dotted and graph paper with an explicit square size, written as
 * "grid-42", "dotted-34" or "graph-42.5": the number is how many squares fit
 * across the page. Counting squares instead of units keeps the paper the same
 * at every canvas width and export scale.
 *
 * The plain "grid", "dotted" and "graph" names keep their historical spacing
 * and are not handled here. The iOS (MobileInkPaperPattern.swift) and Android
 * (PaperPattern.kt) page views mirror this geometry.
 */
struct PaperPattern {
    enum class Kind { None, Grid, Dotted, Graph };

    static constexpr float kMinAcross = 8.0f;
    static constexpr float kMaxAcross = 200.0f;
    static constexpr int kGraphMajorMultiple = 5;

    Kind kind = Kind::None;
    float across = 0.0f;

    static PaperPattern parse(const std::string& type) {
        PaperPattern pattern;
        const size_t dash = type.find('-');
        if (dash == std::string::npos) return pattern;
        const std::string name = type.substr(0, dash);
        const Kind kind = name == "grid" ? Kind::Grid
            : name == "dotted" ? Kind::Dotted
            : name == "graph" ? Kind::Graph : Kind::None;
        if (kind == Kind::None) return pattern;

        // Digits with at most three decimals, parsed by hand so the device
        // locale cannot change the decimal separator.
        float value = 0.0f;
        float place = 0.0f;
        int whole = 0;
        int decimals = 0;
        for (size_t i = dash + 1; i < type.size(); ++i) {
            const char c = type[i];
            if (c == '.' && place == 0.0f && whole > 0) {
                place = 0.1f;
            } else if (c >= '0' && c <= '9') {
                if (place == 0.0f) {
                    if (++whole > 3) return pattern;
                    value = value * 10.0f + static_cast<float>(c - '0');
                } else {
                    if (++decimals > 3) return pattern;
                    value += static_cast<float>(c - '0') * place;
                    place *= 0.1f;
                }
            } else {
                return pattern;
            }
        }
        if (whole == 0 || (place != 0.0f && decimals == 0)) return pattern;
        if (value < kMinAcross || value > kMaxAcross) return pattern;
        pattern.kind = kind;
        pattern.across = value;
        return pattern;
    }
};

/** Where pattern lines or dots fall along one side of a page, in squares. */
struct PaperAxis {
    float first = 0.0f;
    int count = 0;
    /** Index of the first line that is a graph paper major line. */
    int firstMajor = 0;

    static float snapped(float cells) {
        const float nearest = std::round(cells);
        return std::fabs(cells - nearest) <= 0.05f ? nearest : cells;
    }

    /**
     * Squares stay square, so a page side that is not a whole number of them
     * shares the remainder between both edges. When that would leave a sliver,
     * one square fewer is centered and the edges become partial squares wide
     * enough to look intended. Lines never sit on the page edge itself.
     */
    static PaperAxis lines(float cells) {
        const float n = snapped(cells);
        float whole = std::floor(n);
        float margin = (n - whole) / 2.0f;
        if (margin > 0.0f && margin < kSliver && whole > 1.0f) {
            whole -= 1.0f;
            margin = (n - whole) / 2.0f;
        }
        PaperAxis axis;
        axis.first = margin > 0.0f ? margin : 1.0f;
        axis.count = static_cast<int>(margin > 0.0f ? whole + 1.0f : whole - 1.0f);
        return axis;
    }

    /** Dots sit at square corners, or half a square in when the page fits exactly. */
    static PaperAxis dots(float cells) {
        const float n = snapped(cells);
        if (n != std::floor(n)) return lines(n);
        PaperAxis axis;
        axis.first = 0.5f;
        axis.count = static_cast<int>(n);
        return axis;
    }

    /** Graph paper centers its major squares and lets minor lines follow them. */
    static PaperAxis graph(float cells) {
        const float n = snapped(cells);
        const float major = static_cast<float>(PaperPattern::kGraphMajorMultiple);
        const float most = std::floor(n / major);
        float offset = (n - most * major) / 2.0f;
        if (most > 1.0f && isSliver(offset)) offset = (n - (most - 1.0f) * major) / 2.0f;
        const int before = static_cast<int>(std::floor(offset + 0.001f));
        PaperAxis axis;
        axis.first = std::max(0.0f, offset - static_cast<float>(before));
        axis.firstMajor = before;
        if (axis.first < 0.001f) {
            axis.first = 1.0f;
            axis.firstMajor = before == 0 ? PaperPattern::kGraphMajorMultiple - 1 : before - 1;
        }
        axis.count = std::max(0, static_cast<int>(std::ceil(n - axis.first - 0.001f)));
        return axis;
    }

    bool isMajor(int index) const {
        return index % PaperPattern::kGraphMajorMultiple == firstMajor % PaperPattern::kGraphMajorMultiple;
    }

private:
    static constexpr float kSliver = 0.3f;

    static bool isSliver(float offset) {
        const float part = offset - std::floor(offset);
        return part > 0.001f && part < kSliver;
    }
};

} // namespace nativedrawing
