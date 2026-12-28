const fixtureNotice={
  id:'T01',title:'시험 분양 공고',address:'경기도 안양시',type:'공동주택',region:'경기',
  publishedAt:'2026-01-01',applyStart:'2026-01-02',applyEnd:'2026-01-03',
  stale:true,supersededBy:'T02',officialAttachment:{status:'unknown'},units:[]
};
window.detailFixture={
  ready:()=>Boolean(state.envelope) && !document.querySelector("#bootSplash"),
  root:'#detailContent',scroller:()=>els.detailDialog.closest('.hn-content'),
  badge:'.detail-badges [data-hn-badge]',target:'#detailContent .address-map',
  expected:[['.detail-badges','이전 수집본'],['.detail-badges','후속 정정공고 있음'],
    ['.detail-caution','첨부 원문 자동 수집 미확인']],
  async open(){
    state.notices=[fixtureNotice];
    state.phase='all';
    renderFeed();
    await new Promise(resolve=>requestAnimationFrame(resolve));
    openDetail(fixtureNotice.id);
  },
  refresh(){state.notices[0]={...fixtureNotice,title:'정정 전 공고'};openDetail(fixtureNotice.id);}
};
