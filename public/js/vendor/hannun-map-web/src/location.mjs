const messages = {
    denied: ['현재 위치 접근이 차단되어 있습니다', '사이트와 사용 중인 브라우저의 위치 권한을 허용해 주세요.'],
    unavailable: ['현재 위치 신호를 확인하지 못했습니다', '휴대폰의 위치 기능과 Wi-Fi 또는 모바일 데이터를 켠 뒤 다시 시도해 주세요.'],
    timeout: ['현재 위치 확인이 지연되고 있습니다', '신호가 잘 잡히는 곳에서 다시 시도하거나 지역·주소를 입력해 주세요.'],
    insecure: ['보안 연결에서 현재 위치를 사용할 수 있습니다', 'HTTPS로 접속하거나 지역·주소를 입력해 주세요.'],
    policy: ['이 화면에서는 위치 접근이 제한되어 있습니다', 'Chrome 또는 Safari에서 사이트를 직접 열거나 지역·주소를 입력해 주세요.'],
    unsupported: ['이 브라우저에서는 현재 위치를 사용할 수 없습니다', 'Chrome 또는 Safari에서 다시 열거나 지역·주소를 입력해 주세요.']
};
const reasonFor = error => error?.reason || ({ 1: 'denied', 2: 'unavailable', 3: 'timeout' }[error?.code]) || 'unavailable';
export function locationInfo(error) {
    const reason = reasonFor(error), [title, message] = messages[reason] || messages.unavailable;
    return { reason, title, message };
}
function failure(reason) {
    const detail = locationInfo({ reason }), error = new Error(`${detail.title}. ${detail.message}`);
    error.reason = reason; return error;
}
async function requestPosition(env = globalThis, { isCurrent = () => true, quick = false } = {}) {
    if (env.isSecureContext === false) return Promise.reject(failure('insecure'));
    const policy = env.document?.permissionsPolicy || env.document?.featurePolicy;
    if (policy?.allowsFeature && !policy.allowsFeature('geolocation')) return Promise.reject(failure('policy'));
    if (!env.navigator?.geolocation) return Promise.reject(failure('unsupported'));
    /** SOFTM-LOCATION-WEBVIEW START 날짜:20261206 : WebView의 불완전한 권한 조회값과 실제 위치 사용 가능 여부를 분리 */
    let permissionState = '';
    if (quick) {
        try { permissionState = (await env.navigator.permissions?.query({ name: 'geolocation' }))?.state || ''; } catch {}
        if (permissionState === 'denied') throw failure('denied');
    }
    const attempt = (enableHighAccuracy, timeout, maximumAge) => new Promise((resolve, reject) => {
        try {
            env.navigator.geolocation.getCurrentPosition(position => {
                const point = { lat: position.coords.latitude, lng: position.coords.longitude };
                if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng) || Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) reject(failure('unavailable'));
                else resolve(point);
            }, error => reject(failure(reasonFor(error))), { enableHighAccuracy, timeout, maximumAge });
        } catch (error) { reject(failure(error.name === 'SecurityError' ? 'denied' : 'unavailable')); }
    });
    const firstTimeout = 5000;
    return attempt(false, firstTimeout, quick ? 300000 : 60000).catch(error => {
        if (!isCurrent() || !['timeout', 'unavailable'].includes(error.reason)) throw error;
        // 첫 화면에서도 위치 공급자가 막 깨어나는 삼성 WebView를 위해 한 번만 정밀 재시도합니다.
        // 수동 조회보다 짧게 제한해 초기 화면이 오래 멈추지 않게 합니다.
        return attempt(true, quick ? 7000 : 10000, 0);
    });
    /** SOFTM-LOCATION-WEBVIEW END */
}

// A permission hint in quick mode must not suppress an explicit manual request.
export function createLocation(env = globalThis) {
  const pending = new Map()
  return {
    async permission() {
      try { return (await env.navigator.permissions.query({name:'geolocation'})).state }
      catch { return 'unknown' }
    },
    request({quick = false, isCurrent = () => true, signal} = {}) {
      if (signal?.aborted || !isCurrent()) return Promise.reject(new DOMException('Cancelled','AbortError'))
      let group = pending.get(quick)
      if (!group) {
        const callers = new Set()
        const task = Promise.resolve().then(() => {
          const active = () => [...callers].some(fn => fn())
          if (!active()) throw new DOMException('Cancelled','AbortError')
          return requestPosition(env, {quick, isCurrent:active})
        }).finally(() => pending.delete(quick))
        group = {callers, task}
        pending.set(quick, group)
      }
      const current = () => !signal?.aborted && isCurrent()
      group.callers.add(current)
      return new Promise((resolve,reject) => {
        const cancel = () => reject(new DOMException('Cancelled','AbortError'))
        signal?.addEventListener('abort',cancel,{once:true})
        group.task.then(value => current() ? resolve(value) : cancel(),
          error => current() ? reject(error) : cancel()).catch(reject).finally(() => {
          signal?.removeEventListener('abort',cancel)
          group.callers.delete(current)
        })
      })
    }
  }
}

// The caller knows whether this request came from a user gesture.
// A failed automatic lookup must leave the restored map unobstructed.
export function locationFeedback(error, {manual = false} = {}) {
  if (!manual || !error || error.name === 'AbortError') return 'silent'
  return ['denied', 'policy'].includes(locationInfo(error).reason) ? 'settings' : 'toast'
}
