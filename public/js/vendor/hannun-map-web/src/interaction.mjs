export function isTap(start,end){return !!start&&start.id===end.id&&!start.multi&&!start.moved&&end.inside&&end.time-start.time<600&&Math.hypot(end.x-start.x,end.y-start.y)<10}
export function focusAction(active,mobile=false){return active?(mobile?'collapse-menu':'leave'):null}

export function canCollapseToolbar({enabled, mode, collapsed, immersive, overlayOpen, filtersOpen, typeOpen}) {
    return enabled && mode === 'map' && !collapsed && !immersive && !overlayOpen && !filtersOpen && !typeOpen;
}

export function swipeStep(dx, dy, elapsed) {
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6) return null;
    return dx < 0 ? 'next' : 'previous';
}

// A pull starts at the top of the vertical list, never inside a nested control.
export function pullDistance(dx,dy,{threshold=76,max=140}={}){
  const distance=dy>0&&Math.abs(dx)<dy*.65?Math.min(max,dy):0
  return {distance,armed:distance>=threshold}
}
export function readingStage(previous,current,stage='expanded'){
  if(current<=4||previous-current>=24)return 'expanded'
  if(current-previous<4)return stage
  if(current>=120)return 'reading'
  if(current>=48)return 'search'
  return stage
}
