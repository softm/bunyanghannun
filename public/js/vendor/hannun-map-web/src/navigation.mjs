const validPoint = point => point && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng))
    && point.lat >= 31.43 && point.lat <= 44.35 && point.lng >= 122.37 && point.lng <= 132;
export function navigationLinks({name: title, address: addr, point}, {ua = '', appName} = {}) {
    const name = String(title || addr || '').trim();
    const address = String(addr || '').trim() || name;
    if (!validPoint(point)) {
        const web = `https://map.naver.com/p/search/${encodeURIComponent(address)}`;
        return {href:web, web, label:'주소로 지도 검색'};
    }
    const lat = Number(point.lat), lng = Number(point.lng);
    // Naver web directions use Web Mercator metres; the native scheme uses WGS84.
    const radius = 6378137, x = radius * lng * Math.PI / 180;
    const y = radius * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
    const web = `https://map.naver.com/p/directions/-/${x},${y},${encodeURIComponent(name)},,ADDRESS_POI/-/car`;
    if (!appName) return {href:web,web,label:'네이버지도 길찾기'};
    const query = new URLSearchParams({dlat:lat,dlng:lng,dname:name,appname:appName}).toString();
    if (/Android/i.test(ua)) return {href:`intent://navigation?${query}#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.nhn.android.nmap;S.browser_fallback_url=${encodeURIComponent(web)};end`,web,label:'네이버 내비 길안내'};
    if (/iPhone|iPad|iPod/i.test(ua)) return {href:`nmap://navigation?${query}`,web,label:'네이버 내비 길안내'};
    return {href:web,web,label:'네이버지도 길찾기'};
}

// Arm only on a user click on an iOS navigation link.
export function armNavigationFallback({href, web}, env = globalThis, delay = 2200) {
  if (!href.startsWith('nmap:') || new URL(web).origin !== 'https://map.naver.com') return () => {}
  const doc = env.document
  const visibility = () => { if (doc.hidden) cancel() }
  function cancel() {
    env.clearTimeout(timer)
    doc.removeEventListener('visibilitychange',visibility)
    env.removeEventListener('pagehide',cancel)
  }
  const timer = env.setTimeout(() => {
    cancel()
    if (!doc.hidden) env.location.href = web
  },delay)
  doc.addEventListener('visibilitychange',visibility)
  env.addEventListener('pagehide',cancel,{once:true})
  return cancel
}
