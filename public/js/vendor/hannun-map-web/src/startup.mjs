// Static first paint for hosts that load the map after their HTML.
const escapeText=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export function mapStartupHTML({title,icon,message='지도를 준비하고 있어요'}={}){
  if(typeof title!=='string'||!title.trim())throw new TypeError('A service title is required')
  if(typeof icon!=='string'||!/^\.\/[\w/-]+\.(svg|png|webp)$/.test(icon))throw new TypeError('Use a local icon')
  return `<div class="hn-startup" role="status" aria-live="polite">
    <img src="${icon}" width="72" height="72" alt="">
    <strong>${escapeText(title)}</strong><span>${escapeText(message)}</span>
    <div aria-hidden="true"></div>
  </div>`
}
