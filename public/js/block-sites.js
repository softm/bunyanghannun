// Match the named development and its complete block, never the bare block number.
const records = [
  [/시흥거모.*대방엘리움/, /S2BL/, "경기도 시흥시 거모동 1175","https://elium-gm.com/overview/overview"],
  [/회천중앙역파라곤/, /A10-1BL/, "경기도 양주시 회정동 785","https://www.naeil.com/news/read/564484"],
  [/검단.*중흥S-?클래스/, /AB20-2BL/, "인천광역시 서구 불로동 산151-4","https://cdn.zippoom.com/"],
  [/용인반도체클러스터라온프라이빗파크원/, /원삼면.*D2BL/, "경기도 용인시 처인구 원삼면 독성리 1034","https://www.yongin-raon.com/"],
  [/경북도청푸르지오퍼스티온/, /호명읍.*B10BL/, "경상북도 예천군 호명읍 산합리 972-7","https://www.prugio.com/hb/2026/firstion/"],
  [/제일풍경채검단Ⅳ/, /AA22BL/, "인천광역시 서구 불로동 203","https://tlmoneyyoutube.com/wp-content/uploads/2023/11/%EB%AA%A8%EC%A7%91%EA%B3%B5%EA%B3%A0.pdf#page=61"],
  [/해링턴스퀘어과천/, /일반상업5BL/, "경기도 과천시 갈현동 37-9","https://www.i-harrington.kr/사업개요/"],
  [/E편한세상에코델타센터포인트/, /공동19BL/, "부산광역시 강서구 에코델타1로 42","https://dorojuso.kr/2644010300149650005000011",35.1454030,128.9144641],
  [/에코델타시티푸르지오센터파크/, /공동18BL/, "부산광역시 강서구 에코델타1로 66","https://dorojuso.kr/2644010300148310014000009",35.1476656,128.9147022],
  [/수원이목지구.*디에트르/, /A4BL/, "경기도 수원시 장안구 이목동 511-1","https://ddsnews.co.kr/business/"],
  [/제일풍경채첨단3지구/, /A6BL/, "광주광역시 북구 월출동 810-6","https://cantavil-thefirst.co.kr/complex/"],
  [/고촌센트럴자이/, /김포신곡6지구.*A3BL/, "경기도 김포시 고촌읍 수기로 137", "https://juso.app/b/isxp5jtgrqyqifr7",37.59192799,126.761858],
  [/동탄.*금강펜테리움7차/, /A57-2BL/, "경기도 화성시 신동 820","https://juso.app/b/itdfwjdgrkbf1ipu",37.17469472,127.14278206],
  [/수원이목지구.*디에트르/, /A3BL/, "경기도 수원시 장안구 이목동 910","https://daebang-detre.com/"],
  [/엘리프검단포레듀/, /AA32BL/, "인천광역시 서구 마전동 398-2","https://xn--c79an5jqrb8zf6rcfy4a5qw65b.ild.kr/"],
  [/시티오씨엘9단지/, /공동3BL/, "인천광역시 미추홀구 학익동 587-427","https://cityociel9.hitbunyang.com/"],
  [/엘리프한신더휴수원/, /C3BL/, "경기도 수원시 권선구 금곡동 866","https://xn--jk1bu0nmzb04e82hd0c.com/"],
  [/엘리프한신더휴수원/, /D3BL/, "경기도 수원시 권선구 당수동 728-13","https://xn--jk1bu0nmzb04e82hd0c.com/"],
  [/신도림역동문디이스트/, /구로구33,33-5/, "서울특별시 구로구 구로동 33","https://eparajoo.com/"],
  [/시흥거모.*대방엘리움/, /B2BL/, "경기도 시흥시 거모동 1196-1","https://elium-gm.com/"],
  [/엘리프성성호수공원/, /업성2구역1BL/, "충청남도 천안시 서북구 업성동 369-12","https://dckr.co.kr/"],
  [/검암역푸르지오프라베뉴/, /B1BL/, "인천광역시 서구 검암동 460-19","https://www.prugio.com/"],
  [/과천디에트르퍼스티지/, /S2BL/, "경기도 과천시 문원동 874-1","https://db-detre.co.kr/"],
  [/검단센트레빌에듀시티/, /AB8BL/, "인천광역시 서구 당하동 693","https://fu-tech.kr/"],
  [/동일하이빌파크밸리/, /원삼면.*D1-1BL/, "경기도 용인시 처인구 원삼면 고당리 36-2","https://rinkon.co.kr/"],
  [/도안푸르지오디아델29BL/, /용계동70대/, "대전광역시 유성구 용계동 70","공급 공고"],
];

const normalize = text => (text || "").toUpperCase().replace(/\s/g,"")
  .replace(/블록|블럭/g,"BL").replace(/([A-Z])-(?=\d)/g,"$1");

// Published complex locations, not cadastral boundaries. Repeated rounds share one pin.
// Require the complete supply address, including the district and block, and the project name.
const projects = [
  ["힐스테이트 고덕엘리스트 A31BL", "경기도 평택시 고덕동 고덕면 일원(평택고덕국제화계획지구 A31BL)", 37.0520950, 127.0238790, "https://pre.land.naver.com/complexes/6028473/9047975"],
  ["힐스테이트 고덕엘리스트 A34BL", "경기도 평택시 고덕동 고덕면 일원(평택고덕구제화계획지구 34BL)", 37.0505510, 127.0324160, "https://pre.land.naver.com/complexes/6028474/9047976"],
  ["힐스테이트 고덕엘리스트 A35BL", "경기도 평택시 고덕동 고덕면 일원(평택고덕국제화계획지구  A35BL)", 37.0484800, 127.0322470, "https://pre.land.naver.com/complexes/6028475/9047977"],
  ["평택 고덕 우미 린 더 프리미어", "경기도 평택시 고덕 국제화계획지구 내 Abc-33블록", 37.0511249, 127.0290426, "https://aptgin.com/home/popup/pp_danji/apt/am333951em16936"],
  ["용인반도체클러스터 동일하이빌 파크밸리 2단지", "경기도 용인시 처인구 원삼면 용인 반도체 클러스터 일반산업단지 D1-2BL", 37.1619026, 127.3133862, "https://aptgin.com/home/popup/pp_danji/apt/am334062em17010"],
  ["사천선인지구 S4블록", "경상남도 사천시 사천선인 공공주택지구 S-4BL", 35.0744251, 128.0982417, "https://aptgin.com/home/popup/pp_danji/apt/am334061em16999"],
  ["판교TH212", "경기도 성남시 분당구 판교대장지구 B2, B3BL", 37.3725692, 127.0662945, "https://aptgin.com/home/popup/pp_danji/apt/am310418em15289"],
  ["고창 데시앙 2블록", "전북특별자치도 고창군 덕산지구 도시개발구역 내 공동주택 BL2", 35.4261205, 126.6973111, "https://aptgin.com/home/popup/pp_danji/apt/am334051em16996"],
  ["고창 데시앙 3블록", "전북특별자치도 고창군 덕산지구 도시개발구역 내 공동주택 BL3", 35.4246392, 126.6963524, "https://aptgin.com/home/popup/pp_danji/apt/am334050em16985"],
  ["왕숙 한신더휴 센텀", "경기도 남양주시 진건읍 진관리 일원 남양주 왕숙 공공주택지구 A-17BL", 37.6581846, 127.1666124, "https://aptgin.com/home/popup/pp_danji/apt/am334046em16975"],
  ["광명 시티프라디움 에듀하임", "경기도 광명시 소하동 광명 구름산지구 도시개발사업지구 A6BL", 37.4400709, 126.8806520, "https://aptgin.com/home/popup/pp_danji/apt/am333592em16878"],
  ["부천대장 하우스토리 디센트", "경기도 부천시 오정구 대장동, 오정동, 원종동, 삼정동 일원 부천대장 공공주택지구 내 A2블록", 37.5400954, 126.7743359, "https://aptgin.com/home/popup/pp_danji/apt/am334012em16960"],
  ["고덕신도시 아테라 A-63블록", "경기도 평택시 고덕동, 고덕면 일원(평택고덕국제화계획지구 내 A-63BL)", 37.0537822, 127.0186124, "https://aptgin.com/home/popup/pp_danji/apt/am332739em16624"],
  ["구리갈매역세권 B-1블록 신안인스빌 디센트", "경기도 구리시 구리갈매역세권 B-1블록", 37.6406052, 127.1172953, "https://aptgin.com/home/popup/pp_danji/apt/am333949em16935"],
  ["엘리프 시흥 더프라임", "경기도 시흥시 거모동 시흥거모지구 B-5블록", 37.3424702, 126.7779197, "https://aptgin.com/home/popup/pp_danji/apt/am333952em16933"],
  ["밀양 수자인 더퍼스트 2단지", "경상남도 밀양시 부북지구 S-2BL", 35.4785954, 128.7326823, "https://aptgin.com/home/popup/pp_danji/apt/am333134em16744"],
  ["태화강 에피트", "울산광역시 울주군 범서읍 굴화리 일원 공공주택지구 내 S1블럭", 35.5589039, 129.2588618, "https://aptgin.com/home/popup/pp_danji/apt/am330328em16005"],
  ["힐스테이트 고덕엘리스트 A12BL", "경기도 평택시 고덕동 고덕면 일원(평택고덕국제화계획지구 A12BL)", 37.0618726, 127.0414949, "https://aptgin.com/home/popup/pp_danji/apt/am333557em16866"],
  ["힐스테이트 고덕엘리스트 A65BL", "경기도 평택시 고덕동 고덕면 일원(평택고덕국제화계획지구 A65BL)", 37.0534260, 127.0220539, "https://aptgin.com/home/popup/pp_danji/apt/am333556em16867"],
  ["남양주 진접 서한이다음", "경기도 남양주시 진접2 공공주택지구 S1BL", 37.7091128, 127.1798762, "https://aptgin.com/home/popup/pp_danji/apt/am333270em16779"],
  ["부천아테라자이", "경기도 부천시 소사구 괴안동 부천괴안 공공주택지구 B2블록", 37.4796298, 126.8167174, "https://aptgin.com/home/popup/pp_danji/apt/am328793em15708"],
];
const bySupplyAddress = new Map(projects.map(([name,address,lat,lng,sourceUrl])=>[
  normalize(address), {name, address, lat, lng, sourceUrl, representative:true}
]));

const verified = {
  "인천계양:A17": {"address":"인천광역시 계양구 박촌동 인천계양 테크노밸리 공공주택지구 내 A17블록","lat":37.5446097,"lng":126.7551827,"sourceUrl":"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=39&ccrCnntSysDsCd=02&mi=1027&panId=0000061179&srchUppAisTpCd=39&uppAisTpCd=39"},
  "양주회천:A26": {"address":"경기도 양주시 덕정동 일원 양주신도시 택지개발지구 내 A-26블록","lat":37.8446256,"lng":127.0578092,"sourceUrl":"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=05&ccrCnntSysDsCd=02&mi=1027&panId=0000061168&srchUppAisTpCd=05&uppAisTpCd=05"},
  "시흥하중:A4": {"address":"경기도 시흥시 하중동 시흥하중 A-4BL","lat":37.3973598,"lng":126.7998648,"sourceUrl":"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=39&ccrCnntSysDsCd=02&mi=1027&panId=0000061175&uppAisTpCd=39"},
  "인천계양:A6": {"address":"인천광역시 계양구 박촌동 인천계양 테크노밸리 공공주택지구내 A6블록","lat":37.5526307,"lng":126.7560361,"sourceUrl":"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=05&ccrCnntSysDsCd=02&mi=1027&panId=0000061167&uppAisTpCd=05"},
  "남양주진접2:A4": {"address":"경기도 남양주시 진접읍 연평리 , 내각리 등 일원 남양주진접2 공공주택지구 내 A-4블록","lat":37.7014518,"lng":127.1722104,"sourceUrl":"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=39&ccrCnntSysDsCd=02&mi=1027&panId=0000061153&uppAisTpCd=39"},
  "의정부우정:A2": {"address":"경기도 의정부시 녹양동 일원 의정부우정 공공주택지구 내 A-2블록","lat":37.7619469,"lng":127.0316507,"sourceUrl":"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=05&ccrCnntSysDsCd=02&mi=1027&panId=0000061159&uppAisTpCd=05"},
  "익산평화": {"address":"전북특별자치도 익산시 평화동 395","lat":35.9354604,"lng":126.9484722,"sourceUrl":"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=08&ccrCnntSysDsCd=02&mi=1026&panId=0000060549&uppAisTpCd=06"},
  "대전대동2:1": {"address":"대전광역시 동구 대동 33번지 일원(대전대동2 주거환경개선사업지구 1블록 공공분양)","lat":36.3283333,"lng":127.4462402,"sourceUrl":"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=05&ccrCnntSysDsCd=02&mi=1027&panId=0000060998&uppAisTpCd=05"},
  "시흥거모:S1": {"address":"경기도 시흥시 거모동 시흥거모 S-1BL","lat":37.3506485,"lng":126.7827797,"sourceUrl":"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?aisTpCd=05&ccrCnntSysDsCd=02&mi=1027&panId=0000061186&uppAisTpCd=05"},
};

export function blockKey(notice) {
  const text = normalize(notice.title)+" "+normalize(notice.address);
  if (text.includes("익산평화공공분양주택"))return "익산평화";
  if (text.includes("대전대동21BL"))return "대전대동2:1";
  if (text.includes("남양주진접2A4BL"))return "남양주진접2:A4";
  const district = text.match(/수원당수|시흥거모|병점복합타운|남양주왕숙(?!2)|시흥하중|인천계양|남양주진접2|의정부우정|양주회천|부천대장|인천검암역세권|밀양부북|사천선인|구리갈매역세권|평택고덕/);
  const blocks = new Set([...text.matchAll(/(?:^|[^A-Z0-9-])(주복\d+|[A-Z]{1,3}\d+(?:-\d+)?)BL/g)].map(m=>m[1]));
  if (!district || blocks.size!==1 || /[A-Z]\d+[,·]/.test(text)) return "";
  return district[0]+":"+[...blocks][0];
}

export function resolveBlocks(notices) {
  const known = new Map();
  for(const n of notices) {
    if(n.address?.includes("address_")) n.address="";
    for(const site of n.sites || []) {
      if(!site.address || site.address.includes("address_"))site.address=n.address || n.title;
    }
    const key=blockKey(n);
    if(!key || n.source!=="lh" || n.sites?.length!==1) continue;
    const site=n.sites[0], prior=known.get(key);
    if(prior===null || prior && (prior.lat!==site.lat || prior.lng!==site.lng)) known.set(key,null);
    else known.set(key,{...site,sourceUrl:n.officialUrl});
  }
  for(const n of notices) {
    if(n.sites?.length) continue;
    const project=bySupplyAddress.get(normalize(n.address));
    if(n.source==="applyhome" && project && normalize(n.title).startsWith(normalize(project.name))) {
      n.sites=[{...project}];
      continue;
    }
    if(n.source==="lh" && /[?&]panId=2015122300021006(?:&|$)/.test(n.officialUrl) && n.title.includes("중동 경남아너스빌")) {
      n.sites=[{address:"부산광역시 해운대구 해운대로 732",lat:35.16604694,lng:129.16952566,sourceUrl:"https://dorojuso.kr/2635010600112780000000003"}];
      continue;
    }
    const key=blockKey(n);
    const site=known.has(key) ? known.get(key) : verified[key];
    if(site) {
      n.sites=[{...site}];
      continue;
    }
    const addressKey=normalize(n.address);
    const record=records.find(([name,block])=>{
      if(!name.test(normalize(n.title)))return false;
      const match=block.exec(addressKey);
      return match && !(match.index && /^[A-Z]/.test(match[0]) && /[A-Z-]/.test(addressKey[match.index-1]));
    });
    if(!record)continue;
    const [,,address,sourceUrl,lat,lng]=record;
    if(lat && lng)n.sites=[{address,sourceUrl,lat,lng}];
    else {
      n.siteQuery=address;
      n.siteSource=sourceUrl==="공급 공고" ? n.officialUrl : sourceUrl;
    }
  }
}
