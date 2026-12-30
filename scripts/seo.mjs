import {buildEntityRoute} from './entity/route.mjs';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createSite,groupRegions,esc,link} from './seo-library.mjs';
const base='https://softm.github.io/bunyanghannun/';
const source='https://www.applyhome.co.kr/';
export async function buildSeo(out,snapshot){
  const site=createSite({out,base,name:'분양한눈',icon:'assets/icon-512.png',existing:['','privacy.html','delete-account.html','data-status.html'],
    footer:link(base+'data-status.html','자료 현황')+' · '+link(base+'guide/','분양 FAQ')+' · '+link(source,'청약홈')});
  const root=['region/','지역별 분양 공고'];
  const summary='지역별 분양 공고를 살펴보고 분양 일정과 단지 정보를 모집공고 원문에서 확인하세요. 마감된 공고도 포함됩니다.';
  const groups=groupRegions(snapshot.notices,r=>/^[가-힣]{2,12}$/.test(r.region)&&r.title?r.region:null).sort(([a],[b])=>a.localeCompare(b,'ko'));
  const route=key=>'region/'+key+'/';
  await site.page(...root,summary,site.list(groups.map(([key,list])=>[route(key),`${key} ${list.length}건`]))+link(base,'분양 지도 보기'));
  for(const [area,list] of groups){
    const map=base+'?'+new URLSearchParams({region:area,phase:'all'});
    const sample=list.sort((a,b)=>String(b.publishedAt||'').localeCompare(String(a.publishedAt||''))).slice(0,30).map(r=>{
      let url=map+'&q='+encodeURIComponent(r.title);
      try{
        const u=new URL(r.officialUrl);
        if(u.protocol==='https:'&&!u.username&&!u.password)url=u.href;
      }catch{ /* 원문 주소가 없으면 단지명으로 검색 */ }
      return {name:r.title,url,info:[r.district,r.type,r.publishedAt&&'공고일 '+r.publishedAt,r.sourceName].filter(Boolean).join(' · ')};
    });
    const desc=`${area} 분양 공고 ${list.length}건 중 공고일순 ${sample.length}건입니다. 마감 공고를 포함하며 신청 자격과 정정 일정은 원문에서 확인하세요.`;
    const body=`<p class="cta">${link(map,area+' 전체 공고 보기')}</p><ul>`+sample.map(r=>`<li>${link(r.url,r.name)}<br>${esc(r.info)}</li>`).join('')+'</ul>';
    await site.page(route(area),area+' 분양 공고',desc,body,[root],[{'@type':'ItemList',itemListElement:sample.map(({name,url},i)=>({'@type':'ListItem',position:i+1,name,url}))}]);
  }
  await site.faqPage({route:'guide/',title:'분양 공고 확인 FAQ',description:'모집공고와 접수 기간, 주택형별 공급 금액을 확인하는 방법입니다.',intro:site.list([root]),entries:[
    ['지역 목록에 나오면 지금 접수할 수 있나요?','마감된 공고도 있습니다. 지도에서 접수중 조건을 선택한 뒤 원문에서 특별공급과 일반공급의 신청 날짜를 각각 확인하세요.'],
    ['공고일과 접수일은 어떻게 다른가요?','공고일은 모집공고를 게시한 날입니다. 신청은 해당 공급 유형의 접수 기간과 마감 시간을 확인한 뒤 진행하세요.'],
    ['가격을 비교할 때 어떤 항목을 살펴보나요?','같은 전용면적이라도 주택형과 층에 따라 공급 금액이 다를 수 있습니다. 모집공고의 공급 금액표와 별도 선택 품목을 함께 확인하세요.']
  ]});
  console.log('SEO',await site.finish({summary,links:[['','분양 지도'],root,['guide/','분양 FAQ'],[source,'청약홈']],note:'정정 공고와 신청 가능 여부는 개별 공급기관에서 확인하세요.'}));
  // Pages generates these directories after the map build. Refresh the opt-in links too.
  if(existsSync(join(out,'index.html')))await buildEntityRoute(out,'#6846C3',base)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  await buildSeo('dist',JSON.parse(await readFile('dist/data/notices.json','utf8')));
}
