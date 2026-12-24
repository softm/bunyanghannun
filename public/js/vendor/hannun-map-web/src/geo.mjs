export function distance(a,b){
 if(!a||!b||![a.lat,a.lng,b.lat,b.lng].every(Number.isFinite))return Infinity;
 const r=x=>x*Math.PI/180,v=Math.sin(r(b.lat-a.lat)/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(r(b.lng-a.lng)/2)**2;
 return 12742*Math.asin(Math.sqrt(Math.min(1,v)));
}

const boundaryMargin = 0.005;

export function shouldTightenRegionFit(box, bounds, minimumRatio = 1.65) {
    if (!Array.isArray(box) || box.length < 4 || !bounds) return false;
    const regionWidth = box[2] - box[0], regionHeight = box[3] - box[1];
    const viewportWidth = bounds.east - bounds.west, viewportHeight = bounds.north - bounds.south;
    if (![regionWidth, regionHeight, viewportWidth, viewportHeight].every(value => Number.isFinite(value) && value > 0)) return false;
    return viewportWidth / regionWidth >= minimumRatio && viewportHeight / regionHeight >= minimumRatio;
}

export function intersects(box, bounds, margin = boundaryMargin) {
    if (!box) return true;
    return box[0] - margin <= bounds.east && box[2] + margin >= bounds.west
        && box[1] - margin <= bounds.north && box[3] + margin >= bounds.south;
}

export function contains(bounds, point) {
    return point.lng >= bounds.west && point.lng <= bounds.east && point.lat >= bounds.south && point.lat <= bounds.north;
}
