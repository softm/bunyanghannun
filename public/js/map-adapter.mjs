// Service-specific marker identity and semantic rendering. The shared Naver
// adapter owns SDK marker objects; the sale explorer owns official notices.
export function groupSaleSites(rows, positions) {
  const groups = new Map();
  for (const row of rows) for (const site of positions(row)) {
    const id = saleSiteKey(site);
    if (!groups.has(id)) groups.set(id, {...site,id,rows:[]});
    const group = groups.get(id);
    if (!group.rows.some(r => r.id === row.id)) group.rows.push(row);
  }
  return groups;
}
export function saleSiteKey(s) {
  return (s.approximate ? "area:" : s.representative ? "representative:" : "site:") + s.lat + "," + s.lng;
}
export function createSaleMarkerLayer(adapter) {
  let previous = new Map(), groups = new Map();
  return {
    update(nextGroups, render) {
      const next = new Map();
      for (const [key, group] of nextGroups) {
        const marker = render(group);
        next.set(key, {...marker,key,point:{lat:group.lat,lng:group.lng}});
      }
      const add=[],update=[],remove=[];
      for (const [key, marker] of next) {
        const old=previous.get(key);
        // Render content includes price mode, phase, bookmarks, precision,
        // labels and selection. Clicks resolve the current group, even when
        // the icon did not change after filtering.
        if (!old) add.push(marker);
        else if (old.html!==marker.html || old.selected!==marker.selected) update.push(marker);
      }
      for (const key of previous.keys()) if (!next.has(key)) remove.push(key);
      groups=nextGroups;
      adapter.patch({add,update,remove});
      previous=next;
    },
    group(key) {return groups.get(key);}
  };
}
