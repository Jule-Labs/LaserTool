export function arcSummary(report) {
  if (!report) return '';
  if (report.stockFallback) return ' Kept G1 lines because stock boundary checks are enabled.';
  if (!report.arcs) return ' Kept G1 lines. No qualifying curves.';
  return ' '+report.arcs+' arcs replaced '+report.replaced+' G1 moves. Maximum rounded chord deviation '+report.maxDeviation.toFixed(5)+' mm.';
}
