// Pin only presentation order while reading. Updated records and membership
// always come from the caller; a removed record is never reinserted.
export function createResultReturn({key=row=>row.id}={}) {
  let snapshot=null, revision=0;
  const reset=()=>{revision++;snapshot=null};
  function capture(rows,id,port,node) {
    if(snapshot || !port || !node || !port.contains(node))return false;
    const order=new Map(rows.map((r,i)=>[String(key(r)),i]));
    if(!order.has(String(id)))return false;
    revision++;
    snapshot={id:String(id),order,top:port.scrollTop,left:port.scrollLeft,
      offset:node.getBoundingClientRect().top-port.getBoundingClientRect().top};
    return true;
  }
  function order(rows) {
    if(!snapshot)return rows;
    const ranks=snapshot.order;
    const rank=r=>ranks.get(String(key(r)))??ranks.size;
    return rows.slice().sort((a,b)=>rank(a)-rank(b));
  }
  function restore(port,find) {
    if(!snapshot||!port)return false;
    const saved=snapshot, token=++revision;
    snapshot=null;
    const apply=()=>{
      if(token!==revision||!port.isConnected)return;
      const row=find(saved.id);
      if(!row||!port.contains(row))return;
      port.scrollLeft=saved.left;
      port.scrollTop=saved.top;
      const delta=row.getBoundingClientRect().top-port.getBoundingClientRect().top-saved.offset;
      if(Math.abs(delta)>=1)port.scrollTop+=Math.round(delta);
    };
    apply();
    port.ownerDocument.defaultView.requestAnimationFrame(apply);
    return true;
  }
  return {capture,order,restore,reset,get active(){return !!snapshot}};
}

// Service callbacks own all field names and business defaults. Use this on
// a separate dialog so its draft never mutates the live sidebar on cancel.
export function bindFilterDraft(dialog,{read,write,values,defaults,apply,submit,reset}) {
  const win=dialog.ownerDocument.defaultView;
  const life=new win.AbortController(), options={signal:life.signal};
  const open=()=>{
    if(dialog.open)return;
    write(read());
    dialog.showModal();
  };
  reset.addEventListener('click',()=>write(defaults()),options);
  submit.addEventListener('click',()=>{
    if(!dialog.open)return;
    const patch=values();
    if(apply(patch)!==false)dialog.close();
  },options);
  return {open,destroy(){life.abort();if(dialog.open)dialog.close()}};
}
