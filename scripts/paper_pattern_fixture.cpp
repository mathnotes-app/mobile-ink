#include "../cpp/PaperPattern.h"

using nativedrawing::PaperAxis;
using nativedrawing::PaperPattern;

extern "C" float paperPatternFixture(const char* type, float cells, float* first, int* count, int* major) {
  const PaperPattern pattern = PaperPattern::parse(type);
  if (pattern.kind == PaperPattern::Kind::None) return 0;
  const PaperAxis axis = pattern.kind == PaperPattern::Kind::Dotted ? PaperAxis::dots(cells)
    : pattern.kind == PaperPattern::Kind::Graph ? PaperAxis::graph(cells) : PaperAxis::lines(cells);
  *first = axis.first;
  *count = axis.count;
  *major = axis.firstMajor;
  return pattern.across;
}
