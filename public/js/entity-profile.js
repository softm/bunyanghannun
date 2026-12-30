import {getNoticePhase,formatKoreanDate,formatPrice} from './domain.js'
import {priceLabel,formatPriceRange} from './notice-price.js'

export function connect({mountEntityWorkspace,metric,badge,group,row,action,link},
  {common,els,state,formatAreaRange,formatDateRange,formatMoveIn,toggleSaved,toggleCompare,shareDiscovery,downloadCalendar}){
  const dialog=common.ui.root.querySelector('.hn-detail')
  function describe(n,full){
    const phase=getNoticePhase(n),area=formatAreaRange(n)
    const price=formatPriceRange(n).replace('~','\n~ '),basis=priceLabel(n)
    const summary={title:n.title,address:n.address,subtitle:[n.region,n.district,n.type].filter(Boolean).join(' · ')||n.address,
      category:n.sourceName||n.provider||'분양 공고',selected:dialog.open&&els.detailDialog.dataset.noticeId===n.id,
      favorite:state.saved.has(n.id),compared:state.compared?.includes(n.id),
      metrics:[metric('price',basis,price),metric('area','전용면적',area),metric('units','공급 세대',n.totalUnits>0?Number(n.totalUnits).toLocaleString('ko-KR')+'세대':null)],
      badges:[badge(n.supersededBy&&'이전 공고','warning'),badge(/정정|변경공고/.test(n.title)&&'정정','warning'),
        badge(n.demo&&'예시','warning'),badge(phase.label,phase.id==='open'?'positive':'normal'),badge(n.sourceName||n.provider),badge(n.type)]}
    if(!full)return summary
    const models=(n.models||[]).flatMap(m=>{
      const amount=n.priceBasis==='lh-average'?m.averagePriceTenThousand:m.priceTenThousand
      const values=[m.exclusiveArea>0&&'전용 '+m.exclusiveArea+'㎡',!n.priceUnitIssue&&amount>0&&formatPrice(amount)]
      return values.some(Boolean)?[row(m.housingType||'주택형',values.filter(Boolean).join(' · '))]:[]
    })
    const dates=[['특별공급',n.specialStart,n.specialEnd],['청약 접수',n.applyStart,n.applyEnd],
      ['당첨자 발표',n.winnerDate],['계약',n.contractStart,n.contractEnd]].filter(([,a,b])=>a||b)
      .map(([label,a,b])=>row(label,a&&b?formatDateRange(a,b):formatKoreanDate(a||b)))
    if(n.moveIn)dates.push(row('입주 예정',formatMoveIn(n.moveIn)))
    return {...summary,sections:[
      group('home','홈','공급 개요',[row('시행 기관',n.provider),row('주택 유형',n.type),row('금액 기준',basis),row('문의',n.contact),
        row('공고일',n.publishedAt&&formatKoreanDate(n.publishedAt))],
        n.supersededBy?'정정 공고가 있습니다. 최신 공고의 조건과 일정을 확인하세요.':n.priceUnitIssue?'공고문 가격 단위를 확인하세요.':null),
      group('models','주택형','주택형별 면적과 금액',models),group('dates','일정','청약 일정',dates)
    ],actions:[action('공유','share',()=>shareDiscovery(n)),
      (n.applyStart||n.applyEnd)&&action('일정 저장','list',()=>downloadCalendar(n)),
      link('공고 원문','external',n.officialUrl,true)]}
  }
  return mountEntityWorkspace({list:els.noticeGrid,port:common.scroller,dialog,primary:'.notice-open',describe,
    change:(kind,n)=>kind==='favorite'?toggleSaved(n.id):toggleCompare(n.id),
    close:()=>common.ui.closeDetail(),more:'주변 실거래 · 전용면적 근거 · 공고 이력'})
}
