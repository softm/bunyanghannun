import test from 'node:test';
import assert from 'node:assert/strict';
import {formatPriceRange,priceLabel} from '../public/js/notice-price.js';

test('LH 평균가격 한쪽 누락 시 다른 가격 기준과 연결하지 않는다',()=>{
  const n={source:'lh',minAveragePriceTenThousand:40000,maxPriceTenThousand:68000};
  assert.equal(priceLabel(n),'LH 평균분양가격');
  assert.equal(formatPriceRange(n),'4억원');
  assert.equal(formatPriceRange({...n,maxAveragePriceTenThousand:51000}),'4억원~5억 1,000만원');
});
test('문서 상한 단독과 단위 의심, 역전된 경계를 구별한다',()=>{
  const n={documentPriceBasis:'sh-building',maxDocumentPriceTenThousand:58000,minPriceTenThousand:27000};
  assert.equal(priceLabel(n),'SH 건물 분양가격');
  assert.equal(formatPriceRange(n),'5억 8,000만원');
  assert.equal(formatPriceRange({...n,priceUnitIssue:true}),'5억 8,000만원');
  assert.equal(formatPriceRange({priceUnitIssue:true,minPriceTenThousand:50}),'가격 단위 확인 필요');
  assert.equal(formatPriceRange({minPriceTenThousand:70000,maxPriceTenThousand:65000}),'분양가 원문 확인');
});
