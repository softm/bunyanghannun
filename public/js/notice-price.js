import {formatPrice} from './domain.js';

function range(notice) {
  const amount = raw => Number.isFinite(Number(raw)) && Number(raw)>0 ? Number(raw) : null;
  const pairs=[
    ['average',notice.minAveragePriceTenThousand,notice.maxAveragePriceTenThousand],
    ['document',notice.minDocumentPriceTenThousand,notice.maxDocumentPriceTenThousand],
    ['model',notice.minPriceTenThousand,notice.maxPriceTenThousand]
  ];
  for (const [basis,low,high] of pairs) {
    if(notice.priceUnitIssue && basis!=='document')continue;
    const min=amount(low),max=amount(high);
    if(min || max)return {basis,min,max};
  }
  return {};
}

export function priceLabel(notice) {
  const {basis}=range(notice);
  if(basis==='average')return "LH 평균분양가격";
  if(basis==='document')return ({ "lh-unit-sale":"LH 세대별 매각가격", "lh-listed-floor":"LH 공고문 공급가격","sh-building":"SH 건물 분양가격" })[notice.documentPriceBasis]||"공고문 공급가격";
  if(notice.source==="sh" && /토지임대부/.test(notice.title))return "SH 건물 분양가격";
  return !basis&&notice.source==="lh"?"LH 평균분양가격":"분양가 (주택형별 최고액)";
}

export function formatPriceRange(notice) {
  const {basis,min,max}=range(notice);
  if(!basis&&notice.priceUnitIssue)return "가격 단위 확인 필요";
  if(!min||!max||min===max)return formatPrice(min||max);
  if(min>max)return "분양가 원문 확인";
  return formatPrice(min)+"~"+formatPrice(max);
}
