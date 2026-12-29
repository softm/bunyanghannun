export function districtName(address){
  const words=String(address??'').normalize('NFKC').trim().split(/\s+/)
  const i=words.findIndex((w,i)=>i<2&&w!=='대구'&&/^[가-힣]+[시군구]$/.test(w)&&!/(광역시|특별시|자치시)$/.test(w))
  if(i<0)return ''
  return words[i].endsWith('시')&&/^[가-힣]+구$/.test(words[i+1])?words[i]+' '+words[i+1]:words[i]
}

// A public query rectangle is independent of the receiver's screen dimensions.
export function readSearchArea(value) {
  if(typeof value!=='string'||value.length>100)return null;
  const parts=value.split(',');
  if(parts.length!==4||parts.some(x=>!/^\d{1,3}(?:\.\d+)?$/.test(x)))return null;
  const [south,west,north,east]=parts.map(Number);
  if(south<0||south>=north||north>90||west<0||west>=east||east>180)return null;
  return {south,west,north,east};
}
export function writeSearchArea(params,area) {
  const value=['south','west','north','east'].map(k=>area?.[k]).join(',');
  if(readSearchArea(value))params.set('area',value);
  else params.delete('area');
}

export function mountDiscoveryRail(ui,{region,district,sort,input,reset,share,total,submit,openPlace,openFilters,filterCount,applySearch}) {
  const root=ui.root,doc=root.ownerDocument,win=doc.defaultView;
  const dialog=doc.querySelector('dialog.service-filters');
  const sidebar=root.querySelector('.hn-sidebar-controls'),form=root.querySelector('.hn-search');
  const tools=root.querySelector('.hn-tools'),count=tools?.querySelector('.hn-count');
  if(!dialog||!sidebar||!form||!count||!region||!input||!sort)return;
  const scope=new win.AbortController(),options={signal:scope.signal};
  const element=(tag,cls,label)=>{
    const n=doc.createElement(tag);n.className=cls;
    if(label)n.setAttribute('aria-label',label);
    return n;
  };
  const row=element('div','hn-discovery-region');
  const query=element('input','hn-discovery-query','검색어');
  query.type='search';query.placeholder=input.placeholder||'이름 또는 주소 검색';
  const separate=typeof openFilters==='function';
  const mirrors=[];
  const staged=new Map();
  const mirror=(source,label)=>{
    const select=element('select','hn-discovery-select',label);
    select.addEventListener('change',()=>{
      if(applySearch&&source!==sort&&dialog.open){
        dirty=true;
        staged.set(source,select.value);
        if(source===region&&district)staged.set(district,district.options[0]?.value??'');
        sync();updateSubmit();
        return;
      }
      source.value=select.value;source.dispatchEvent(new win.Event('change',{bubbles:true}));
    },options);
    let previous;
    mirrors.push(()=>{
      const html=source.innerHTML;
      if(previous!==html){select.replaceChildren(...Array.from(source.options,o=>o.cloneNode(true)));previous=html}
      select.value=staged.get(source)??source.value;
      select.disabled=source.disabled||(source===district&&staged.has(region)&&staged.get(region)!==region.value);
    });
    return select;
  };
  const originals=[];
  for(const [source,label] of [[region,'시도·검색 범위'],[district,'시군구']]){
    if(!source)continue;
    row.append(mirror(source,label));
    const field=source.closest('label')||source;
    field.classList.add('hn-rail-original');originals.push(field);
  }
  const shareButton=element('button','hn-discovery-share','현재 지도 공유');
  shareButton.type='button';shareButton.textContent='링크 공유';
  shareButton.addEventListener('click',share,options);
  const sortSelect=mirror(sort,'결과 정렬');
  const sortField=sort.closest('label')||sort;
  sortField.classList.add('hn-rail-original');originals.push(sortField);
  const totalLabel=element('span','hn-discovery-total');
  totalLabel.setAttribute('aria-live','polite');
  count.after(totalLabel,shareButton,sortSelect);
  const chips=doc.querySelector('.service-controls .hn-active-filters, #activeConditions')||root.querySelector('.hn-active-filters');
  const mapFilter=root.querySelector('.hn-filterrow [data-action=filter]');
  const mapSearch=root.querySelector('.hn-filterrow [data-action=search]');
  const quick=root.querySelector('.hn-care-shortcuts');
  const mapSort=[...root.querySelectorAll('.hn-filterrow .hn-mobile-filter')].find(b=>b.getAttribute('aria-label')==='정렬');
  const order=element('dialog','hn-discovery-order','결과 정렬');
  if(mapSort){
    doc.body.append(order);
    mapSort.addEventListener('click',event=>{
      if(!media.matches)return;
      event.preventDefault();event.stopImmediatePropagation();
      const heading=element('strong','');heading.textContent='결과 정렬';
      const close=element('button','');close.type='button';close.textContent='닫기';close.onclick=()=>order.close();
      order.replaceChildren(heading,...Array.from(sort.options,o=>{
        const b=element('button','');b.type='button';b.textContent=o.textContent;
        b.setAttribute('aria-pressed',String(o.selected));b.disabled=o.disabled||sort.disabled;
        b.onclick=()=>{order.close();sort.value=o.value;sort.dispatchEvent(new win.Event('change',{bubbles:true}))};
        return b;
      }),close);
      order.showModal();
    },{...options,capture:true});
  }
  const shortcuts=[...quick?.querySelectorAll('button')||[]];
  const quickSort=shortcuts.find(b=>b.textContent.trim()==='정렬'||b.getAttribute('aria-label')?.startsWith('정렬 '));
  if(quickSort){quickSort.classList.add('hn-rail-original');originals.push(quickSort)}
  const dockFilter=[...root.querySelectorAll('.service-bar button')].find(b=>b.textContent.trim()==='필터');
  const triggers=[mapFilter,shortcuts[0],...(separate?[dockFilter]:[])].filter(Boolean);
  if(separate){
    root.classList.add('hn-separate-filter');
    dialog.classList.add('hn-search-only');
    dialog.setAttribute('aria-label','검색·지역');
    const secondary=[...root.querySelectorAll('.hn-filterrow .hn-mobile-filter'),...shortcuts.slice(1)];
    for(const button of secondary){
      const label=button.getAttribute('aria-label')||button.textContent.trim();
      if(!/^(지역|정렬)( |$)/.test(label)&&!button.classList.contains('hn-rail-original'))button.dataset.hnSecondaryFilter='true';
    }
    root.addEventListener('click',event=>{
      const b=event.target.closest('button');
      if(!b)return;
      if(triggers.includes(b)||b.matches('.hn-bottomnav button[aria-label="필터"],[data-hn-secondary-filter]')){
        event.preventDefault();event.stopImmediatePropagation();
        openFilters(b);
      }
    },{...options,capture:true});
  }
  const badges=triggers.map(button=>{
    const badge=element('span','hn-filter-count');button.prepend(badge);return badge;
  });
  const initialText=dialog.querySelector(':scope > button:last-child').textContent;
  const done=dialog.querySelector(':scope > button:last-child');
  const clear=element('button','hn-discovery-reset','검색 조건 초기화');
  clear.type='button';clear.textContent='초기화';
  clear.addEventListener('click',()=>{
    if(dialog.open&&applySearch){
      query.value='';dirty=true;
      for(const field of [region,district].filter(Boolean))staged.set(field,field.options[0]?.value??'');
      sync();updateSubmit();return;
    }
    dirty=false;query.value='';input.value='';reset()},options);
  row.append(clear);
  const media=win.matchMedia('(max-width:1000px)');
  const address=element('button','hn-discovery-place','주소·음성 검색');
  address.type='button';address.textContent='주소·음성';
  address.addEventListener('click',()=>openPlace?.(query.value),options);
  // Keep native option and input listeners. Only search and region share focus.
  if(mapSearch&&mapFilter){
    mapSearch.setAttribute('aria-haspopup','dialog');
    mapSearch.addEventListener('click',event=>{
      if(!media.matches||root.dataset.mode!=='map')return;
      event.preventDefault();event.stopImmediatePropagation();
      if(separate){dialog.showModal();dialog.scrollTop=0;}
      else mapFilter.click();
      if(dialog.open){layout();query.focus({preventScroll:true})}
    },{...options,capture:true});
  }
  for(const b of [...root.querySelectorAll('.hn-filterrow .hn-mobile-filter'),...shortcuts]){
    const label=b.getAttribute('aria-label')||b.textContent.trim();
    if(label!=='지역'&&!label.startsWith('지역 '))continue;
    b.addEventListener('click',event=>{
      if(!media.matches)return;
      if(separate){event.preventDefault();event.stopImmediatePropagation();dialog.showModal();dialog.scrollTop=0}
      if(dialog.open){layout();row.querySelector('select')?.focus({preventScroll:true})}
    },{...options,capture:separate});
  }
  function updateSubmit(){
    const label=dirty?'조회':done.textContent.replace(/결과 보기$/, '조회');
    if(done.textContent!==label)done.textContent=label;
  }
  const submitObserver=new win.MutationObserver(updateSubmit);
  submitObserver.observe(done,{childList:true});
  function sync(){
    for(const update of mirrors)update();
    const amount=node=>Number(node?.textContent.match(/[0-9][0-9,]*/)?.[0].replaceAll(',',''));
    const all=amount(total),shown=amount(count);
    totalLabel.hidden=!(all>shown);
    totalLabel.textContent=all>shown?'전체 '+all.toLocaleString('ko-KR')+'건':'';
    for(const badge of badges){
      const n=filterCount?.()??(chips?.querySelectorAll('button:not(.hn-reset-filters)').length||0);
      badge.hidden=!n;badge.textContent=n?String(n):'';
      badge.parentNode.setAttribute('aria-label',n?'필터, 적용 조건 '+n+'개':'필터');
    }
    if(doc.activeElement!==query&&!dirty)query.value=input.value;
  }
  let dirty=false;
  function layout(){
    if(dialog.open||media.matches){
      if(row.parentNode!==dialog)dialog.querySelector(':scope > strong').after(row,query,...(openPlace?[address]:[]));
    }else{
      if(row.parentNode!==sidebar)sidebar.prepend(row);
      query.remove();address.remove();
    }
    if(!dialog.open){staged.clear();dirty=false;query.value=input.value}
    sync();updateSubmit();
  }
  function apply(){
    if(dirty&&applySearch){
      const choice={query:query.value,region:staged.get(region)??region.value,district:staged.get(district)??district?.value};
      staged.clear();dirty=false;applySearch(choice);return;
    }
    if(dirty&&query.value!==input.value){input.value=query.value;submit()}
    dirty=false;
  }
  query.addEventListener('input',()=>{dirty=true;updateSubmit()},options);
  query.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();done.click()}},options);
  // Run before the service closes the dialog and restores input focus.
  done.addEventListener('click',apply,{...options,capture:true});
  done.textContent='조회';
  dialog.classList.add('hn-discovery-dialog');
  root.classList.add('hn-discovery-enabled','hn-unified-search');
  const observer=new win.MutationObserver(layout);
  observer.observe(dialog,{attributes:true,attributeFilter:['open']});
  for(const node of [region,district,sort,total,count,chips].filter(Boolean)){
    observer.observe(node,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['disabled']});
    node.addEventListener('change',sync,options);
  }
  media.addEventListener('change',layout,options);
  layout();
  return {sync,destroy(){
    scope.abort();observer.disconnect();submitObserver.disconnect();
    mapSearch?.removeAttribute('aria-haspopup');
    for(const field of originals)field.classList.remove('hn-rail-original');
    done.textContent=initialText;
    for(const button of triggers)button.setAttribute('aria-label','필터');
    for(const node of [order,row,query,address,shareButton,sortSelect,totalLabel,...badges])node.remove();
    if(separate){
      root.classList.remove('hn-separate-filter');
      dialog.classList.remove('hn-search-only');
      dialog.setAttribute('aria-label','검색 조건');
      for(const b of root.querySelectorAll('[data-hn-secondary-filter]'))delete b.dataset.hnSecondaryFilter;
    }
    dialog.classList.remove('hn-discovery-dialog');root.classList.remove('hn-discovery-enabled','hn-unified-search');
  }};
}

// The service supplies already loaded province records. Never synthesize districts.
export function districtFilter(field,initial=''){
  let current=initial,signature;
  const cache=new WeakMap();
  function name(row){
    if(!cache.has(row))cache.set(row,districtName(row.address));
    return cache.get(row);
  }
  return {
    get value(){return current},
    set(value){field.value=current=value},
    update(rows,ready){
      if(!ready)return;
      const values=[...new Set(rows.map(name).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
      const key=JSON.stringify(values);
      if(!values.includes(current))current='';
      if(key!==signature){
        const option=(label,value)=>{const o=field.ownerDocument.createElement('option');o.value=value;o.textContent=label;return o};
        field.replaceChildren(option('전체 시군구',''),...values.map(value=>option(value,value)));
        field.disabled=!values.length;
        signature=key;
      }
      field.value=current;
    },
    select(rows){return current?rows.filter(row=>name(row)===current):rows}
  };
}
