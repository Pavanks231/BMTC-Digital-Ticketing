export function normalizeJourneyStops(value) {
  if (!Array.isArray(value) || value.length < 3 || value.length > 4
    || value.some(id => !Number.isSafeInteger(id) || id < 1)
    || new Set(value).size !== value.length) return null;
  return value;
}

export function resolveStudentJourney(points, rows) {
  const directions = new Map();
  for (const row of rows) {
    const id = Number(row.route_direction_id);
    if (!directions.has(id)) directions.set(id, {
      directionId: id, routeCode: row.route_code, direction: row.direction_name, stops: [],
    });
    directions.get(id).stops.push({
      id: Number(row.stop_id), name: row.stop_name, sequence: Number(row.sequence_number),
    });
  }

  const candidates = points.map((_, start) => {
    const found = [];
    for (const route of directions.values()) {
      let first = -1;
      let matched = start;
      for (const [index, stop] of route.stops.entries()) {
        if (stop.id !== points[matched]) continue;
        if (matched === start) first = index;
        else {
          const stops = route.stops.slice(first, index + 1);
          const ordered = stops.filter(item => points.includes(item.id)).map(item => item.id);
          if (ordered.length === matched - start + 1
            && ordered.every((id, offset) => id === points[start + offset])
            && new Set(stops.map(item => item.id)).size === stops.length) {
            found.push({ end: matched, leg: { ...route, from: stops[0].sequence,
              stops: stops.map(({id, name}) => ({id, name})),
            } });
          }
        }
        matched++;
        if (matched === points.length) break;
      }
    }
    return found;
  });

  let best = null;
  function visit(index, legs, seen, length) {
    if (index === points.length - 1) {
      if (!best || legs.length < best.legs.length || (legs.length === best.legs.length && length < best.length)) {
        best = { legs, length };
      }
      return;
    }
    if (best && legs.length >= best.legs.length) return;
    for (const { end, leg } of candidates[index]) {
      const ids = leg.stops.slice(1).map(stop => stop.id);
      if (ids.some(id => seen.has(id))) continue;
      visit(end, [...legs, leg], new Set([...seen, ...ids]), length + ids.length);
    }
  }
  visit(0, [], new Set([points[0]]), 0);
  return best?.legs ?? null;
}
