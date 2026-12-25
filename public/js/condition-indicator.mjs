// Adapter for existing map shells that own their menu and query model.
// Pass mapIcon from the pinned release. The host keeps its own click action.
export function bindConditionIndicator(button, mapIcon) {
  const doc = button.ownerDocument
  const media = doc.defaultView.matchMedia('(max-width:1000px)')
  const original = button.getAttribute('aria-label')
  const label = original || button.textContent.trim()
  const icon = mapIcon(doc, 'filter')
  icon.classList.add('hn-condition-indicator')
  button.append(icon)
  let applied = false
  const sync = () => {
    const show = media.matches && applied
    icon.style.display = show ? 'block' : 'none'
    if(show) button.setAttribute('aria-label', label + ', 조회 조건 적용 중')
    else if(original === null) button.removeAttribute('aria-label')
    else button.setAttribute('aria-label', original)
  }
  media.addEventListener('change',sync)
  sync()
  return {
    update({active, map=true, search=true, expanded=false}) {
      applied = !!active && map && search && !expanded
      sync()
    },
    destroy() {
      media.removeEventListener('change',sync)
      applied = false
      sync()
      icon.remove()
    }
  }
}
