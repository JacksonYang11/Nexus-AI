// A's two demonstration months use August source dates for weekday checks.
// Round the two leave components separately, then distribute in cents.
const cents = n => Math.round(n * 100);
const total = (rows, field) => rows.reduce((sum, r) => sum + cents(r[field] ?? 0), 0) / 100;

export const baseByRole = {
  门卫巡守员: 3000,
  宾馆服务员: 2500,
  "宾馆服务员（综合）": 2500,
  综合维修工: 2500,
};
const nightDates = (days) =>
  days.flatMap((mark, i) => (mark === "夜" ? [i + 1] : []));
const leaveDates = (days) =>
  days.flatMap((mark, i) => {
    const dow = new Date(Date.UTC(2026, 7, i + 1)).getUTCDay();
    return mark === "年" && dow > 0 && dow < 6 ? [i + 1] : [];
  });
export function calculateA(projection) {
  const a=projection.data;
  // Position and source coordinates come from the masked staff mapping.
  // The original G-column reference is carried solely for independent review.
  const roster = new Map(
    a.salary.map((row) => [
      row[1],
      {
        role: row[2],
        masterRow: row[12],
        referenceRow: row[13],
        reference: row[14],
      },
    ]),
  );
  const roomRate =
    a.rooms >= 21
      ? 100
      : a.rooms >= 11
        ? 66
        : a.rooms >= 6
          ? 33
          : a.rooms >= 1
            ? 10
            : 0;
  const rows = a.time.map((t) => {
    const [attendanceRow, id, shift] = t;
    const mapped = roster.get(id);
    const item=projection.employees.find(person=>person.id===id);
    const dates = nightDates(t.slice(6)),
      leave = leaveDates(t.slice(6));
    const charges = a.deductions.filter((row) => row[1] === id);
    const food = a.meals.filter((row) => row[1] === id);
    const qualityLeave = Math.round((60000 * leave.length) / 21.75);
    const safetyLeave = Math.round((50000 * leave.length) / 21.75);
    const holidayDays = Number(t[5]) || 0;
    const holidayBase = mapped.role === "门卫巡守员" ? baseByRole[mapped.role] : 2660;
    return {
      ...mapped,
      holidayBase,
      holidayDays,
      holiday: Math.round(holidayBase * holidayDays / 21.75),
      id,
      shift,
      attendanceRow,
      dates,
      leave,
      charges,
      food,
      base: baseByRole[mapped.role],
      performance: (650 * roomRate) / 100,
      quality: 600,
      safety: 500,
      nights:item.nights, rate:item.rate, corrected:item.updated,
      night: item.amount,
      qualityDeduction: total(charges, 2),
      qualityLeave: qualityLeave / 100,
      safetyLeave: safetyLeave / 100,
      absence: (qualityLeave + safetyLeave) / 100,
      shared: 0,
      received: [],
      allocated: [],
      meal: total(
        food.filter((r) => r[2] === "当期"),
        6,
      ),
      mealPrior: total(
        food.filter((r) => r[2] !== "当期"),
        6,
      ),
    };
  });
  for (const giver of rows) {
    if (!giver.absence || giver.role.includes("综合）")) continue;
    const peers = rows
      .filter((row) => row !== giver && row.role === giver.role)
      .sort((a, b) => a.id.localeCompare(b.id));
    if (!peers.length) continue;
    const pool = cents(giver.absence),
      regular = Math.round(pool / peers.length);
    peers.forEach((peer, i) => {
      const part = i === peers.length - 1 ? pool - regular * i : regular;
      peer.shared = (cents(peer.shared) + part) / 100;
      peer.received.push({ id: giver.id, amount: part / 100 });
      giver.allocated.push({ id: peer.id, amount: part / 100 });
    });
  }
  for (const r of rows) {
    r.assessment =
      (cents(r.performance) + cents(r.quality) + cents(r.safety)) / 100;
    const fields = [
      r.base,
      r.assessment,
      r.night,
      -r.qualityDeduction,
      -r.absence,
      r.shared,
      r.holiday,
    ];
    r.gross = fields.reduce((sum, v) => sum + cents(v), 0) / 100;
  }
  const totals = Object.fromEntries(
    [
      "base",
      "performance",
      "quality",
      "safety",
      "assessment",
      "night",
      "qualityDeduction",
      "absence",
      "shared",
      "holiday",
      "gross",
      "meal",
      "mealPrior",
    ].map((field) => [field, total(rows, field)]),
  );
  return { code: "A", rows, projection, roomRate, rooms: a.rooms, ...totals };
}
