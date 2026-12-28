export function normalizeAddressKey(value) {
    return String(value || '')
        .normalize('NFKC')
        .replace(/[()[\]{}]/g, ' ')
        .replace(/[,·]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

export function simplifyAddress(value) {
    const clean = String(value || '')
        .normalize('NFKC')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const road = clean.match(/^(.+?(?:대로|로|길)\s*\d+(?:-\d+)?)(?:\s|$)/);
    if (road) return road[1].trim();
    /** SOFTM-INSTITUTION-ADDRESS START 날짜:20260905 : 지번의 번지·호를 보존하면서 건물명·층수를 좌표 검색에서 분리 */
    const parcel = clean.match(/^(.+?(?:동|리|가)\s+(?:산\s*)?\d+)(?:번지(?:\s*(\d+)\s*호)?|-(\d+))?(?=\s|$)/);
    if (parcel) return parcel[1].trim() + (parcel[2] || parcel[3] ? `-${parcel[2] || parcel[3]}` : '');
    /** SOFTM-INSTITUTION-ADDRESS END */
    return clean.replace(/\s+(?:지하\s*)?\d+(?:층|호)(?:\s.*)?$/u, '').trim();
}

function validCoord(value) {
    return value && Number.isFinite(value.lat) && Number.isFinite(value.lng)
        && value.lat >= -90 && value.lat <= 90 && value.lng >= -180 && value.lng <= 180;
}
function areaName(region, key) {
    return String(region?.[key]?.name || '').trim();
}

function landNumber(land) {
    const first = String(land?.number1 || '').trim();
    const second = String(land?.number2 || '').trim();
    return first ? first + (second ? `-${second}` : '') : '';
}

function compactRegion(region) {
    return {
        area1: { name: areaName(region, 'area1') },
        area2: { name: areaName(region, 'area2') },
        area3: { name: areaName(region, 'area3') },
        area4: { name: areaName(region, 'area4') }
    };
}

function compactLand(land) {
    return {
        type: String(land?.type || ''),
        name: String(land?.name || '').trim(),
        number1: String(land?.number1 || '').trim(),
        number2: String(land?.number2 || '').trim(),
        addition0: {
            type: String(land?.addition0?.type || ''),
            value: String(land?.addition0?.value || '').trim()
        }
    };
}

function joinAddress(parts) {
    return parts.map(value => String(value || '').trim()).filter(Boolean).join(' ');
}

export function buildReverseResult(results) {
    const road = results.find(item => item?.name === 'roadaddr');
    const jibun = results.find(item => item?.name === 'addr');
    const primary = road || jibun || results[0];
    if (!primary?.region) return null;
    const region = primary.region;
    const area1 = areaName(region, 'area1');
    const area2 = areaName(region, 'area2');
    const area3 = areaName(region, 'area3');
    const area4 = areaName(region, 'area4');
    const separateWard = /(?:시|군)$/u.test(area2) && /구$/u.test(area3);
    const city = separateWard ? `${area2} ${area3}` : (area2 || area3);
    const neighborhood = separateWard ? area4 : area3;
    const roadRegion = road?.region || region;
    const roadAddress = road ? joinAddress([
        areaName(roadRegion, 'area1'),
        separateWard ? `${areaName(roadRegion, 'area2')} ${areaName(roadRegion, 'area3')}` : areaName(roadRegion, 'area2'),
        road.land?.name,
        landNumber(road.land)
    ]) : '';
    const jibunRegion = jibun?.region || region;
    const jibunAddress = jibun ? joinAddress([
        areaName(jibunRegion, 'area1'),
        areaName(jibunRegion, 'area2'),
        areaName(jibunRegion, 'area3'),
        areaName(jibunRegion, 'area4'),
        jibun.land?.name,
        landNumber(jibun.land)
    ]) : '';
    const fullAddress = roadAddress || jibunAddress || joinAddress([area1, area2, area3, area4]);
    return {
        province: area1,
        city,
        district: neighborhood,
        neighborhood,
        roadAddress,
        jibunAddress,
        address: fullAddress,
        fullAddress,
        region: compactRegion(region),
        land: compactLand(primary.land)
    };
}

function validReverseResult(value) {
    return value && typeof value.province === 'string' && typeof value.city === 'string'
        && Boolean(value.province || value.city || value.address);
}

import { cacheTasks, createQueue } from './requests.mjs'

export function createGeocoder(maps, {concurrency = 4, timeout = 10000, ...options} = {}) {
  const service = maps?.Service
  if (!service?.geocode || !service.reverseGeocode) throw Error('GEOCODER_UNAVAILABLE')
  const enqueue = createQueue(concurrency)
  const cache = cacheTasks(options)
  function call(method, params) {
    return enqueue(() => new Promise((resolve,reject) => {
      const timer = setTimeout(() => reject(Error('GEOCODER_TIMEOUT')),timeout)
      try {
        service[method](params,(status,response) => {
          clearTimeout(timer)
          if (status !== service.Status.OK) reject(Error('GEOCODER_STATUS_' + status))
          else resolve(response?.v2)
        })
      } catch (error) { clearTimeout(timer); reject(error) }
    }))
  }
  async function candidates(query) {
    const text = String(query ?? '').trim()
    if (!text) return []
    return (await cache.get('query:' + normalizeAddressKey(text),async () => {
      const response = await call('geocode',{query:text})
      const rows = []
      for (const item of response?.addresses ?? []) {
        if (!String(item?.x ?? '').trim() || !String(item?.y ?? '').trim()) continue
        const point = {lat:Number(item.y),lng:Number(item.x)}
        if (validCoord(point)) rows.push({label:item.roadAddress || item.jibunAddress || '',point})
      }
      return rows.length ? rows : null
    })) ?? []
  }
  async function searchAddresses(query) {
    const seen = new Set()
    return (await candidates(query)).filter(({label,point}) => {
      const key = JSON.stringify([label,point.lat,point.lng])
      if (!label || seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  async function geocodeAddress(address) {
    const text = String(address ?? '').trim()
    if (!text) return null
    return cache.get('address:' + normalizeAddressKey(text),async () => {
      for (const query of new Set([text,simplifyAddress(text)])) {
        const [first] = await candidates(query)
        if (first) return first.point
      }
      return null
    })
  }
  async function reverseGeocode(lat,lng) {
    if (!validCoord({lat,lng})) throw RangeError('Invalid coordinates')
    return cache.get('reverse:' + lat.toFixed(5) + ',' + lng.toFixed(5),async () => {
      const coords = new maps.LatLng(lat,lng)
      const orders = [service.OrderType.ROAD_ADDR,service.OrderType.ADDR].join(',')
      const response = await call('reverseGeocode',{coords,orders})
      const result = buildReverseResult(response?.results ?? [])
      if (!validReverseResult(result)) throw Error('ADDRESS_NOT_FOUND')
      return result
    })
  }
  return {searchAddresses,geocodeAddress,reverseGeocode,clear:cache.clear}
}
